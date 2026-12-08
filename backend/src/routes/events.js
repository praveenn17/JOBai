/**
 * Phase-2 Feature Events Route
 *
 * POST /api/events — record a validated user action event in `feature_events`
 */

const express = require('express');
const router = express.Router();

const authMiddleware = require('../middleware/auth');
const logger = require('../utils/logger');
const { validateEventInput, logFeatureEvent } = require('../services/eventLogger');

router.use(authMiddleware);

router.post('/', (req, res) => {
  try {
    const { feature, event_type, entity_id, payload } = req.body || {};

    const check = validateEventInput({ feature, event_type, entity_id, payload });
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }

    const saved = logFeatureEvent({
      userId: req.user.id,
      feature,
      eventType: event_type,
      entityId: entity_id || null,
      payload: payload || {},
    });

    if (!saved) {
      return res.status(500).json({ error: 'Failed to record event.' });
    }

    return res.status(201).json({ event: saved });
  } catch (err) {
    logger.error('POST /api/events error', { userId: req.user?.id, error: err.message });
    return res.status(500).json({ error: 'Failed to record event.' });
  }
});

module.exports = router;
