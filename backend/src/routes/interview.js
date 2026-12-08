/**
 * Interview Prep Coach Routes
 *
 * POST /api/interview/start             — generate 10-12 role/profile-grounded questions
 * POST /api/interview/:sessionId/answer — evaluate typed answer (rejects blank, limits length)
 * POST /api/interview/:sessionId/skip   — mark question skipped (can still be answered later)
 * POST /api/interview/:sessionId/finish — compute code-calculated category stats + 7-day plan
 * GET  /api/interview/sessions          — list user's practice sessions
 * GET  /api/interview/:id               — load full session with answers & useful ratings
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { v4: uuidv4 } = require('uuid');
const router = express.Router();

const authMiddleware = require('../middleware/auth');
const { getDb } = require('../database/db');
const logger = require('../utils/logger');
const { generateText } = require('../services/geminiService');
const { buildUserContext } = require('../utils/buildUserContext');
const { logFeatureEvent, getLatestSuggestionDecisions } = require('../services/eventLogger');

// Auth MUST run before per-user rate limiting so req.user.id is always populated
router.use(authMiddleware);

function createInterviewAiLimiter(maxPerHour = 50) {
  return rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: maxPerHour,
    keyGenerator: (req) => `interview_user:${req.user?.id || 'anon'}`,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Interview Coach AI request limit reached (50 per hour). Please wait before making more AI requests.' },
  });
}

const interviewAiLimiter = createInterviewAiLimiter(50);

const ALLOWED_LEVELS = new Set(['fresher', 'junior', 'mid']);
const ALLOWED_FOCUS = new Set(['technical', 'hr', 'behavioral', 'project']);
const MAX_ANSWER_CHARS = 4000;

const FALLBACK_MODELS = ['gemini-flash-lite-latest', 'gemini-3.1-flash-lite'];

function isTransientAiError(err) {
  const msg = String(err?.message || '');
  return /503|Service Unavailable|high demand|overloaded|UNAVAILABLE|429|RESOURCE_EXHAUSTED/i.test(msg);
}

/**
 * Call geminiService.generateText with automatic fallback models when the
 * default Gemini model experiences a temporary 503 high-demand spike.
 */
async function generateInterviewText(prompt) {
  try {
    return await generateText(prompt);
  } catch (err) {
    if (!isTransientAiError(err)) {
      throw err;
    }

    let lastErr = err;
    const configured = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    for (const fallbackModel of FALLBACK_MODELS) {
      if (fallbackModel === configured) continue;
      logger.warn('Interview Coach falling back after Gemini transient error', {
        failedModel: configured,
        fallbackModel,
        error: lastErr.message,
      });
      try {
        return await generateText(prompt, fallbackModel);
      } catch (fbErr) {
        lastErr = fbErr;
        if (!isTransientAiError(fbErr)) throw fbErr;
      }
    }
    throw lastErr;
  }
}

function safeParseJson(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Parse a JSON object returned by Gemini defensively, stripping code fences
 * and repairing common invalid backslash escapes or trailing commas.
 */
function parseAiJsonObject(raw) {
  if (!raw || typeof raw !== 'string') {
    return { parsed: null, error: 'Empty AI response' };
  }
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '');
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) {
    return { parsed: null, error: 'No JSON object found in AI response' };
  }

  const candidate = match[0];
  try {
    return { parsed: JSON.parse(candidate), error: null };
  } catch (firstErr) {
    try {
      const repaired = candidate
        .replace(/\\(?!["\\/bfnrtu])/g, '')
        .replace(/,\s*([}\]])/g, '$1');
      return { parsed: JSON.parse(repaired), error: null };
    } catch {
      return { parsed: null, error: firstErr.message };
    }
  }
}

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

  const hasResumeText = Boolean(resume?.parsed_text && resume.parsed_text.trim().length > 20);
  const profileSkillsCount = [
    profile?.technical_skills,
    profile?.programming_languages,
    profile?.frameworks,
    profile?.databases,
    profile?.cloud_skills,
  ].reduce((sum, col) => sum + safeParseJson(col, []).length, 0);

  const hasProjectsInProfile = projects.length > 0;
  const resumeMentionsProjects = hasResumeText && /\bprojects?\b/i.test(resume.parsed_text);
  const hasAnyProjectData = hasProjectsInProfile || resumeMentionsProjects;
  const hasAnyContext =
    hasResumeText ||
    hasProjectsInProfile ||
    experience.length > 0 ||
    profileSkillsCount > 0 ||
    Boolean(profile?.professional_summary || profile?.career_objective);

  return {
    resume,
    profile,
    projects,
    experience,
    hasAnyProjectData,
    hasAnyContext,
    userContext: buildUserContext(resume, profile, projects, experience, certs, achievements, user),
  };
}

