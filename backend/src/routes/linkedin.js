/**
 * LinkedIn Profile Optimizer Routes
 *
 * POST /api/linkedin/analyze  — analyze pasted LinkedIn sections using profile + resume context
 * GET  /api/linkedin/history  — list user's past LinkedIn reviews
 * GET  /api/linkedin/:id      — get one saved review with latest suggestion accept/reject decisions
 */

const express = require('express');
const path = require('path');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');
const { v4: uuidv4 } = require('uuid');
const router = express.Router();

const authMiddleware = require('../middleware/auth');
const { getDb } = require('../database/db');
const logger = require('../utils/logger');
const { generateText } = require('../services/geminiService');
const { buildUserContext } = require('../utils/buildUserContext');
const { logFeatureEvent, getLatestSuggestionDecisions } = require('../services/eventLogger');

router.use(authMiddleware);

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// In-memory upload only — uploaded PDFs/DOCX files are never persisted to disk
const profileFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();

    if (ext === '.doc' || mime === 'application/msword') {
      return cb(new Error('Legacy .doc files are not supported. Please save as .docx or PDF and upload again.'));
    }

    const isPdf = ext === '.pdf' || mime === 'application/pdf' || mime === 'application/x-pdf';
    const isDocx = ext === '.docx' || mime === DOCX_MIME;

    if (isPdf || isDocx) {
      return cb(null, true);
    }

    return cb(new Error('Only .pdf and .docx files are allowed (max 5 MB).'));
  },
});

function handleFileUploadMiddleware(req, res, next) {
  profileFileUpload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File is too large. Maximum allowed size is 5 MB.' });
      }
      return res.status(400).json({ error: err.message || 'Invalid file upload.' });
    }
    return res.status(400).json({ error: err.message || 'Only .pdf and .docx files are allowed.' });
  });
}

function detectFileSignature(buffer) {
  if (!buffer || buffer.length < 4) return null;

  // PDF magic bytes: %PDF-
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'pdf';
  }

  // Legacy Word 97-2003 OLE2 binary header: D0 CF 11 E0 A1 B1 1A E1
  if (
    buffer.length >= 8 &&
    buffer[0] === 0xd0 && buffer[1] === 0xcf &&
    buffer[2] === 0x11 && buffer[3] === 0xe0 &&
    buffer[4] === 0xa1 && buffer[5] === 0xb1 &&
    buffer[6] === 0x1a && buffer[7] === 0xe1
  ) {
    return 'doc_legacy';
  }

  // DOCX / OpenXML ZIP signature: PK\x03\x04 (or PK\x05\x06 / PK\x07\x08)
  if (
    buffer[0] === 0x50 && buffer[1] === 0x4b &&
    ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
      (buffer[2] === 0x05 && buffer[3] === 0x06) ||
      (buffer[2] === 0x07 && buffer[3] === 0x08))
  ) {
    return 'docx';
  }

  return null;
}

const MAX_HEADLINE_CHARS = 220;
const MAX_ABOUT_CHARS = 1500;

/**
 * Fetch user's active resume (or latest fallback) and structured profile context.
 */
function getUserFullContext(userId) {
  const db = getDb();
  let resume = db.prepare(
    'SELECT * FROM resumes WHERE user_id = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 1'
  ).get(userId);
  if (!resume) {
    resume = db.prepare(
      'SELECT * FROM resumes WHERE user_id = ? ORDER BY created_at DESC LIMIT 1'
    ).get(userId);
  }

  const profile = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(userId);
  const projects = db.prepare('SELECT * FROM user_projects WHERE user_id = ? ORDER BY display_order').all(userId);
  const experience = db.prepare('SELECT * FROM user_experience WHERE user_id = ? ORDER BY display_order').all(userId);
  const certs = db.prepare('SELECT * FROM user_certifications WHERE user_id = ? ORDER BY display_order').all(userId);
  const achievements = db.prepare('SELECT * FROM user_achievements WHERE user_id = ? ORDER BY display_order').all(userId);
  const user = db.prepare('SELECT email, phone FROM users WHERE id = ?').get(userId);

  return {
    resume,
    profile,
    userContext: buildUserContext(resume, profile, projects, experience, certs, achievements, user),
  };
}

/**
 * Trim text to maxLen without cutting mid-word (no second AI call).
 */
