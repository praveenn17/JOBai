const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../database/db');
const authMiddleware = require('../middleware/auth');
const { matchJobToResume, tailorResume, discoverJobs } = require('../services/aiService');
const { generateDocxFromText } = require('../services/resumeService');
const { validateJobsArray } = require('../utils/validate');
const logger = require('../utils/logger');
const {
  runDiscoveryOrchestrator,
  getFeedForUser,
  actionFeedJob,
} = require('../services/jobProviders/discoveryOrchestrator');

const router = express.Router();

const { generateText } = require('../services/geminiService');
const { buildUserContext } = require('../utils/buildUserContext');

// Helper: get active resume for user
function getActiveResume(userId) {
  const db = getDb();
  const active = db.prepare('SELECT * FROM resumes WHERE user_id = ? AND is_active = 1 ORDER BY created_at DESC LIMIT 1').get(userId);
  if (active) return active;
  return db.prepare('SELECT * FROM resumes WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').get(userId);
}

// Helper: get AI-recommended match threshold from learning system (default 50 per spec)
function getMatchThreshold(userId) {
  const db = getDb();
  const insights = db.prepare('SELECT recommended_min_score FROM learning_insights WHERE user_id = ?').get(userId);
  const score = insights?.recommended_min_score;
  if (score && score >= 40 && score <= 90) return score;
  return 50;
}

// Helper: fetch full user context
function getUserFullContext(userId, resume) {
  const db = getDb();
  const profile = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(userId);
  const projects = db.prepare('SELECT * FROM user_projects WHERE user_id = ? ORDER BY display_order').all(userId);
  const experience = db.prepare('SELECT * FROM user_experience WHERE user_id = ? ORDER BY display_order').all(userId);
  const certs = db.prepare('SELECT * FROM user_certifications WHERE user_id = ? ORDER BY display_order').all(userId);
  const achievements = db.prepare('SELECT * FROM user_achievements WHERE user_id = ? ORDER BY display_order').all(userId);
  const user = db.prepare('SELECT email, phone FROM users WHERE id = ?').get(userId);

  return {
    profile, projects, experience, certs, achievements,
    userContext: buildUserContext(resume, profile, projects, experience, certs, achievements, user)
  };
}