function normalizeFocusList(rawFocus) {
  if (!Array.isArray(rawFocus) || rawFocus.length === 0) {
    return ['technical', 'hr', 'behavioral', 'project'];
  }
  const clean = [...new Set(rawFocus.map(f => String(f || '').trim().toLowerCase()).filter(f => ALLOWED_FOCUS.has(f)))];
  return clean.length > 0 ? clean : ['technical', 'hr', 'behavioral', 'project'];
}

function normalizeQuestionCategory(rawCat, allowedFocus) {
  const c = String(rawCat || '').trim().toLowerCase();
  if (ALLOWED_FOCUS.has(c) && allowedFocus.includes(c)) return c;
  if (c.includes('proj') && allowedFocus.includes('project')) return 'project';
  if (c.includes('behav') && allowedFocus.includes('behavioral')) return 'behavioral';
  if (c.includes('hr') && allowedFocus.includes('hr')) return 'hr';
  if (c.includes('tech') && allowedFocus.includes('technical')) return 'technical';
  return allowedFocus[0] || 'technical';
}

function getViewedQuestionSet(db, sessionId, userId) {
  const rows = db.prepare(
    'SELECT question_id FROM interview_answer_views WHERE session_id = ? AND user_id = ?'
  ).all(sessionId, userId);
  return new Set(rows.map(r => r.question_id));
}

function computeCategoryStats(questions, answers, viewedQuestionIds = new Set()) {
  const viewedSet = viewedQuestionIds instanceof Set
    ? viewedQuestionIds
    : new Set(Array.isArray(viewedQuestionIds) ? viewedQuestionIds : []);

  const answerByQId = new Map();
  for (const a of answers) {
    answerByQId.set(a.question_id, a);
  }

  const buckets = new Map();
  for (const q of questions) {
    const cat = q.category || 'technical';
    if (!buckets.has(cat)) {
      buckets.set(cat, { category: cat, total: 0, answered: 0, skipped: 0, viewed: 0, countedForAvg: 0, scoreSum: 0 });
    }
    const b = buckets.get(cat);
    b.total += 1;

    const ans = answerByQId.get(q.id);
    const isViewed = viewedSet.has(q.id) || Boolean(ans?.answer_viewed);
    if (isViewed) {
      b.viewed += 1;
    }

    if (ans) {
      if (ans.skipped) {
        b.skipped += 1;
      } else if (typeof ans.score === 'number' && Number.isFinite(ans.score)) {
        b.answered += 1;
        // Answers submitted after viewing the ideal answer are excluded from score averages
        if (!isViewed) {
          b.countedForAvg += 1;
          b.scoreSum += ans.score;
        }
      }
    }
  }

  const by_category = [];
  let totalAnswered = 0;
  let totalSkipped = 0;
  let totalViewed = 0;
  let totalCountedForAvg = 0;
  let totalScoreSum = 0;

  for (const b of buckets.values()) {
    const avg = b.countedForAvg > 0 ? Math.round((b.scoreSum / b.countedForAvg) * 10) / 10 : null;
    by_category.push({
      category: b.category,
      total: b.total,
      answered: b.answered,
      skipped: b.skipped,
      viewed: b.viewed,
      counted_for_average: b.countedForAvg,
      average_score: avg,
      display: avg !== null ? `${avg}/10` : 'not attempted',
    });
    totalAnswered += b.answered;
    totalSkipped += b.skipped;
    totalViewed += b.viewed;
    totalCountedForAvg += b.countedForAvg;
    totalScoreSum += b.scoreSum;
  }

  const overall_average = totalCountedForAvg > 0
    ? Math.round((totalScoreSum / totalCountedForAvg) * 10) / 10
    : null;
  return {
    by_category,
    total_questions: questions.length,
    answered_count: totalAnswered,
    skipped_count: totalSkipped,
    viewed_count: totalViewed,
    overall_average,
  };
}