function trimAtWord(rawText, maxLen = MAX_HEADLINE_CHARS) {
  const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;

  const sliced = clean.slice(0, maxLen);
  const nextChar = clean[maxLen];
  // Already ends cleanly on a word boundary
  if (!nextChar || /[\s.,;!?|/-]/.test(nextChar)) {
    return sliced.replace(/[\s,;|/-]+$/, '').trim();
  }

  const lastSpace = sliced.lastIndexOf(' ');
  if (lastSpace > 0) {
    return sliced.slice(0, lastSpace).replace(/[\s,;|/-]+$/, '').trim();
  }

  // Single unbroken token fallback
  return sliced;
}

/**
 * Trim About text to maxLen at the last complete sentence boundary (no mid-word cut,
 * no second AI call). Falls back to word boundary only if no sentence ending exists.
 */
function trimAtSentence(rawText, maxLen = MAX_ABOUT_CHARS) {
  const clean = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (clean.length <= maxLen) return clean;

  const sliced = clean.slice(0, maxLen);
  const sentenceEnds = [...sliced.matchAll(/[.!?](?=\s|$)/g)];
  if (sentenceEnds.length > 0) {
    const lastMatch = sentenceEnds[sentenceEnds.length - 1];
    const cutoff = lastMatch.index + 1;
    if (cutoff > 0) {
      return sliced.slice(0, cutoff).trim();
    }
  }

  // Fallback if one giant run-on sentence exceeded maxLen
  const nextChar = clean[maxLen];
  if (!nextChar || /\s/.test(nextChar)) {
    return sliced.trim();
  }
  const lastSpace = sliced.lastIndexOf(' ');
  return lastSpace > 0 ? sliced.slice(0, lastSpace).trim() : sliced.trim();
}

function asCleanString(val) {
  return typeof val === 'string' ? val.trim() : '';
}

function asStringArray(arr) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map(item => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
}

/**
 * Validate and normalize Gemini's JSON into a stable schema with deterministic suggestion IDs.
 * Returns null if required AI output fields are missing/malformed.
 */
function normalizeAnalysisResult(parsed, reviewId) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const rawHeadlines = Array.isArray(parsed.headline_options)
    ? parsed.headline_options
        .map(h => (typeof h === 'string' ? h : (h && typeof h.text === 'string' ? h.text : '')))
        .map(h => trimAtWord(h, MAX_HEADLINE_CHARS))
        .filter(Boolean)
        .slice(0, 3)
    : [];

  const rawAboutText = typeof parsed.about_rewrite === 'string'
    ? parsed.about_rewrite
    : (parsed.about_rewrite && typeof parsed.about_rewrite.text === 'string' ? parsed.about_rewrite.text : '');
  const trimmedAbout = trimAtSentence(rawAboutText, MAX_ABOUT_CHARS);

  // Reject empty or unusable AI responses instead of storing hollow reviews
  if (rawHeadlines.length === 0 || !trimmedAbout) {
    return null;
  }

  const numericScore = Number(parsed.score);
  const score = Number.isFinite(numericScore)
    ? Math.max(0, Math.min(100, Math.round(numericScore)))
    : 0;

  const headline_options = rawHeadlines.map((text, idx) => ({
    id: `${reviewId}:headline:${idx}`,
    text,
  }));

  const about_rewrite = {
    id: `${reviewId}:about`,
    text: trimmedAbout,
  };

  const experience_rewrites = Array.isArray(parsed.experience_rewrites)
    ? parsed.experience_rewrites
        .filter(item => item && typeof item === 'object' && asCleanString(item.improved))
        .map((item, idx) => ({
          id: `${reviewId}:exp:${idx}`,
          original: asCleanString(item.original),
          improved: asCleanString(item.improved),
          reason: asCleanString(item.reason),
        }))
    : [];

  const missing_keywords = asStringArray(parsed.missing_keywords);

  const skills_to_add = asStringArray(parsed.skills_to_add).map((skill, idx) => ({
    id: `${reviewId}:skill_add:${idx}`,
    skill,
  }));

  const skills_to_remove = asStringArray(parsed.skills_to_remove).map((skill, idx) => ({
    id: `${reviewId}:skill_remove:${idx}`,
    skill,
  }));

  const profile_checklist = Array.isArray(parsed.profile_checklist)
    ? parsed.profile_checklist
        .filter(c => c && typeof c === 'object' && asCleanString(c.item))
        .map((c, idx) => ({
          id: `${reviewId}:check:${idx}`,
          item: asCleanString(c.item),
          done: Boolean(c.done),
          tip: asCleanString(c.tip),
        }))
    : [];

  const quick_wins = asStringArray(parsed.quick_wins).map((text, idx) => ({
    id: `${reviewId}:win:${idx}`,
    text,
  }));

  return {
    score,
    headline_options,
    about_rewrite,
    experience_rewrites,
    missing_keywords,
    skills_to_add,
    skills_to_remove,
    profile_checklist,
    quick_wins,
  };
}