// POST /api/jobs/check-questions - AI check if clarifying question is needed
router.post('/check-questions', authMiddleware, async (req, res) => {
  try {
    const { job_description, job_title = '' } = req.body;
    const resume = getActiveResume(req.user.id);
    const { userContext } = getUserFullContext(req.user.id, resume);

    const taskDescription = `Analyze candidate eligibility and match for the job: ${job_title}. Description: ${job_description ? job_description.substring(0, 1000) : 'General analysis'}`;

    const prompt = `You have this candidate's full profile:
${userContext}

Task: ${taskDescription}

Review the profile carefully. Is there any critical information missing that you NEED to perform this task well, that is NOT already in the profile above?

If YES: return ONE specific question.
If NO: return null.

Return ONLY valid JSON:
{
  "needs_clarification": true/false,
  "question": "the question text or null",
  "question_type": "text|number|select|multiselect",
  "options": ["option1","option2"] or null
}`;

    const raw = await generateText(prompt);
    let parsed = { needs_clarification: false, question: null, question_type: null, options: null };
    try {
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) parsed = JSON.parse(match[0]);
    } catch (pe) {
      logger.warn('Failed to parse check-questions response', { raw });
    }

    return res.json(parsed);
  } catch (err) {
    logger.error('jobs check-questions error', { error: err.message });
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/analyze - analyze up to 10 jobs against resume
router.post('/analyze', authMiddleware, async (req, res) => {
  try {
    const { jobs, user_answers } = req.body; // [{ title, description, apply_url, company }], optional user_answers: { question: answer }

    if (!jobs || !Array.isArray(jobs) || jobs.length === 0) {
      return res.status(400).json({ error: 'Provide an array of jobs to analyze.' });
    }
    if (jobs.length > 10) {
      return res.status(400).json({ error: 'Maximum 10 jobs per request.' });
    }

    // Validate input
    const { valid, errors } = validateJobsArray(jobs);
    if (!valid) {
      return res.status(400).json({ error: errors.join('; ') });
    }

    const resume = getActiveResume(req.user.id);
    if (!resume || !resume.parsed_text) {
      return res.status(400).json({ error: 'No active parsed resume found. Please upload your resume first.' });
    }

    const { userContext: baseUserContext } = getUserFullContext(req.user.id, resume);
    let userContext = baseUserContext;

    if (user_answers && Object.keys(user_answers).length > 0) {
      userContext += `\n\nADDITIONAL INFORMATION FROM USER:\n${Object.entries(user_answers).map(([q, a]) => `Q: ${q}\nA: ${a}`).join('\n')}`;
    }

    // Fix 2: Use learning-system recommended threshold (evolves with feedback)
    const threshold = getMatchThreshold(req.user.id);
    const db = getDb();
    const results = [];

    for (const job of jobs) {
      const { title, description, apply_url, company } = job;

      if (!description) {
        results.push({ title, apply_url, error: 'No job description provided', status: 'skipped' });
        continue;
      }

      // Check if already applied (applications is single source of truth)
      const alreadyApplied = db.prepare(`
        SELECT a.id FROM applications a
        JOIN jobs j ON a.job_id = j.id
        WHERE a.user_id = ? AND a.status = 'applied'
          AND (
            (j.apply_url IS NOT NULL AND j.apply_url != '' AND j.apply_url = ?)
            OR (j.job_listing_id IS NOT NULL AND j.job_listing_id = ?)
            OR (j.id = ?)
          )
      `).get(req.user.id, apply_url || '', job.job_listing_id || '', job.job_id || job.id || '');

      if (alreadyApplied) {
        results.push({ title, apply_url, status: 'skipped', reason: 'Already applied to this job.' });
        continue;
      }

      // Check rejected list
      const rejected = db.prepare('SELECT id FROM rejected_jobs WHERE user_id = ? AND apply_url = ?').get(req.user.id, apply_url);
      if (rejected) {
        results.push({ title, apply_url, status: 'skipped', reason: 'Job previously rejected by user.' });
        continue;
      }

      try {
        // Run AI match with userContext
        const matchResult = await matchJobToResume(userContext, description, title);

        // Save/update job in DB — store recommendation field
        const existingJob = db.prepare('SELECT id FROM jobs WHERE apply_url = ? AND user_id = ?').get(apply_url, req.user.id);
        let jobId;
        const recommendation = matchResult.recommendation || (matchResult.match_score >= threshold ? 'AUTO_APPLY' : 'ASK_USER');

        if (existingJob) {
          jobId = existingJob.id;
          db.prepare(`
            UPDATE jobs SET title = ?, company = ?, description = ?, match_score = ?,
              skills_matched = ?, missing_requirements = ?, should_apply = ?, match_reason = ?, status = 'analyzed'
            WHERE id = ? AND user_id = ?
          `).run(
            title, company, description, matchResult.match_score,
            JSON.stringify(matchResult.skills_match),
            JSON.stringify(matchResult.missing_requirements),
            recommendation === 'AUTO_APPLY' ? 1 : 0,
            matchResult.reason, jobId, req.user.id
          );
        } else {
          jobId = uuidv4();
          db.prepare(`
            INSERT INTO jobs (id, user_id, title, company, description, apply_url, match_score,
              skills_matched, missing_requirements, should_apply, match_reason, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'analyzed')
          `).run(
            jobId, req.user.id, title, company || 'Unknown', description,
            apply_url, matchResult.match_score,
            JSON.stringify(matchResult.skills_match),
            JSON.stringify(matchResult.missing_requirements),
            recommendation === 'AUTO_APPLY' ? 1 : 0,
            matchResult.reason
          );
        }

        results.push({
          job_id: jobId,
          title,
          company,
          apply_url,
          match_score: matchResult.match_score,
          recommendation,                          // AUTO_APPLY | ASK_USER
          should_apply: recommendation === 'AUTO_APPLY',
          reason: matchResult.reason,
          skills_match: matchResult.skills_match,
          missing_requirements: matchResult.missing_requirements,
          experience_match: matchResult.experience_match,
          strengths: matchResult.strengths,
          threshold_used: threshold,
          // status drives UI: auto_apply (≥50), ask_user (<50), skipped, error
          status: recommendation === 'AUTO_APPLY' ? 'auto_apply' : 'ask_user'
        });

      } catch (matchErr) {
        logger.error('Match error for job', { title, error: matchErr.message });
        results.push({ title, apply_url, status: 'error', reason: matchErr.message });
      }
    }

    // Log
    const successCount = results.filter(r => r.status === 'ready_to_apply').length;
    db.prepare('INSERT INTO logs (id, user_id, type, action, details, status) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uuidv4(), req.user.id, 'matching', 'analyze_jobs', `Analyzed ${jobs.length} jobs. ${successCount} ready to apply.`, 'success');

    // FIX 10: Notify user about analysis results
    db.prepare(`
      INSERT INTO notifications (id, user_id, type, title, message)
      VALUES (?, ?, 'info', ?, ?)
    `).run(
      require('uuid').v4(),
      req.user.id,
      'Jobs Analyzed',
      `${results.filter(r => r.status !== 'error').length} job(s) analyzed. ` +
      `${results.filter(r => r.should_apply).length} recommended.`
    );

    res.json({ results, summary: { total: jobs.length, ready: successCount, skipped: results.filter(r => r.status === 'skipped').length } });

  } catch (err) {
    logger.error('Job analysis error', { error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/:id/tailor - tailor resume for a specific job
router.post('/:id/tailor', authMiddleware, async (req, res) => {
  try {
    const db = getDb();
    const job = db.prepare('SELECT * FROM jobs WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
    if (!job) return res.status(404).json({ error: 'Job not found.' });

    const resume = getActiveResume(req.user.id);
    if (!resume || !resume.parsed_text) {
      return res.status(400).json({ error: 'No active resume with parsed text found.' });
    }

    const userConfirmed = req.body?.user_confirmed === true;
    if (job.match_score < 50 && !userConfirmed) {
      return res.status(400).json({
        error: `Match score (${job.match_score}%) is below 50%. Pass user_confirmed: true to proceed.`,
        requires_confirmation: true, match_score: job.match_score
      });
    }

    const tailoredText = await tailorResume(resume.parsed_text, job.description, job.title);
    const docxPath = await generateDocxFromText(tailoredText, `tailored_${job.title.replace(/[^a-z0-9]/gi, '_')}`);

    db.prepare('INSERT INTO logs (id, user_id, type, action, details, status) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uuidv4(), req.user.id, 'resume', 'tailor', `Tailored for: ${job.title}`, 'success');

    res.json({
      message: 'Resume tailored successfully.',
      tailored_text: tailoredText,
      docx_path: docxPath,
      job_title: job.title
    });
  } catch (err) {
    logger.error('Tailoring error', { error: err.message });
    res.status(500).json({ error: err.message });
  }
});



// GET /api/jobs - list all jobs
router.get('/', authMiddleware, (req, res) => {
  try {
    const db = getDb();
    const { status, min_score } = req.query;

    let query = 'SELECT * FROM jobs WHERE user_id = ?';
    const params = [req.user.id];

    if (status) { query += ' AND status = ?'; params.push(status); }
    if (min_score) { query += ' AND match_score >= ?'; params.push(parseInt(min_score)); }

    query += ' ORDER BY match_score DESC, discovered_at DESC';

    const jobs = db.prepare(query).all(...params);
    res.json({ jobs: jobs.map(j => ({ ...j, skills_matched: JSON.parse(j.skills_matched || '{}'), missing_requirements: JSON.parse(j.missing_requirements || '[]') })) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/jobs/:id/reject
router.post('/:id/reject', authMiddleware, (req, res) => {
  try {
    const db = getDb();
    const job = db.prepare('SELECT * FROM jobs WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
    if (!job) return res.status(404).json({ error: 'Job not found.' });

    db.prepare(`
      INSERT OR IGNORE INTO rejected_jobs (id, user_id, apply_url, job_title)
      VALUES (?, ?, ?, ?)
    `).run(uuidv4(), req.user.id, job.apply_url, job.title);

    db.prepare('UPDATE jobs SET status = ? WHERE id = ? AND user_id = ?').run('rejected', job.id, req.user.id);
    res.json({ message: 'Job rejected. It will not appear in future suggestions.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/discover - Real job discovery using orchestrator (Remotive & Adzuna)
router.post('/discover', authMiddleware, async (req, res) => {
  try {
    const db = getDb();
    const resume = getActiveResume(req.user.id);
    const profile = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(req.user.id);
    if ((!resume || !resume.parsed_text) && !profile) {
      return res.status(400).json({ error: 'Please upload your resume or complete your profile first.' });
    }

    const { query, keywords, location, country } = req.body || {};
    const result = await runDiscoveryOrchestrator(req.user.id, {
      query: query || keywords || '',
      location: location || '',
      country: country || '',
    });

    db.prepare('INSERT INTO logs (id, user_id, type, action, details, status) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uuidv4(), req.user.id, 'job_discovery', 'discover_jobs',
           `Job discovery: ${result.stored_count} live listings synchronized`, 'success');

    res.json({
      stored_count: result.stored_count,
      discovered: result.discovered,
      search_queries: result.search_queries,
      sources: result.sources,
      provider_counts: result.provider_counts,
      tips: result.tips,
      message: result.message,
    });
  } catch (err) {
    logger.error('Job discovery error', { error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// GET /api/jobs/discovered - get discovered job cards by status
router.get('/discovered', authMiddleware, (req, res) => {
  try {
    const { status = 'pending', page = 1, limit = 25, search = '', provider = '' } = req.query;
    const feed = getFeedForUser(req.user.id, { status, page, limit, search, provider });
    res.set('Cache-Control', 'no-store');
    res.json({
      jobs: feed.jobs,
      pending_count: feed.pending_count,
      total: feed.total,
      provider_counts: feed.provider_counts,
    });
  } catch (err) {
    logger.error('Get discovered jobs error', { error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// GET /api/jobs/discovered/rejected-list - get rejected discovered jobs
router.get('/discovered/rejected-list', authMiddleware, (req, res) => {
  try {
    const feed = getFeedForUser(req.user.id, { status: 'rejected', limit: 100 });
    res.json({ jobs: feed.jobs });
  } catch (err) {
    logger.error('Get rejected jobs error', { error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// POST /api/jobs/discovered/:id/restore - restore a rejected discovered job back to pending
router.post('/discovered/:id/restore', authMiddleware, (req, res) => {
  try {
    const result = actionFeedJob(req.user.id, req.params.id, 'restore');
    return res.json(result);
  } catch (err) {
    logger.error('Restore discovered job error', { error: err.message });
    res.status(err.status || 500).json({ error: err.message });
  }
});

// POST /api/jobs/discovered/:id/action - apply or reject a discovered job
router.post('/discovered/:id/action', authMiddleware, (req, res) => {
  try {
    const { action, description, apply_url } = req.body;
    if (!action || !['apply', 'reject', 'save'].includes(action)) {
      return res.status(400).json({ error: "action must be 'apply', 'reject', or 'save'" });
    }

    const result = actionFeedJob(req.user.id, req.params.id, action, { description, apply_url });
    return res.json(result);
  } catch (err) {
    logger.error('Action discovered job error', { error: err.message });
    return res.status(err.status || 500).json({ error: err.message });
  }
});

// GET /api/jobs/:id - get a single job by ID (must be LAST to avoid shadowing specific routes)
router.get('/:id', authMiddleware, (req, res) => {
  try {
    const db = getDb();
    const job = db.prepare('SELECT * FROM jobs WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user.id);
    if (!job) return res.status(404).json({ error: 'Job not found.' });
    res.json({
      job: {
        ...job,
        skills_matched:       JSON.parse(job.skills_matched       || '{}'),
        missing_requirements: JSON.parse(job.missing_requirements || '[]'),
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
