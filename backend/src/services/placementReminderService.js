/**
 * Campus Placement Reminder Service
 *
 * Scans active placement drives whose registration_deadline or drive_date
 * is due within the next 48 hours (Asia/Kolkata), and creates deduplicated
 * entries in `notifications` backed by `placement_reminders`.
 */

const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../database/db');
const logger = require('../utils/logger');
const { parseKolkataDate } = require('../routes/placements');

const WINDOW_MS = 48 * 60 * 60 * 1000;

const TERMINAL_STATUSES = new Set(['offered', 'rejected', 'skipped']);
const BEYOND_REGISTRATION_STATUSES = new Set(['registered', 'shortlisted', 'in_process', 'offered', 'rejected', 'skipped']);

/**
 * Format an ISO or YYYY-MM-DD string cleanly in Asia/Kolkata for display.
 */
function formatDisplayDateIST(raw) {
  const d = parseKolkataDate(raw, { endOfDay: /^\d{4}-\d{2}-\d{2}$/.test(String(raw || '').trim()) });
  if (!d) return String(raw || '');
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(/^\d{4}-\d{2}-\d{2}$/.test(String(raw || '').trim())
      ? {}
      : { hour: '2-digit', minute: '2-digit' }),
  });
}

/**
 * Evaluate all drives and insert non-duplicate notifications for deadlines/drives
 * occurring within [now, now + 48h] in Asia/Kolkata.
 *
 * @param {Date} [nowDate]
 * @returns {{ checked: number, created: number, notifications: Array }}
 */
function runPlacementReminders(nowDate = new Date()) {
  const db = getDb();
  const nowMs = nowDate.getTime();
  const horizonMs = nowMs + WINDOW_MS;

  const drives = db.prepare(`
    SELECT * FROM placement_drives
    WHERE status NOT IN ('offered', 'rejected', 'skipped')
      AND (registration_deadline IS NOT NULL OR drive_date IS NOT NULL)
  `).all();

  const insertReminder = db.prepare(`
    INSERT OR IGNORE INTO placement_reminders (id, user_id, drive_id, reminder_type, target_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const insertNotification = db.prepare(`
    INSERT INTO notifications (id, user_id, type, title, message)
    VALUES (?, ?, ?, ?, ?)
  `);

  const createdNotifications = [];

  const runTx = db.transaction(() => {
    for (const drive of drives) {
      if (TERMINAL_STATUSES.has(drive.status)) continue;

      // 1. Registration deadline reminder (skip if already registered or further)
      if (drive.registration_deadline && !BEYOND_REGISTRATION_STATUSES.has(drive.status)) {
        const dlDate = parseKolkataDate(drive.registration_deadline, { endOfDay: true });
        if (dlDate && dlDate.getTime() >= nowMs && dlDate.getTime() <= horizonMs) {
          const targetKey = String(drive.registration_deadline).trim();
          const res = insertReminder.run(
            uuidv4(),
            drive.user_id,
            drive.id,
            'registration_deadline',
            targetKey
          );
          if (res.changes > 0) {
            const title = `Registration closing soon: ${drive.company}`;
            const message = `${drive.company} (${drive.role}) registration deadline is ${formatDisplayDateIST(drive.registration_deadline)} IST.`;
            insertNotification.run(uuidv4(), drive.user_id, 'placement_deadline', title, message);
            createdNotifications.push({
              user_id: drive.user_id,
              drive_id: drive.id,
              reminder_type: 'registration_deadline',
              title,
            });
          }
        }
      }

      // 2. Drive date reminder (all non-terminal drives)
      if (drive.drive_date) {
        const drvDate = parseKolkataDate(drive.drive_date, { endOfDay: true });
        if (drvDate && drvDate.getTime() >= nowMs && drvDate.getTime() <= horizonMs) {
          const targetKey = String(drive.drive_date).trim();
          const res = insertReminder.run(
            uuidv4(),
            drive.user_id,
            drive.id,
            'drive_date',
            targetKey
          );
          if (res.changes > 0) {
            const title = `Upcoming drive: ${drive.company}`;
            const message = `${drive.company} (${drive.role}) drive is scheduled for ${formatDisplayDateIST(drive.drive_date)} IST.`;
            insertNotification.run(uuidv4(), drive.user_id, 'placement_drive', title, message);
            createdNotifications.push({
              user_id: drive.user_id,
              drive_id: drive.id,
              reminder_type: 'drive_date',
              title,
            });
          }
        }
      }
    }
  });

  runTx();

  if (createdNotifications.length > 0) {
    logger.info(`Placement reminders sent: ${createdNotifications.length}`);
  }

  return {
    checked: drives.length,
    created: createdNotifications.length,
    notifications: createdNotifications,
  };
}

module.exports = { runPlacementReminders, WINDOW_MS };