/**
 * Collect all suggestion IDs inside a stored result_json object so accept/reject
 * decisions can be queried in one batch from feature_events.
 */
function collectSuggestionIds(result) {
  if (!result || typeof result !== 'object') return [];
  const ids = [];
  for (const h of result.headline_options || []) {
    if (h?.id) ids.push(h.id);
  }
  if (result.about_rewrite?.id) ids.push(result.about_rewrite.id);
  for (const e of result.experience_rewrites || []) {
    if (e?.id) ids.push(e.id);
  }
  for (const s of result.skills_to_add || []) {
    if (s?.id) ids.push(s.id);
  }
  for (const s of result.skills_to_remove || []) {
    if (s?.id) ids.push(s.id);
  }
  for (const q of result.quick_wins || []) {
    if (q?.id) ids.push(q.id);
  }
  for (const c of result.profile_checklist || []) {
    if (c?.id) ids.push(c.id);
  }
  return ids;
}

// ─── POST /api/linkedin/parse-file ───────────────────────────────────────────
router.post('/parse-file', handleFileUploadMiddleware, async (req, res) => {
  try {
    if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
      return res.status(400).json({ error: 'Please select a non-empty .pdf or .docx file (max 5 MB).' });
    }

    const ext = path.extname(req.file.originalname || '').toLowerCase();
    const detectedType = detectFileSignature(req.file.buffer);

    if (detectedType === 'doc_legacy') {
      return res.status(400).json({
        error: 'Legacy .doc files are not supported. Please save as .docx or PDF and upload again.',
      });
    }

    if (!detectedType) {
      return res.status(400).json({
        error: 'Invalid file signature. Please upload a valid .pdf or .docx file.',
      });
    }

    if (ext === '.pdf' && detectedType !== 'pdf') {
      return res.status(400).json({ error: 'File has a .pdf extension but is not a valid PDF document.' });
    }
    if (ext === '.docx' && detectedType !== 'docx') {
      return res.status(400).json({ error: 'File has a .docx extension but is not a valid Word (.docx) document.' });
    }

    let extractedText = '';
    try {
      if (detectedType === 'pdf') {
        const parsedPdf = await pdfParse(req.file.buffer);
        extractedText = String(parsedPdf?.text || '').trim();
      } else {
        const parsedDocx = await mammoth.extractRawText({ buffer: req.file.buffer });
        extractedText = String(parsedDocx?.value || '').trim();
      }
    } catch (parseErr) {
      logger.warn('LinkedIn uploaded file parse failed', {
        userId: req.user.id,
        detectedType,
        error: parseErr.message,
      });
      return res.status(422).json({
        error: `Could not read text from this ${detectedType.toUpperCase()} file. Please try exporting again or enter manually.`,
      });
    }

    if (extractedText.length < 20) {
      return res.status(422).json({
        error: 'This file appears empty or image-only. Please upload a text-based PDF/DOCX or enter sections manually.',
      });
    }

    const prompt = `Extract profile sections from the raw document text below into JSON. The document may be a LinkedIn profile export OR a resume.

RAW DOCUMENT TEXT:
${extractedText.slice(0, 14000)}

STRICT EXTRACTION RULES:
1. Copy the user's exact wording from the document. Do NOT rewrite, polish, expand, or summarize.
2. Any field not present in the document MUST be returned as an empty string "" — NEVER guess, infer, or invent missing information.
3. IMPORTANT FOR RESUMES: If the document is a resume and does NOT have an explicit LinkedIn Headline or LinkedIn About section, leave "headline" and "about" as empty strings "". Do NOT convert a resume "Career Objective" or "Objective" into "about", and do NOT invent a "headline" from job titles.
4. For "experience", preserve each role separated by a blank line (e.g. Role | Company | Dates\\nBullets...).
5. For "skills", join listed skills with ", ".
6. Return ONLY valid JSON matching this exact schema:
{
  "headline": "",
  "about": "",
  "experience": "",
  "skills": "",
  "featured": ""
}`;

    const raw = await generateText(prompt);
    if (!raw || typeof raw !== 'string' || !raw.trim()) {
      logger.warn('LinkedIn file AI extraction returned empty output', { userId: req.user.id });
      return res.status(502).json({
        error: 'AI returned an empty response while reading your file. Please try again or enter sections manually.',
      });
    }

    let parsed = null;
    try {
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) parsed = JSON.parse(match[0]);
    } catch (jsonErr) {
      logger.warn('LinkedIn file AI JSON parse failed', { userId: req.user.id, error: jsonErr.message });
      return res.status(502).json({
        error: 'AI returned invalid JSON while extracting sections. Please try again or paste manually.',
      });
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return res.status(502).json({
        error: 'AI could not structure your document sections cleanly. Please try again or paste manually.',
      });
    }

    const extracted = {
      headline: asCleanString(parsed.headline),
      about: asCleanString(parsed.about),
      experience: asCleanString(parsed.experience),
      skills: asCleanString(parsed.skills),
      featured: asCleanString(parsed.featured),
    };

    const hasAnySection = Object.values(extracted).some(Boolean);
    if (!hasAnySection) {
      return res.status(422).json({
        error: 'No usable LinkedIn or resume sections were found in this file. Please try another file or enter manually.',
      });
    }

    return res.json({
      extracted,
      notice: 'LinkedIn PDFs often list only "Top Skills", and resumes may leave Headline or About blank. Please check and complete your Skills and remaining fields before optimizing.',
    });
  } catch (err) {
    logger.error('POST /api/linkedin/parse-file error', { userId: req.user?.id, error: err.message });
    return res.status(500).json({ error: err.message || 'Failed to parse uploaded file.' });
  }
});