// ─── POST /api/interview/start ───────────────────────────────────────────────
router.post('/start', interviewAiLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    const role = typeof body.role === 'string' ? body.role.trim() : '';
    if (!role) {
      return res.status(400).json({ error: 'Target role is required.' });
    }

    const level = typeof body.level === 'string' && ALLOWED_LEVELS.has(body.level.toLowerCase())
      ? body.level.toLowerCase()
      : 'fresher';
    const jobDescription = typeof body.job_description === 'string' ? body.job_description.trim().slice(0, 8000) : '';
    const requestedFocus = normalizeFocusList(body.focus);

    const { hasAnyContext, hasAnyProjectData, userContext } = getUserFullContext(req.user.id);
    const warnings = [];
    let effectiveFocus = [...requestedFocus];

    if (!hasAnyContext) {
      warnings.push('No profile or resume data found. Questions are based only on your target role, level, and job description.');
    }

    if (requestedFocus.includes('project') && !hasAnyProjectData) {
      warnings.push('No project data found in your profile or resume. Continuing with your other selected categories without inventing projects.');
      effectiveFocus = effectiveFocus.filter(f => f !== 'project');
      if (effectiveFocus.length === 0) {
        effectiveFocus = ['technical', 'behavioral'];
      }
    }

    const projectInstruction = effectiveFocus.includes('project')
      ? '- CRITICAL PROJECT RULE: "project" is selected — include AT LEAST 3 deep-dive questions specifically referencing the candidate\'s REAL projects listed in their profile or resume by exact name. NEVER invent or assume any project not explicitly present above.'
      : '- Do NOT ask about or invent candidate projects.';

    const prompt = `You are a strict technical & behavioral interviewer conducting realistic mock interview preparation.

TARGET ROLE: ${role}
EXPERIENCE LEVEL: ${level}
FOCUS CATEGORIES ALLOWED: ${effectiveFocus.join(', ')}
${jobDescription ? `JOB DESCRIPTION:\n${jobDescription}\n` : ''}
CANDIDATE PROFILE & RESUME:
${userContext}

INSTRUCTIONS:
1. Generate between 10 and 12 interview questions (aim for 10-12 distinct questions).
2. Ground technical, HR, behavioral, and project questions in the candidate's ACTUAL skills, internships/work experience, and projects from the profile/resume above.
${projectInstruction}
3. Only assign category values from this exact list: ${effectiveFocus.join(', ')}.
4. Every question must include why interviewers ask it, concrete criteria for a strong answer, and a concise ideal_answer.
5. CRITICAL RULES FOR ideal_answer:
   - Write 3-5 crisp sentences giving an actual strong ${level}-level answer (spoken interview phrasing).
   - Reference ONLY skills, projects, internships, education, or achievements explicitly present in CANDIDATE PROFILE & RESUME above.
   - NEVER invent projects, companies/employers, job titles, courses, or fake numbers/metrics (such as "reduced latency by 40%", "handled 10,000 users", or "team of 5") unless those exact numbers exist in CANDIDATE PROFILE & RESUME above.
   - If the candidate profile/resume lacks a relevant project or metric for a question, explain the technical steps, reasoning, and trade-offs cleanly in general terms without fabricating experience or numbers.
6. Return ONLY valid JSON matching this schema:
{
  "questions": [
    {
      "category": "${effectiveFocus[0]}",
      "question": "string",
      "why_asked": "string",
      "what_good_looks_like": "string",
      "ideal_answer": "string"
    }
  ]
}`;

    const raw = await generateInterviewText(prompt);
    if (!raw || typeof raw !== 'string' || !raw.trim()) {
      return res.status(502).json({ error: 'AI returned an empty response while generating questions. Please try again.' });
    }

    const { parsed, error: parseErr } = parseAiJsonObject(raw);
    if (parseErr) {
      logger.warn('Interview start invalid AI JSON', { userId: req.user.id, error: parseErr });
      return res.status(502).json({ error: 'AI returned invalid JSON while generating questions. Please try again.' });
    }

    if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      return res.status(502).json({ error: 'AI did not generate valid interview questions. Please try again.' });
    }

    const sessionId = uuidv4();
    const questions = parsed.questions
      .filter(q => q && typeof q.question === 'string' && q.question.trim())
      .slice(0, 12)
      .map((q, idx) => ({
        id: `${sessionId}:q:${idx + 1}`,
        category: normalizeQuestionCategory(q.category, effectiveFocus),
        question: q.question.trim(),
        why_asked: typeof q.why_asked === 'string' ? q.why_asked.trim() : '',
        what_good_looks_like: typeof q.what_good_looks_like === 'string' ? q.what_good_looks_like.trim() : '',
        ideal_answer: typeof q.ideal_answer === 'string' && q.ideal_answer.trim()
          ? q.ideal_answer.trim()
          : null,
      }));

    if (questions.length === 0) {
      return res.status(502).json({ error: 'AI returned empty questions. Please try again.' });
    }

    const nowIso = new Date().toISOString();
    const db = getDb();
    db.prepare(`
      INSERT INTO interview_sessions (
        id, user_id, role, level, job_description, focus_json,
        questions_json, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'in_progress', ?, ?)
    `).run(
      sessionId,
      req.user.id,
      role,
      level,
      jobDescription || null,
      JSON.stringify(effectiveFocus),
      JSON.stringify(questions),
      nowIso,
      nowIso
    );

    return res.status(201).json({
      session: {
        id: sessionId,
        role,
        level,
        job_description: jobDescription || null,
        focus: effectiveFocus,
        questions,
        answers: [],
        viewed_question_ids: [],
        summary: null,
        ratings: {},
        status: 'in_progress',
        created_at: nowIso,
      },
      warnings,
    });
  } catch (err) {
    logger.error('POST /api/interview/start error', { userId: req.user?.id, error: err.message });
    if (isTransientAiError(err)) {
      return res.status(503).json({ error: 'AI service is temporarily busy due to high demand. Please try again in a few moments.' });
    }
    return res.status(500).json({ error: err.message || 'Failed to start interview session.' });
  }
});

