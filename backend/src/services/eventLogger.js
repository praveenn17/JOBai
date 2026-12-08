/**
 * Shared Phase-2 Feature Event Logger
 *
 * Records meaningful user interactions (suggestion_accepted, suggestion_rejected,
 * analysis_completed, etc.) in `feature_events` for future ML feedback loops.
 *
 * Derived "ignored" semantics:
 * A suggestion stored inside a feature's result_json (e.g. linkedin_reviews.result_json)
 * that has neither a 'suggestion_accepted' nor a 'suggestion_rejected' event in
 * `feature_events` for its entity_id is considered "ignored" by derivation — no
 * background sweep or extra database write is required for untouched suggestions.
 */

const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../database/db');
const logger = require('../utils/logger');

const ALLOWED_FEATURES = new Set([
  'linkedin',
  'placements',
  'interview',
  'resume_analyzer',
  'resume_builder',
  'resume_tailor',
  'job_matcher',
  'email_apply',
  'discover',
  'eligibility',
  'feedback',
  'applications',
]);

const ALLOWED_EVENT_TYPES = new Set([
  'suggestion_accepted',
  'suggestion_rejected',
  'suggestion_ignored',
  'analysis_completed',
  'drive_status_changed',
  'answer_submitted',
  'question_skipped',
]);

const MAX_PAYLOAD_BYTES = 4096;

/**
 * Validate an incoming event payload from API callers or internal services.
 * @returns {{ ok: true, serializedPayload: string } | { ok: false, error: string }}
 */
function validateEventInput({ feature, event_type, entity_id, payload } = {}) {
  if (typeof feature !== 'string' || !ALLOWED_FEATURES.has(feature)) {
    return { ok: false, error: 'Unsupported or unknown feature name.' };
  }

  if (typeof event_type !== 'string' || !ALLOWED_EVENT_TYPES.has(event_type)) {
    return { ok: false, error: 'Unsupported or unknown event_type.' };
  }

  if (entity_id !== undefined && entity_id !== null) {
    if (typeof entity_id !== 'string' || entity_id.length > 160) {
      return { ok: false, error: 'entity_id must be a string of at most 160 characters.' };
    }
  }

  let serializedPayload = '{}';
  if (payload !== undefined && payload !== null) {
    if (typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: 'payload must be a plain JSON object.' };
    }
    try {
      serializedPayload = JSON.stringify(payload);
    } catch {
      return { ok: false, error: 'payload could not be serialized as JSON.' };
    }
    if (Buffer.byteLength(serializedPayload, 'utf8') > MAX_PAYLOAD_BYTES) {
      return { ok: false, error: `payload exceeds maximum size of ${MAX_PAYLOAD_BYTES} bytes.` };
    }
  }

  return { ok: true, serializedPayload };
}

/**
 * Persist an event to `feature_events`. Non-throwing by default so telemetry
 * issues never break user workflows.
 */
function logFeatureEvent({ userId, feature, eventType, entityId = null, payload = null }) {
  try {
    if (!userId) return null;

    const check = validateEventInput({
      feature,
      event_type: eventType,
      entity_id: entityId,
      payload,
    });
    if (!check.ok) {
      logger.warn('Rejected invalid feature event', { userId, feature, eventType, error: check.error });
      return null;
    }

    const db = getDb();
    const id = uuidv4();
    const createdAt = new Date().toISOString();

    db.prepare(`
      INSERT INTO feature_events (id, user_id, feature, event_type, entity_id, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, feature, eventType, entityId || null, check.serializedPayload, createdAt);

    return {
      id,
      feature,
      event_type: eventType,
      entity_id: entityId || null,
      created_at: createdAt,
    };
  } catch (err) {
    logger.warn('Failed to log feature event', { userId, feature, eventType, error: err.message });
    return null;
  }
}

/**
 * Fetch the latest 'accepted' or 'rejected' decision per suggestion entity_id
 * for a given user & feature. Suggestions with no entry in the returned map
 * have no accept/reject event yet (derivable as ignored).
 */
function getLatestSuggestionDecisions(userId, feature, entityIds = []) {
  const decisions = {};
  if (!userId || !feature || !Array.isArray(entityIds) || entityIds.length === 0) {
    return decisions;
  }

  const cleanIds = [...new Set(entityIds.filter(id => typeof id === 'string' && id.length > 0))];
  if (cleanIds.length === 0) return decisions;

  const db = getDb();
  const CHUNK_SIZE = 200;

  for (let i = 0; i < cleanIds.length; i += CHUNK_SIZE) {
    const chunk = cleanIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = db.prepare(`
      SELECT entity_id, event_type
      FROM feature_events
      WHERE user_id = ?
        AND feature = ?
        AND event_type IN ('suggestion_accepted', 'suggestion_rejected')
        AND entity_id IN (${placeholders})
      ORDER BY created_at DESC, rowid DESC
    `).all(userId, feature, ...chunk);

    for (const row of rows) {
      if (decisions[row.entity_id] !== undefined) continue;
      decisions[row.entity_id] = row.event_type === 'suggestion_accepted' ? 'accepted' : 'rejected';
    }
  }

  return decisions;
}

module.exports = {
  ALLOWED_FEATURES,
  ALLOWED_EVENT_TYPES,
  MAX_PAYLOAD_BYTES,
  validateEventInput,
  logFeatureEvent,
  getLatestSuggestionDecisions,
};
