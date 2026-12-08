/**
 * Campus Placement Tracker Routes
 *
 * GET    /api/placements                 — list user's drives (?status=)
 * GET    /api/placements/stats           — status counts, upcoming 7 days, offers
 * POST   /api/placements                 — create a placement drive
 * PUT    /api/placements/:id             — update a drive & log status transitions
 * DELETE /api/placements/:id             — delete a drive
 * POST   /api/placements/:id/eligibility — deterministic profile eligibility check (no AI)
 */

const express = require('express');
const { v4: uuidv4 } = require('uuid');
const router = express.Router();

const authMiddleware = require('../middleware/auth');
const { getDb } = require('../database/db');
const logger = require('../utils/logger');
const { logFeatureEvent } = require('../services/eventLogger');

router.use(authMiddleware);

const ALLOWED_STATUSES = new Set([
  'interested',
  'registered',
  'shortlisted',
  'in_process',
  'offered',
  'rejected',
  'skipped',
]);

const ALLOWED_MODES = new Set(['on_campus', 'pool_campus', 'off_campus', 'virtual', 'hybrid', 'onsite', '']);

// ─── Asia/Kolkata Date Helpers ───────────────────────────────────────────────

/**
 * Parse a date or datetime string treating naive dates/times as Asia/Kolkata (+05:30).
 * Date-only strings (YYYY-MM-DD) resolve to end-of-day (23:59:59.999+05:30) when endOfDay=true,
 * or start-of-day (00:00:00.000+05:30) otherwise.
 */