// ─── POST /api/interview/:sessionId/answer ───────────────────────────────────
router.post('/:sessionId/answer', interviewAiLimiter, async (req, res) => {
  try {
    const db = getDb();
    const session = db.prepare(
      'SELECT * FROM interview_sessions WHERE id = ? AND user_id = ?'
    ).get(req.params.sessionId, req.user.id);

    if (!session) {
      return res.status(404).json({ error: 'Interview session not found.' });
    }
    if (session.status === 'completed') {
      return res.status(400).json({ error: 'This interview session is completed and cannot accept new answers.' });
    }

    const { question_id, answer } = req.body || {};
    const trimmedAnswer = typeof answer === 'string' ? answer.trim() : '';

    // Blank answers rejected deterministically in code with no AI call
    if (!trimmedAnswer) {
      return res.status(400).json({ error: 'Answer cannot be blank. Write an answer or use Skip.' });
    }
    if (trimmedAnswer.length > MAX_ANSWER_CHARS) {
      return res.status(400).json({ error: `Answer exceeds maximum length of ${MAX_ANSWER_CHARS} characters.` });
    }

    const questions = safeParseJson(session.questions_json, []);
    const questionObj = questions.find(q => q.id === question_id);
    if (!questionObj) {
      return res.status(400).json({ error: 'Question not found in this interview session.' });
    }

    const { userContext } = getUserFullContext(req.user.id);

    const prompt = `You are evaluating a candidate's practice interview answer.

ROLE: ${session.role} (${session.level})
QUESTION (${questionObj.category}): ${questionObj.question}
WHY INTERVIEWERS ASK THIS: ${questionObj.why_asked || 'Assess competency'}
WHAT GOOD LOOKS LIKE: ${questionObj.what_good_looks_like || 'Clear, structured, grounded answer'}

CANDIDATE REAL PROFILE & RESUME (ONLY source of true candidate facts):
${userContext}

CANDIDATE SUBMITTED ANSWER:
${trimmedAnswer}

STRICT EVALUATION RUBRIC (calibrate expectations strictly to candidate level: "${session.level}"):
- 0: Off-topic, blank filler, jokes, or fails to address the question.
- 1-3: Very vague, overly generic, or mostly technically wrong.
- 4-6: Factually correct direction, but shallow (missing clear mechanism, reasoning, or specifics).
- 7-8: Clear, structured answer backed by a real example or concrete implementation detail appropriate for a ${session.level} candidate.
- 9-10: Excellent, comprehensive, crisp reasoning with strong depth, edge-case awareness, and real proof for a ${session.level} candidate.

ADDITIONAL RULES:
1. Score strictly using the 0-10 rubric above calibrated to "${session.level}" (do not expect senior production architecture from a fresher, and do not give >3 to vague hand-waving or >1 to off-topic text).
2. State clearly in "gaps" what was missing relative to the rubric.
3. "improved_answer" must rewrite the answer clearly using ONLY true facts from the candidate's profile, resume, and submitted answer. NEVER invent fake employers, metrics, projects, or experience.
4. Return ONLY valid JSON:
{
  "score": 0,
  "strengths": ["string"],
  "gaps": ["string"],
  "improved_answer": "string",
  "follow_up_question": "string"
}`;

    const raw = await generateInterviewText(prompt);
    if (!raw || typeof raw !== 'string' || !raw.trim()) {
      return res.status(502).json({ error: 'AI returned an empty evaluation. Your typed answer was kept — please try again.' });
    }

    const { parsed, error: parseErr } = parseAiJsonObject(raw);
    if (parseErr) {
      logger.warn('Interview answer invalid AI JSON', { userId: req.user.id, error: parseErr });
      return res.status(502).json({ error: 'AI returned invalid JSON. Your typed answer was kept — please try again.' });
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || typeof parsed.improved_answer !== 'string') {
      return res.status(502).json({ error: 'AI evaluation was incomplete. Your typed answer was kept — please try again.' });
    }

    const numScore = Number(parsed.score);
    const score = Number.isFinite(numScore) ? Math.max(0, Math.min(10, Math.round(numScore * 10) / 10)) : 0;

    const feedback = {
      score,
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(s => String(s || '').trim()).filter(Boolean) : [],
      gaps: Array.isArray(parsed.gaps) ? parsed.gaps.map(g => String(g || '').trim()).filter(Boolean) : [],
      improved_answer: parsed.improved_answer.trim(),
      follow_up_question: typeof parsed.follow_up_question === 'string' ? parsed.follow_up_question.trim() : '',
    };

    const nowIso = new Date().toISOString();
    const ansId = uuidv4();

    db.prepare(`
      INSERT INTO interview_answers (
        id, session_id, user_id, question_id, category, question_text,
        answer_text, skipped, score, feedback_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
      ON CONFLICT(session_id, question_id) DO UPDATE SET
        answer_text = excluded.answer_text,
        skipped = 0,
        score = excluded.score,
        feedback_json = excluded.feedback_json,
        updated_at = excluded.updated_at
    `).run(
      ansId,
      session.id,
      req.user.id,
      questionObj.id,
      questionObj.category,
      questionObj.question,
      trimmedAnswer,
      score,
      JSON.stringify(feedback),
      nowIso,
      nowIso
    );

    db.prepare('UPDATE interview_sessions SET updated_at = ? WHERE id = ? AND user_id = ?')
      .run(nowIso, session.id, req.user.id);

    const viewedRow = db.prepare(
      'SELECT 1 FROM interview_answer_views WHERE session_id = ? AND user_id = ? AND question_id = ?'
    ).get(session.id, req.user.id, questionObj.id);
    const answerViewed = Boolean(viewedRow);

    logFeatureEvent({
      userId: req.user.id,
      feature: 'interview',
      eventType: 'answer_submitted',
      entityId: questionObj.id,
      payload: {
        session_id: session.id,
        category: questionObj.category,
        score,
        answer_viewed: answerViewed,
      },
    });

    return res.json({
      answer: {
        question_id: questionObj.id,
        category: questionObj.category,
        answer_text: trimmedAnswer,
        skipped: false,
        answer_viewed: answerViewed,
        score,
        feedback,
        updated_at: nowIso,
      },
    });
  } catch (err) {
    logger.error('POST /api/interview/:sessionId/answer error', {
      userId: req.user?.id,
      sessionId: req.params.sessionId,
      error: err.message,
    });
    if (isTransientAiError(err)) {
      return res.status(503).json({ error: 'AI service is temporarily busy due to high demand. Your typed answer has been kept — please retry in a few moments.' });
    }
    return res.status(500).json({ error: err.message || 'Failed to evaluate answer.' });
  }
});