// ─── POST /api/linkedin/analyze ──────────────────────────────────────────────
router.post('/analyze', async (req, res) => {
  try {
    const body = req.body || {};
    const target_role = asCleanString(body.target_role);
    const target_domain = asCleanString(body.target_domain) || 'Technology';
    const headline = asCleanString(body.headline);
    const about = asCleanString(body.about);
    const experience = asCleanString(body.experience);
    const skills = asCleanString(body.skills);
    const featured = asCleanString(body.featured);

    if (!target_role && !headline && !about && !experience && !skills) {
      return res.status(400).json({
        error: 'Please enter at least a target role or paste one of your LinkedIn sections.',
      });
    }

    const { userContext } = getUserFullContext(req.user.id);

    const prompt = `You are a senior executive LinkedIn strategist and technical career coach. Analyze the user's pasted LinkedIn profile sections alongside their verified JOBai profile & resume context, and rewrite their content for their target role.

TARGET ROLE: ${target_role || 'Not specified'}
TARGET DOMAIN: ${target_domain}

USER'S PASTED LINKEDIN SECTIONS:
- Headline: ${headline || '(not provided)'}
- About: ${about || '(not provided)'}
- Experience entries: ${experience || '(not provided)'}
- Skills: ${skills || '(not provided)'}
- Featured / Projects: ${featured || '(not provided)'}

VERIFIED CANDIDATE CONTEXT (Resume & JOBai Profile):
${userContext}

STRICT RULES:
1. Use ONLY verified facts from the user's profile, resume, and pasted LinkedIn text. NEVER invent metrics, percentages, employers, job titles, degrees, or dates.
2. headline_options: Provide EXACTLY 3 distinct, role-targeted LinkedIn headline options. Each option MUST be 220 characters or fewer.
3. about_rewrite: Write in crisp first-person ("I ..."), 1500 characters or fewer, with a compelling hook in the first 2 lines ("above the fold").
4. ZERO clichés: Never use "passionate", "results-driven", "hardworking", "detail-oriented team player", "guru", "ninja", or "rockstar".
5. experience_rewrites: For each pasted experience block (or verified experience/project entry if pasted text is empty), return { original, improved, reason }. Improve clarity, active verbs, and ATS keyword alignment using only real facts.
6. Return ONLY valid JSON (no markdown commentary outside the JSON object) matching this exact schema:
{
  "score": 0,
  "headline_options": ["option 1", "option 2", "option 3"],
  "about_rewrite": "string",
  "experience_rewrites": [
    { "original": "string", "improved": "string", "reason": "string" }
  ],
  "missing_keywords": ["keyword1", "keyword2"],
  "skills_to_add": ["skill1", "skill2"],
  "skills_to_remove": ["skill1"],
  "profile_checklist": [
    { "item": "string", "done": false, "tip": "string" }
  ],
  "quick_wins": ["string"]
}`;

    const raw = await generateText(prompt);
    if (!raw || typeof raw !== 'string' || !raw.trim()) {
      logger.warn('LinkedIn Optimizer received empty Gemini response', { userId: req.user.id });
      return res.status(502).json({
        error: 'AI returned an empty response. Review was not saved — please try again.',
      });
    }

    let parsed = null;
    try {
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) {
        parsed = JSON.parse(match[0]);
      }
    } catch (parseErr) {
      logger.warn('LinkedIn Optimizer failed to parse Gemini JSON', {
        userId: req.user.id,
        error: parseErr.message,
      });
      return res.status(502).json({
        error: 'AI returned invalid JSON. Review was not saved — please try again.',
      });
    }

    const reviewId = uuidv4();
    const normalizedResult = normalizeAnalysisResult(parsed, reviewId);
    if (!normalizedResult) {
      logger.warn('LinkedIn Optimizer received malformed or empty structured result', {
        userId: req.user.id,
      });
      return res.status(502).json({
        error: 'AI returned an incomplete analysis. Review was not saved — please try again.',
      });
    }

    const inputPayload = {
      target_role,
      target_domain,
      headline,
      about,
      experience,
      skills,
      featured,
    };
    const createdAt = new Date().toISOString();

    const db = getDb();
    db.prepare(`
      INSERT INTO linkedin_reviews (id, user_id, target_role, input_json, result_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      reviewId,
      req.user.id,
      target_role || 'General Profile',
      JSON.stringify(inputPayload),
      JSON.stringify(normalizedResult),
      createdAt
    );

    logFeatureEvent({
      userId: req.user.id,
      feature: 'linkedin',
      eventType: 'analysis_completed',
      entityId: reviewId,
      payload: {
        review_id: reviewId,
        suggestion_type: 'review',
        target_role: target_role || 'General Profile',
        score: normalizedResult.score,
      },
    });

    return res.json({
      review: {
        id: reviewId,
        target_role: target_role || 'General Profile',
        input: inputPayload,
        result: normalizedResult,
        decisions: {},
        created_at: createdAt,
      },
    });
  } catch (err) {
    logger.error('POST /api/linkedin/analyze error', {
      userId: req.user?.id,
      error: err.message,
    });
    return res.status(500).json({ error: err.message || 'LinkedIn analysis failed.' });
  }
});

// ─── GET /api/linkedin/history ───────────────────────────────────────────────
router.get('/history', (req, res) => {
  try {
    const db = getDb();
    const rows = db.prepare(`
      SELECT id, target_role, result_json, created_at
      FROM linkedin_reviews
      WHERE user_id = ?
      ORDER BY created_at DESC
      LIMIT 30
    `).all(req.user.id);

    const reviews = rows.map(r => {
      let score = 0;
      try {
        const parsed = JSON.parse(r.result_json);
        score = typeof parsed?.score === 'number' ? parsed.score : 0;
      } catch {}
      return {
        id: r.id,
        target_role: r.target_role || 'General Profile',
        score,
        created_at: r.created_at,
      };
    });

    return res.json({ reviews });
  } catch (err) {
    logger.error('GET /api/linkedin/history error', {
      userId: req.user?.id,
      error: err.message,
    });
    return res.status(500).json({ error: 'Failed to load LinkedIn review history.' });
  }
});

// ─── GET /api/linkedin/:id ───────────────────────────────────────────────────
router.get('/:id', (req, res) => {
  try {
    const db = getDb();
    const row = db.prepare(`
      SELECT id, target_role, input_json, result_json, created_at
      FROM linkedin_reviews
      WHERE id = ? AND user_id = ?
    `).get(req.params.id, req.user.id);

    if (!row) {
      return res.status(404).json({ error: 'LinkedIn review not found.' });
    }

    let input = {};
    let result = {};
    try {
      input = JSON.parse(row.input_json);
    } catch {}
    try {
      result = JSON.parse(row.result_json);
    } catch {}

    const suggestionIds = collectSuggestionIds(result);
    const decisions = getLatestSuggestionDecisions(req.user.id, 'linkedin', suggestionIds);

    return res.json({
      review: {
        id: row.id,
        target_role: row.target_role || 'General Profile',
        input,
        result,
        decisions,
        created_at: row.created_at,
      },
    });
  } catch (err) {
    logger.error('GET /api/linkedin/:id error', {
      userId: req.user?.id,
      reviewId: req.params.id,
      error: err.message,
    });
    return res.status(500).json({ error: 'Failed to load LinkedIn review.' });
  }
});

module.exports = router;