function parseKolkataDate(raw, { endOfDay = false } = {}) {
  if (!raw || typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;

  // Date-only: YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const suffix = endOfDay ? 'T23:59:59.999+05:30' : 'T00:00:00.000+05:30';
    const d = new Date(`${s}${suffix}`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Already has explicit timezone offset (Z or +/-HH:MM)
  if (/([zZ]|[+-]\d{2}:\d{2})$/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Datetime without timezone: treat as Asia/Kolkata (+05:30)
  const normalized = s.replace(' ', 'T');
  const withSeconds = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized)
    ? `${normalized}:00`
    : normalized;
  const d = new Date(`${withSeconds}+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Current instant in Asia/Kolkata start-of-day / now helpers.
 */
function isWithinNextDaysIST(drive, days = 7, nowDate = new Date()) {
  if (!drive || drive.status === 'rejected' || drive.status === 'skipped') return false;
  const nowMs = nowDate.getTime();
  const limitMs = nowMs + days * 24 * 60 * 60 * 1000;

  const deadlineDate = parseKolkataDate(drive.registration_deadline, { endOfDay: true });
  const driveDate = parseKolkataDate(drive.drive_date, { endOfDay: true });

  const deadlineMatch = deadlineDate && deadlineDate.getTime() >= nowMs && deadlineDate.getTime() <= limitMs;
  const driveMatch = driveDate && driveDate.getTime() >= nowMs && driveDate.getTime() <= limitMs;
  return Boolean(deadlineMatch || driveMatch);
}

// ─── JSON & Input Normalizers ────────────────────────────────────────────────

function safeParseJsonArray(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeBranches(val) {
  if (Array.isArray(val)) {
    return val.map(v => String(v || '').trim()).filter(Boolean);
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      return safeParseJsonArray(trimmed).map(v => String(v || '').trim()).filter(Boolean);
    }
    return trimmed.split(/[,;/]+/).map(s => s.trim()).filter(Boolean);
  }
  return [];
}

function normalizeRounds(val) {
  const arr = safeParseJsonArray(val);
  const validRoundStatuses = new Set(['pending', 'upcoming', 'cleared', 'failed', 'skipped']);
  return arr
    .filter(r => r && typeof r === 'object' && String(r.name || '').trim())
    .map(r => ({
      name: String(r.name).trim(),
      date: r.date ? String(r.date).trim() : null,
      status: validRoundStatuses.has(r.status) ? r.status : 'pending',
    }));
}

function cleanOptionalText(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

function cleanOptionalNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function cleanOptionalInt(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = parseInt(val, 10);
  return Number.isFinite(n) ? n : null;
}

function formatDriveRow(row) {
  if (!row) return null;
  return {
    ...row,
    allowed_branches: safeParseJsonArray(row.allowed_branches),
    rounds_json: safeParseJsonArray(row.rounds_json),
  };
}

// ─── Deterministic Branch & Eligibility Matching ─────────────────────────────

const ALL_BRANCHES_PATTERNS = [
  /^all$/i,
  /^all\s+branch(es)?$/i,
  /^any(\s+branch)?$/i,
  /^all\s+streams?$/i,
  /^open\s+to\s+all$/i,
  /^all\s+circuital$/i, // intentionally NOT all branches — handled conservatively below
];

const BRANCH_FAMILIES = [
  {
    key: 'CSE',
    aliases: [
      'cs', 'cse', 'computer science', 'computer science and engineering',
      'computer science engineering', 'comp sci', 'computer engineering',
      'computer science tech', 'software engineering', 'cs and e', 'cse core',
    ],
  },
  {
    key: 'IT',
    aliases: [
      'it', 'information technology', 'info tech', 'information science',
      'information science and engineering', 'ise',
    ],
  },
  {
    key: 'AI_DS',
    aliases: [
      'ai', 'aiml', 'ai and ml', 'artificial intelligence',
      'artificial intelligence and machine learning', 'artificial intelligence and data science',
      'aids', 'ai and ds', 'data science', 'machine learning', 'ds', 'cse ai', 'cse aiml', 'cse ds',
    ],
  },
  {
    key: 'ECE',
    aliases: [
      'ec', 'ece', 'electronics', 'electronics and communication',
      'electronics and communication engineering', 'electronics communication',
      'electronics and telecommunication', 'extc', 'etc', 'etce',
    ],
  },
  {
    key: 'EEE',
    aliases: [
      'ee', 'eee', 'electrical', 'electrical engineering',
      'electrical and electronics', 'electrical and electronics engineering',
    ],
  },
  {
    key: 'ME',
    aliases: ['me', 'mech', 'mechanical', 'mechanical engineering'],
  },
  {
    key: 'CE',
    aliases: ['civil', 'civil engineering'],
  },
  {
    key: 'CHE',
    aliases: ['che', 'chemical', 'chemical engineering'],
  },
  {
    key: 'BT',
    aliases: ['bt', 'biotech', 'biotechnology'],
  },
  {
    key: 'MCA',
    aliases: ['mca', 'master of computer applications'],
  },
  {
    key: 'BCA',
    aliases: ['bca', 'bachelor of computer applications'],
  },
];

function normalizeBranchText(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\./g, '')
    .replace(/[-_(),/]+/g, ' ')
    .replace(/\b(btech|be|mtech|bsc|msc|engg|dept|department|of)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveBranchFamily(raw) {
  const norm = normalizeBranchText(raw);
  if (!norm) return null;

  for (const fam of BRANCH_FAMILIES) {
    if (fam.aliases.includes(norm)) {
      return fam.key;
    }
  }
  return null;
}

function isOpenToAllBranches(allowedBranches) {
  return allowedBranches.some((entry) => {
    const t = String(entry || '').trim().toLowerCase();
    return (
      t === 'all' ||
      t === 'all branches' ||
      t === 'any' ||
      t === 'any branch' ||
      t === 'all streams' ||
      t === 'open to all'
    );
  });
}

function evaluateBranchEligibility(allowedBranches, profile) {
  const rawActual = profile
    ? cleanOptionalText(profile.ug_branch) ||
      cleanOptionalText(profile.ug_course) ||
      (profile.has_pg ? cleanOptionalText(profile.pg_specialization) : null)
    : null;

  if (!allowedBranches || allowedBranches.length === 0) {
    return {
      status: 'no_requirement',
      required: [],
      actual: rawActual,
      reason: 'No branch restriction specified.',
    };
  }

  if (isOpenToAllBranches(allowedBranches)) {
    return {
      status: 'met',
      required: allowedBranches,
      actual: rawActual,
      reason: 'Drive is open to all branches.',
    };
  }

  if (!rawActual) {
    return {
      status: 'unknown',
      required: allowedBranches,
      actual: null,
      reason: 'Branch is missing in your profile.',
    };
  }

  const actualNorm = normalizeBranchText(rawActual);
  const actualFamily = resolveBranchFamily(rawActual);

  // Direct text match or known canonical family match
  for (const reqBranch of allowedBranches) {
    const reqNorm = normalizeBranchText(reqBranch);
    if (!reqNorm) continue;
    if (reqNorm === actualNorm) {
      return {
        status: 'met',
        required: allowedBranches,
        actual: rawActual,
        reason: `Branch "${rawActual}" matches "${reqBranch}".`,
      };
    }
    const reqFamily = resolveBranchFamily(reqBranch);
    if (reqFamily && actualFamily && reqFamily === actualFamily) {
      return {
        status: 'met',
        required: allowedBranches,
        actual: rawActual,
        reason: `Branch "${rawActual}" matches allowed branch "${reqBranch}" (${reqFamily}).`,
      };
    }
  }

  // Only conclude not_met if we recognized the user's branch AND every allowed branch
  const allReqsRecognized = allowedBranches.every((b) => resolveBranchFamily(b) !== null);
  if (actualFamily && allReqsRecognized) {
    return {
      status: 'not_met',
      required: allowedBranches,
      actual: rawActual,
      reason: `Branch "${rawActual}" is not in allowed branches (${allowedBranches.join(', ')}).`,
    };
  }

  // Conservative rule: if unsure on branch names/acronyms, return unknown instead of not_met
  return {
    status: 'unknown',
    required: allowedBranches,
    actual: rawActual,
    reason: `Could not verify branch "${rawActual}" against (${allowedBranches.join(', ')}).`,
  };
}

function hasAnyUgAcademicData(profile) {
  if (!profile) return false;
  return Boolean(
    cleanOptionalText(profile.ug_college) ||
    cleanOptionalText(profile.ug_university) ||
    cleanOptionalText(profile.ug_degree) ||
    cleanOptionalText(profile.ug_branch) ||
    cleanOptionalText(profile.ug_cgpa) ||
    cleanOptionalText(profile.ug_percentage) ||
    cleanOptionalText(profile.ug_graduation_year)
  );
}

function checkDriveEligibility(drive, profile) {
  const allowedBranches = safeParseJsonArray(drive.allowed_branches);

  // 1. CGPA (strictly no percentage -> CGPA conversion)
  let cgpaCheck;
  const rawCgpaStr = profile
    ? cleanOptionalText(profile.ug_cgpa) || (profile.has_pg ? cleanOptionalText(profile.pg_cgpa) : null)
    : null;
  const actualCgpa = rawCgpaStr !== null ? parseFloat(rawCgpaStr) : null;

  if (drive.min_cgpa === null || drive.min_cgpa === undefined || drive.min_cgpa === '') {
    cgpaCheck = {
      status: 'no_requirement',
      required: null,
      actual: Number.isFinite(actualCgpa) ? actualCgpa : null,
      reason: 'No minimum CGPA required.',
    };
  } else if (actualCgpa === null || !Number.isFinite(actualCgpa)) {
    cgpaCheck = {
      status: 'unknown',
      required: Number(drive.min_cgpa),
      actual: null,
      reason: 'UG CGPA is not filled in your profile (percentage is not converted).',
    };
  } else {
    const reqCgpa = Number(drive.min_cgpa);
    const met = actualCgpa >= reqCgpa;
    cgpaCheck = {
      status: met ? 'met' : 'not_met',
      required: reqCgpa,
      actual: actualCgpa,
      reason: met
        ? `CGPA ${actualCgpa} meets minimum ${reqCgpa}.`
        : `CGPA ${actualCgpa} is below minimum ${reqCgpa}.`,
    };
  }

  // 2. Active Backlogs
  // Note: db schema defaults ug_active_backlogs to 0; if profile has no UG academic data
  // and backlogs is 0 (never filled) or null/empty, report unknown rather than assuming 0.
  let backlogsCheck;
  const rawBacklogs = profile ? profile.ug_active_backlogs : null;
  const backlogsEmpty =
    rawBacklogs === null ||
    rawBacklogs === undefined ||
    String(rawBacklogs).trim() === '' ||
    (Number(rawBacklogs) === 0 && !hasAnyUgAcademicData(profile));
  const actualBacklogs = backlogsEmpty ? null : parseInt(rawBacklogs, 10);

  if (drive.max_backlogs === null || drive.max_backlogs === undefined || drive.max_backlogs === '') {
    backlogsCheck = {
      status: 'no_requirement',
      required: null,
      actual: Number.isFinite(actualBacklogs) ? actualBacklogs : null,
      reason: 'No backlog limit specified.',
    };
  } else if (actualBacklogs === null || !Number.isFinite(actualBacklogs)) {
    backlogsCheck = {
      status: 'unknown',
      required: Number(drive.max_backlogs),
      actual: null,
      reason: 'Active backlogs count has not been entered in your academic profile.',
    };
  } else {
    const reqMax = Number(drive.max_backlogs);
    const met = actualBacklogs <= reqMax;
    backlogsCheck = {
      status: met ? 'met' : 'not_met',
      required: reqMax,
      actual: actualBacklogs,
      reason: met
        ? `Active backlogs (${actualBacklogs}) within limit (${reqMax}).`
        : `Active backlogs (${actualBacklogs}) exceed limit (${reqMax}).`,
    };
  }

  // 3. Branch
  const branchCheck = evaluateBranchEligibility(allowedBranches, profile);

  // 4. Batch Year
  let batchCheck;
  const rawBatch = profile
    ? cleanOptionalText(profile.ug_graduation_year) || (profile.has_pg ? cleanOptionalText(profile.pg_year) : null)
    : null;
  const actualYearMatch = rawBatch ? rawBatch.match(/\b(20\d{2})\b/) : null;
  const actualYear = actualYearMatch ? actualYearMatch[1] : null;

  if (!cleanOptionalText(drive.batch_year)) {
    batchCheck = {
      status: 'no_requirement',
      required: null,
      actual: actualYear || rawBatch,
      reason: 'No batch year restriction specified.',
    };
  } else {
    const reqYears = String(drive.batch_year).match(/\b(20\d{2})\b/g) || [];
    if (!actualYear || reqYears.length === 0) {
      batchCheck = {
        status: 'unknown',
        required: drive.batch_year,
        actual: actualYear || rawBatch || null,
        reason: actualYear
          ? `Could not compare graduation year ${actualYear} with "${drive.batch_year}".`
          : 'Graduation year is missing in your profile.',
      };
    } else {
      const met = reqYears.includes(actualYear);
      batchCheck = {
        status: met ? 'met' : 'not_met',
        required: drive.batch_year,
        actual: actualYear,
        reason: met
          ? `Batch ${actualYear} matches required ${drive.batch_year}.`
          : `Batch ${actualYear} does not match required ${drive.batch_year}.`,
      };
    }
  }

  const checks = {
    cgpa: cgpaCheck,
    backlogs: backlogsCheck,
    branch: branchCheck,
    batch: batchCheck,
  };

  const statuses = Object.values(checks).map((c) => c.status);
  let overall = 'eligible';
  if (statuses.includes('not_met')) overall = 'not_eligible';
  else if (statuses.includes('unknown')) overall = 'unknown';

  return { overall, checks };
}

// ─── GET /api/placements/stats ───────────────────────────────────────────────
router.get('/stats', (req, res) => {
  try {
    const db = getDb();
    const drives = db.prepare(
      'SELECT * FROM placement_drives WHERE user_id = ?'
    ).all(req.user.id);

    const by_status = {
      interested: 0,
      registered: 0,
      shortlisted: 0,
      in_process: 0,
      offered: 0,
      rejected: 0,
      skipped: 0,
    };

    const now = new Date();
    let upcoming_7_days = 0;

    for (const d of drives) {
      if (by_status[d.status] !== undefined) {
        by_status[d.status] += 1;
      }
      if (isWithinNextDaysIST(d, 7, now)) {
        upcoming_7_days += 1;
      }
    }

    return res.json({
      total: drives.length,
      by_status,
      upcoming_7_days,
      offers: by_status.offered,
    });
  } catch (err) {
    logger.error('GET /api/placements/stats error', { userId: req.user?.id, error: err.message });
    return res.status(500).json({ error: 'Failed to load placement stats.' });
  }
});

// ─── GET /api/placements ─────────────────────────────────────────────────────
router.get('/', (req, res) => {
  try {
    const db = getDb();
    const { status } = req.query;

    let sql = 'SELECT * FROM placement_drives WHERE user_id = ?';
    const params = [req.user.id];

    if (status && status !== 'all') {
      if (!ALLOWED_STATUSES.has(status)) {
        return res.status(400).json({ error: 'Invalid status filter.' });
      }
      sql += ' AND status = ?';
      params.push(status);
    }

    sql += ' ORDER BY COALESCE(drive_date, registration_deadline, created_at) ASC, updated_at DESC';
    const rows = db.prepare(sql).all(...params);
    const drives = rows.map(formatDriveRow);

    const now = new Date();
    const upcoming = drives.filter((d) => isWithinNextDaysIST(d, 7, now));

    return res.json({ drives, upcoming });
  } catch (err) {
    logger.error('GET /api/placements error', { userId: req.user?.id, error: err.message });
    return res.status(500).json({ error: 'Failed to load placement drives.' });
  }
});

// ─── POST /api/placements ────────────────────────────────────────────────────
router.post('/', (req, res) => {
  try {
    const body = req.body || {};
    const company = cleanOptionalText(body.company);
    const role = cleanOptionalText(body.role);

    if (!company || !role) {
      return res.status(400).json({ error: 'Company and role are required.' });
    }

    const status = body.status || 'interested';
    if (!ALLOWED_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Invalid placement drive status.' });
    }

    const mode = cleanOptionalText(body.mode) || '';
    if (mode && !ALLOWED_MODES.has(mode)) {
      return res.status(400).json({ error: 'Invalid drive mode.' });
    }

    const id = uuidv4();
    const nowIso = new Date().toISOString();
    const allowedBranches = normalizeBranches(body.allowed_branches);
    const rounds = normalizeRounds(body.rounds_json);

    const db = getDb();
    db.prepare(`
      INSERT INTO placement_drives (
        id, user_id, company, role, drive_date, registration_deadline,
        ctc_lpa, location, mode, eligibility_text, min_cgpa, max_backlogs,
        allowed_branches, batch_year, rounds_json, status, notes, link,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.user.id,
      company,
      role,
      cleanOptionalText(body.drive_date),
      cleanOptionalText(body.registration_deadline),
      cleanOptionalNumber(body.ctc_lpa),
      cleanOptionalText(body.location),
      mode || null,
      cleanOptionalText(body.eligibility_text),
      cleanOptionalNumber(body.min_cgpa),
      cleanOptionalInt(body.max_backlogs),
      JSON.stringify(allowedBranches),
      cleanOptionalText(body.batch_year),
      JSON.stringify(rounds),
      status,
      cleanOptionalText(body.notes),
      cleanOptionalText(body.link),
      nowIso,
      nowIso
    );

    const created = db.prepare('SELECT * FROM placement_drives WHERE id = ? AND user_id = ?').get(id, req.user.id);
    return res.status(201).json({ drive: formatDriveRow(created) });
  } catch (err) {
    logger.error('POST /api/placements error', { userId: req.user?.id, error: err.message });
    return res.status(500).json({ error: 'Failed to create placement drive.' });
  }
});

// ─── PUT /api/placements/:id ─────────────────────────────────────────────────
router.put('/:id', (req, res) => {
  try {
    const db = getDb();
    const existing = db.prepare(
      'SELECT * FROM placement_drives WHERE id = ? AND user_id = ?'
    ).get(req.params.id, req.user.id);

    if (!existing) {
      return res.status(404).json({ error: 'Placement drive not found.' });
    }

    const body = req.body || {};
    const company = body.company !== undefined ? cleanOptionalText(body.company) : existing.company;
    const role = body.role !== undefined ? cleanOptionalText(body.role) : existing.role;

    if (!company || !role) {
      return res.status(400).json({ error: 'Company and role cannot be empty.' });
    }

    const nextStatus = body.status !== undefined ? body.status : existing.status;
    if (!ALLOWED_STATUSES.has(nextStatus)) {
      return res.status(400).json({ error: 'Invalid placement drive status.' });
    }

    const nextMode = body.mode !== undefined ? (cleanOptionalText(body.mode) || '') : (existing.mode || '');
    if (nextMode && !ALLOWED_MODES.has(nextMode)) {
      return res.status(400).json({ error: 'Invalid drive mode.' });
    }

    const allowedBranches = body.allowed_branches !== undefined
      ? normalizeBranches(body.allowed_branches)
      : safeParseJsonArray(existing.allowed_branches);

    const rounds = body.rounds_json !== undefined
      ? normalizeRounds(body.rounds_json)
      : safeParseJsonArray(existing.rounds_json);

    const nowIso = new Date().toISOString();

    db.prepare(`
      UPDATE placement_drives SET
        company = ?,
        role = ?,
        drive_date = ?,
        registration_deadline = ?,
        ctc_lpa = ?,
        location = ?,
        mode = ?,
        eligibility_text = ?,
        min_cgpa = ?,
        max_backlogs = ?,
        allowed_branches = ?,
        batch_year = ?,
        rounds_json = ?,
        status = ?,
        notes = ?,
        link = ?,
        updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(
      company,
      role,
      body.drive_date !== undefined ? cleanOptionalText(body.drive_date) : existing.drive_date,
      body.registration_deadline !== undefined ? cleanOptionalText(body.registration_deadline) : existing.registration_deadline,
      body.ctc_lpa !== undefined ? cleanOptionalNumber(body.ctc_lpa) : existing.ctc_lpa,
      body.location !== undefined ? cleanOptionalText(body.location) : existing.location,
      nextMode || null,
      body.eligibility_text !== undefined ? cleanOptionalText(body.eligibility_text) : existing.eligibility_text,
      body.min_cgpa !== undefined ? cleanOptionalNumber(body.min_cgpa) : existing.min_cgpa,
      body.max_backlogs !== undefined ? cleanOptionalInt(body.max_backlogs) : existing.max_backlogs,
      JSON.stringify(allowedBranches),
      body.batch_year !== undefined ? cleanOptionalText(body.batch_year) : existing.batch_year,
      JSON.stringify(rounds),
      nextStatus,
      body.notes !== undefined ? cleanOptionalText(body.notes) : existing.notes,
      body.link !== undefined ? cleanOptionalText(body.link) : existing.link,
      nowIso,
      existing.id,
      req.user.id
    );

    if (existing.status !== nextStatus) {
      logFeatureEvent({
        userId: req.user.id,
        feature: 'placements',
        eventType: 'drive_status_changed',
        entityId: existing.id,
        payload: {
          drive_id: existing.id,
          company,
          role,
          from_status: existing.status,
          to_status: nextStatus,
        },
      });
    }

    const updated = db.prepare('SELECT * FROM placement_drives WHERE id = ? AND user_id = ?').get(existing.id, req.user.id);
    return res.json({ drive: formatDriveRow(updated) });
  } catch (err) {
    logger.error('PUT /api/placements/:id error', { userId: req.user?.id, error: err.message });
    return res.status(500).json({ error: 'Failed to update placement drive.' });
  }
});

// ─── DELETE /api/placements/:id ──────────────────────────────────────────────
router.delete('/:id', (req, res) => {
  try {
    const db = getDb();
    const changes = db.prepare(
      'DELETE FROM placement_drives WHERE id = ? AND user_id = ?'
    ).run(req.params.id, req.user.id).changes;

    if (!changes) {
      return res.status(404).json({ error: 'Placement drive not found.' });
    }

    return res.json({ message: 'Placement drive deleted.' });
  } catch (err) {
    logger.error('DELETE /api/placements/:id error', { userId: req.user?.id, error: err.message });
    return res.status(500).json({ error: 'Failed to delete placement drive.' });
  }
});

// ─── POST /api/placements/:id/eligibility ────────────────────────────────────
router.post('/:id/eligibility', (req, res) => {
  try {
    const db = getDb();
    const drive = db.prepare(
      'SELECT * FROM placement_drives WHERE id = ? AND user_id = ?'
    ).get(req.params.id, req.user.id);

    if (!drive) {
      return res.status(404).json({ error: 'Placement drive not found.' });
    }

    const profile = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(req.user.id) || null;
    const evaluation = checkDriveEligibility(drive, profile);

    return res.json({
      drive_id: drive.id,
      company: drive.company,
      role: drive.role,
      ...evaluation,
    });
  } catch (err) {
    logger.error('POST /api/placements/:id/eligibility error', { userId: req.user?.id, error: err.message });
    return res.status(500).json({ error: 'Failed to evaluate eligibility.' });
  }
});

module.exports = router;
module.exports.parseKolkataDate = parseKolkataDate;
module.exports.isWithinNextDaysIST = isWithinNextDaysIST;
module.exports.checkDriveEligibility = checkDriveEligibility;