// ─── POST /api/interview/:sessionId/skip ─────────────────────────────────────
router.post('/:sessionId/skip', (req, res) => {
  try {
    const db = getDb();
    const session = db.prepare(
      'SELECT * FROM interview_sessions WHERE id = ? AND user_id = ?'
    ).get(req.params.sessionId, req.user.id);

    if (!session) {
      return res.status(404).json({ error: 'Interview session not found.' });
    }
    if (session.status === 'completed') {
      return res.status(400).json({ error: 'This interview session is completed and questions cannot be skipped.' });
    }

    const { question_id } = req.body || {};
    const questions = safeParseJson(session.questions_json, []);
    const questionObj = questions.find(q => q.id === question_id);
    if (!questionObj) {
      return res.status(400).json({ error: 'Question not found in this interview session.' });
    }

    const nowIso = new Date().toISOString();
    const ansId = uuidv4();

    db.prepare(`
      INSERT INTO interview_answers (
        id, session_id, user_id, question_id, category, question_text,
        answer_text, skipped, score, feedback_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, 1, NULL, NULL, ?, ?)
      ON CONFLICT(session_id, question_id) DO UPDATE SET
        answer_text = NULL,
        skipped = 1,
        score = NULL,
        feedback_json = NULL,
        updated_at = excluded.updated_at
    `).run(
      ansId,
      session.id,
      req.user.id,
      questionObj.id,
      questionObj.category,
      questionObj.question,
      nowIso,
      nowIso
    );

    db.prepare('UPDATE interview_sessions SET updated_at = ? WHERE id = ? AND user_id = ?')
      .run(nowIso, session.id, req.user.id);

    logFeatureEvent({
      userId: req.user.id,
      feature: 'interview',
      eventType: 'question_skipped',
      entityId: questionObj.id,
      payload: {
        session_id: session.id,
        category: questionObj.category,
      },
    });

    return res.json({ skipped: true, question_id: questionObj.id });
  } catch (err) {
    logger.error('POST /api/interview/:sessionId/skip error', {
      userId: req.user?.id,
      sessionId: req.params.sessionId,
      error: err.message,
    });
    return res.status(500).json({ error: 'Failed to skip question.' });
  }
});

// ─── POST /api/interview/:sessionId/view-answer ──────────────────────────────
router.post('/:sessionId/view-answer', (req, res) => {
  try {
    const db = getDb();
    const session = db.prepare(
      'SELECT * FROM interview_sessions WHERE id = ? AND user_id = ?'
    ).get(req.params.sessionId, req.user.id);

    if (!session) {
      return res.status(404).json({ error: 'Interview session not found.' });
    }
    if (session.status === 'completed') {
      return res.status(400).json({ error: 'This interview session is completed and read-only.' });
    }

    const { question_id } = req.body || {};
    const questions = safeParseJson(session.questions_json, []);
    const questionObj = questions.find(q => q.id === question_id);
    if (!questionObj) {
      return res.status(400).json({ error: 'Question not found in this interview session.' });
    }

    const existingAnswer = db.prepare(
      'SELECT skipped, score FROM interview_answers WHERE session_id = ? AND user_id = ? AND question_id = ?'
    ).get(session.id, req.user.id, questionObj.id);

    // If user already submitted an evaluated answer BEFORE clicking Show Answer, preserve their earned score
    if (existingAnswer && existingAnswer.skipped === 0 && typeof existingAnswer.score === 'number') {
      return res.json({
        answer_viewed: false,
        already_submitted: true,
        question_id: questionObj.id,
      });
    }

    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT OR IGNORE INTO interview_answer_views (id, session_id, user_id, question_id, viewed_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(uuidv4(), session.id, req.user.id, questionObj.id, nowIso);

    return res.json({
      answer_viewed: true,
      already_submitted: false,
      question_id: questionObj.id,
    });
  } catch (err) {
    logger.error('POST /api/interview/:sessionId/view-answer error', {
      userId: req.user?.id,
      sessionId: req.params.sessionId,
      error: err.message,
    });
    return res.status(500).json({ error: 'Failed to record Show Answer state.' });
  }
});

// ─── POST /api/interview/:sessionId/finish ───────────────────────────────────
router.post('/:sessionId/finish', interviewAiLimiter, async (req, res) => {
  try {
    const db = getDb();
    const session = db.prepare(
      'SELECT * FROM interview_sessions WHERE id = ? AND user_id = ?'
    ).get(req.params.sessionId, req.user.id);

    if (!session) {
      return res.status(404).json({ error: 'Interview session not found.' });
    }

    if (session.status === 'completed' && session.summary_json) {
      return res.json({ summary: safeParseJson(session.summary_json, {}) });
    }

    const questions = safeParseJson(session.questions_json, []);
    const answerRows = db.prepare(
      'SELECT * FROM interview_answers WHERE session_id = ? AND user_id = ?'
    ).all(session.id, req.user.id);
    const viewedSet = getViewedQuestionSet(db, session.id, req.user.id);

    const stats = computeCategoryStats(questions, answerRows, viewedSet);

    // Must have interacted with at least one question before finishing
    if (stats.answered_count === 0 && stats.skipped_count === 0 && stats.viewed_count === 0) {
      return res.status(400).json({
        error: 'Answer, skip, or view at least one question before finishing the session.',
      });
    }

    const answerByQId = new Map(answerRows.map(a => [a.question_id, a]));

    const answeredDigest = answerRows
      .filter(a => !a.skipped && typeof a.score === 'number')
      .map(a => {
        const fb = safeParseJson(a.feedback_json, {});
        const viewedTag = viewedSet.has(a.question_id) ? ' [answer viewed before submit - excluded from average]' : '';
        return `[${a.category}]${viewedTag} Q: ${a.question_text}\nScore: ${a.score}/10\nGaps: ${(fb.gaps || []).join('; ') || 'None noted'}`;
      })
      .join('\n\n');

    const unattemptedOrSkippedDigest = questions
      .filter(q => {
        const a = answerByQId.get(q.id);
        return !a || a.skipped || viewedSet.has(q.id);
      })
      .map(q => `[${q.category}] ${q.question}`)
      .join('\n');

    const categoryDigest = stats.by_category
      .map(c => `${c.category}: ${c.display} (answered ${c.answered}, skipped ${c.skipped}, answer viewed ${c.viewed})`)
      .join('\n');

    const { userContext } = stats.answered_count === 0
      ? getUserFullContext(req.user.id)
      : { userContext: '' };

    const prompt = `Summarize this candidate's mock interview performance and create a targeted 7-day preparation plan.

ROLE: ${session.role} (${session.level})
CATEGORY RESULTS (already calculated — do not recalculate numbers):
${categoryDigest}

ANSWERED QUESTIONS & IDENTIFIED GAPS:
${answeredDigest || 'Candidate skipped or viewed answers without unassisted scoring — base weaknesses and 7-day plan on the unattempted/skipped topics and candidate profile.'}
${unattemptedOrSkippedDigest ? `\nSKIPPED, VIEWED, OR UNATTEMPTED TOPICS:\n${unattemptedOrSkippedDigest}\n` : ''}${userContext ? `\nCANDIDATE PROFILE & RESUME:\n${userContext.slice(0, 4000)}\n` : ''}
Return ONLY valid JSON:
{
  "top_weaknesses": ["weakness 1", "weakness 2", "weakness 3"],
  "seven_day_plan": [
    { "day": "Day 1", "focus": "topic", "tasks": ["task 1", "task 2"] },
    { "day": "Day 2", "focus": "topic", "tasks": ["task 1", "task 2"] },
    { "day": "Day 3", "focus": "topic", "tasks": ["task 1", "task 2"] },
    { "day": "Day 4", "focus": "topic", "tasks": ["task 1", "task 2"] },
    { "day": "Day 5", "focus": "topic", "tasks": ["task 1", "task 2"] },
    { "day": "Day 6", "focus": "topic", "tasks": ["task 1", "task 2"] },
    { "day": "Day 7", "focus": "topic", "tasks": ["task 1", "task 2"] }
  ]
}`;

    const raw = await generateInterviewText(prompt);
    if (!raw || typeof raw !== 'string' || !raw.trim()) {
      return res.status(502).json({ error: 'AI returned an empty summary. Session kept open — please retry Finish.' });
    }

    const { parsed, error: parseErr } = parseAiJsonObject(raw);
    if (parseErr) {
      logger.warn('Interview finish invalid AI JSON', { userId: req.user.id, error: parseErr });
      return res.status(502).json({ error: 'AI returned invalid JSON for summary. Session kept open — please retry Finish.' });
    }

    if (!parsed || !Array.isArray(parsed.top_weaknesses) || !Array.isArray(parsed.seven_day_plan)) {
      return res.status(502).json({ error: 'AI summary was incomplete. Session kept open — please retry Finish.' });
    }

    const summary = {
      ...stats,
      top_weaknesses: parsed.top_weaknesses.map(w => String(w || '').trim()).filter(Boolean).slice(0, 3),
      seven_day_plan: parsed.seven_day_plan
        .filter(d => d && typeof d === 'object')
        .slice(0, 7)
        .map((d, idx) => ({
          day: String(d.day || `Day ${idx + 1}`).trim(),
          focus: String(d.focus || '').trim(),
          tasks: Array.isArray(d.tasks) ? d.tasks.map(t => String(t || '').trim()).filter(Boolean) : [],
        })),
    };

    const nowIso = new Date().toISOString();
    db.prepare(`
      UPDATE interview_sessions
      SET status = 'completed', summary_json = ?, completed_at = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(JSON.stringify(summary), nowIso, nowIso, session.id, req.user.id);

    return res.json({ summary });
  } catch (err) {
    logger.error('POST /api/interview/:sessionId/finish error', {
      userId: req.user?.id,
      sessionId: req.params.sessionId,
      error: err.message,
    });
    if (isTransientAiError(err)) {
      return res.status(503).json({ error: 'AI service is temporarily busy due to high demand. Session kept open — please retry Finish.' });
    }
    return res.status(500).json({ error: err.message || 'Failed to finish session.' });
  }
});

// ─── GET /api/interview/sessions ─────────────────────────────────────────────
router.get('/sessions', (req, res) => {
  try {
    const db = getDb();
    const sessions = db.prepare(`
      SELECT id, role, level, focus_json, questions_json, summary_json, status, created_at, updated_at, completed_at
      FROM interview_sessions
      WHERE user_id = ?
      ORDER BY created_at DESC
      LIMIT 30
    `).all(req.user.id);

    const list = sessions.map((s) => {
      const questions = safeParseJson(s.questions_json, []);
      const answerRows = db.prepare(
        'SELECT question_id, category, skipped, score FROM interview_answers WHERE session_id = ? AND user_id = ?'
      ).all(s.id, req.user.id);
      const viewedSet = getViewedQuestionSet(db, s.id, req.user.id);
      const stats = computeCategoryStats(questions, answerRows, viewedSet);

      return {
        id: s.id,
        role: s.role,
        level: s.level,
        focus: safeParseJson(s.focus_json, []),
        status: s.status,
        total_questions: stats.total_questions,
        answered_count: stats.answered_count,
        skipped_count: stats.skipped_count,
        viewed_count: stats.viewed_count,
        overall_average: stats.overall_average,
        created_at: s.created_at,
        updated_at: s.updated_at,
        completed_at: s.completed_at,
      };
    });

    return res.json({ sessions: list });
  } catch (err) {
    logger.error('GET /api/interview/sessions error', { userId: req.user?.id, error: err.message });
    return res.status(500).json({ error: 'Failed to load interview sessions.' });
  }
});

// ─── GET /api/interview/:id ──────────────────────────────────────────────────
router.get('/:id', (req, res) => {
  try {
    const db = getDb();
    const row = db.prepare(
      'SELECT * FROM interview_sessions WHERE id = ? AND user_id = ?'
    ).get(req.params.id, req.user.id);

    if (!row) {
      return res.status(404).json({ error: 'Interview session not found.' });
    }

    const questions = safeParseJson(row.questions_json, []);
    const answerRows = db.prepare(
      'SELECT * FROM interview_answers WHERE session_id = ? AND user_id = ?'
    ).all(row.id, req.user.id);
    const viewedSet = getViewedQuestionSet(db, row.id, req.user.id);

    const answers = answerRows.map(a => ({
      question_id: a.question_id,
      category: a.category,
      answer_text: a.answer_text,
      skipped: a.skipped === 1,
      answer_viewed: viewedSet.has(a.question_id),
      score: a.score,
      feedback: safeParseJson(a.feedback_json, null),
      updated_at: a.updated_at,
    }));

    const questionIds = questions.map(q => q.id).filter(Boolean);
    const ratings = getLatestSuggestionDecisions(req.user.id, 'interview', questionIds);

    return res.json({
      session: {
        id: row.id,
        role: row.role,
        level: row.level,
        job_description: row.job_description,
        focus: safeParseJson(row.focus_json, []),
        questions,
        answers,
        viewed_question_ids: [...viewedSet],
        summary: safeParseJson(row.summary_json, null),
        ratings,
        status: row.status,
        created_at: row.created_at,
        updated_at: row.updated_at,
        completed_at: row.completed_at,
      },
    });
  } catch (err) {
    logger.error('GET /api/interview/:id error', { userId: req.user?.id, sessionId: req.params.id, error: err.message });
    return res.status(500).json({ error: 'Failed to load interview session.' });
  }
});

module.exports = router;
module.exports.computeCategoryStats = computeCategoryStats;
module.exports.createInterviewAiLimiter = createInterviewAiLimiter;
