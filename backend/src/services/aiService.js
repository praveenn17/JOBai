'use strict';
const logger    = require('../utils/logger');
const { getAtsContext, ATS_SYSTEM_KNOWLEDGE } = require('./atsKnowledge');
const { generateContent } = require('./geminiService');

async function matchJobToResume(resumeText, jobDescription, jobTitle = '') {
  const prompt = `You are a world-class ATS specialist and senior recruiter with 15 years of experience.

ATS SCORING CONTEXT:
${getAtsContext()}

Use this ATS knowledge when scoring the resume.

TASK: Analyze this resume against the job description.

RESUME:
${resumeText}

JOB TITLE: ${jobTitle}
JOB DESCRIPTION:
${jobDescription}

Return ONLY valid JSON (no markdown):
{
  "match_score": <integer 0-100, weighted: 35% keywords, 25% experience, 15% education, 15% achievements, 10% format>,
  "skills_match": {
    "matched": ["exact skill from JD found in resume"],
    "missing": ["skill in JD not found in resume"],
    "ats_keywords_found": ["keyword ATS would flag as match"],
    "ats_keywords_missing": ["high-value keyword from JD that is absent"]
  },
  "experience_match": {
    "required_years": <number or null>,
    "candidate_years": <number or null>,
    "meets_requirement": <boolean>
  },
  "role_fit": { "score": <0-100>, "notes": "<brief>" },
  "missing_requirements": ["specific missing req"],
  "strengths": ["concrete strength relevant to JD"],
  "ats_issues": ["formatting or content issue hurting ATS score"],
  "recommendation": "<AUTO_APPLY if match_score >= 50, else ASK_USER>",
  "reason": "<specific explanation referencing actual resume vs JD>",
  "quick_wins": ["one change that would boost match score"]
}

SCORING: 80-100=Excellent AUTO_APPLY, 50-79=Good AUTO_APPLY, 0-49=Low ASK_USER. Be strict and realistic.`;

  try {
    const rawText = await generateContent(prompt);
    const clean = rawText.trim().replace(/```json|```/g, '').trim();
    let parsed;
    try {
      parsed = JSON.parse(clean);
    } catch {
      parsed = {
        match_score: 0,
        skills_match: {},
        missing_requirements: [],
        should_apply: false,
        recommendation: 'ASK_USER',
        reason: 'AI returned an unreadable response. Please try again.',
        ats_issues: [],
        strengths: [],
        quick_wins: [],
        _parse_error: true,
      };
    }
    return parsed;
  } catch (err) {
    logger.error('Job matching failed', { error: err.message });
    throw new Error(`Job matching failed: ${err.message}`);
  }
}

async function tailorResume(resumeText, jobDescription, jobTitle = '') {
  const prompt = `You are a world-class resume writer and ATS optimization expert.

ATS SCORING CONTEXT:
${getAtsContext()}

Use this ATS knowledge when tailoring the resume.

TASK: Rewrite this resume to MAXIMIZE ATS score for the target job.

ORIGINAL RESUME:
${resumeText}

TARGET JOB TITLE: ${jobTitle}
JOB DESCRIPTION:
${jobDescription}

MANDATORY RULES:
1. Extract ALL keywords from the JD and inject them NATURALLY
2. Mirror exact phrases from the JD (ATS does literal matching)
3. Use BOTH acronyms AND full forms: "REST APIs (Representational State Transfer)"
4. Rewrite experience bullets to highlight achievements relevant to THIS job
5. Add quantified metrics wherever possible (even estimates: ~30% improvement)
6. Reorder skills section to put JD-matching skills FIRST
7. Update professional summary to match this specific role
8. Keep ALL FACTS TRUE — never fabricate experience or skills
9. Use standard ATS-safe headings: SKILLS, EXPERIENCE, EDUCATION, PROJECTS, CERTIFICATIONS
10. NO tables, NO columns — single-column format only
11. Use strong action verbs: Engineered, Architected, Led, Optimized, Reduced, Scaled

Return ONLY the complete tailored resume text with clear sections. No JSON, no explanations.`;

  try {
    const rawText = await generateContent(prompt);
    return rawText.trim();
  } catch (err) {
    logger.error('Resume tailoring failed', { error: err.message });
    throw new Error(`Resume tailoring failed: ${err.message}`);
  }
}

async function generateApplicationAnswer(question, resumeText, jobDescription, wordLimit = 150, personality = 'formal_confident', userContext = '') {
  // PART A: Question Classification
  let questionType = 'general';
  try {
    const classifyPrompt = `Classify this job application question into ONE category. Return ONLY the category word.\nCategories: salary | gap | relocation | why_hire | general\nQuestion: "${question}"`;
    const crText = await generateContent(classifyPrompt);
    questionType = crText.trim().toLowerCase().replace(/[^a-z_]/g, '');
  } catch { questionType = 'general'; }

  const strategies = {
    salary:    `Strategy: Give a realistic salary range for Indian fresher market (3L-6L full-time, 10k-25k/month internship). Never undervalue.`,
    gap:       `Strategy: Frame gap as deliberate self-improvement (coursework, projects, certifications, GATE prep). Never defensive.`,
    relocation:`Strategy: Show openness. Candidate is in Kota, Rajasthan. Show flexibility but be realistic.`,
    why_hire:  `Strategy: Include top 2 technical skills + one specific internship achievement + clear value proposition. 120-180 words. No clichés.`,
    general:   `Strategy: Answer from resume facts only. If not in resume, say so honestly. Never fabricate.`
  };

  const toneInstructions = {
    formal:           `Tone: Polite, structured, professional. No contractions.`,
    confident:        `Tone: Strong, assertive, achievement-focused. Active voice.`,
    formal_confident: `Tone: Professional AND assertive. Structured but impactful. DEFAULT tone.`
  };

  const generatePrompt = `You are helping a job applicant craft a perfect application answer.

QUESTION TYPE: ${questionType}
QUESTION: "${question}"

CANDIDATE RESUME:
${resumeText}

JOB DESCRIPTION:
${jobDescription || 'Not provided'}

USER CONTEXT (salary expectations, location, etc.):
${userContext || 'Not provided'}

${strategies[questionType] || strategies.general}

${toneInstructions[personality] || toneInstructions.formal_confident}

SAFETY RULES:
- No fake claims or fabricated experience
- No weak filler phrases ("I am passionate about...", "team player", "quick learner")
- No robotic language
- Use user context (salary, location) when relevant

Length: ${questionType === 'why_hire' ? '120-180' : `${Math.round(wordLimit * 0.7)}-${wordLimit}`} words.
Write ONLY the answer. No preamble.`;

  try {
    const answerText = await generateContent(generatePrompt);
    const answer = answerText.trim();
    const banned = ['i am passionate', 'team player', 'hard worker', 'quick learner', 'results-driven'];
    const hasBanned = banned.some(b => answer.toLowerCase().includes(b));
    const wordCount = answer.split(/\s+/).length;

    if (wordCount < 30 || hasBanned) {
      const retryPrompt = generatePrompt + '\n\nPrevious answer was too short or contained generic phrases. Rewrite — be specific, concrete, avoid all clichés.';
      const retryText = await generateContent(retryPrompt);
      return retryText.trim();
    }
    return answer;
  } catch (err) {
    logger.error('Answer generation failed', { error: err.message });
    throw new Error(`Answer generation failed: ${err.message}`);
  }
}

async function generateEmailApplication(resumeText, companyName, role, companyInfo = '', personality = 'formal_confident', candidateName = '') {
  const toneMap = {
    formal:           'Polite, structured, professional, respectful. No contractions.',
    confident:        'Strong, clear, achievement-focused, active voice without boastfulness.',
    formal_confident: 'Professional AND assertive — structured, confident, and humble.'
  };

  const resolvedName = candidateName || 'Applicant';

  const prompt = `You are an expert job application copywriter.
Generate an elite, professional email job application and cover letter. Return ONLY valid JSON (no markdown).

CANDIDATE BACKGROUND:
${resumeText.substring(0, 3000)}

COMPANY: ${companyName}
ROLE: ${role}
COMPANY INFO: ${companyInfo || 'Not provided'}
TONE: ${toneMap[personality] || toneMap.formal_confident}

STANDARDS FOR EMAIL:
1. GREETING IS MANDATORY: Must start with "<p>Dear Hiring Manager,</p>" (or "<p>Dear Sir,</p>"). Never start directly with body text. Never use "Dear Sir/Madam".
2. OPENING & PURPOSE: Clearly state why you are reaching out in natural business English.
3. RELEVANT EXPERIENCE: Highlight 1-2 real projects/skills with specific technologies and outcomes.
4. CONNECTION: Connect your experience to the role at ${companyName}.
5. CALL TO ACTION: Polite, low-pressure request for an interview or conversation.
6. CLOSING: "<p>Best regards,<br>${resolvedName}</p>"
7. NO AI CLICHÉS: Banned: "My background bridges...", "immediate asset", "skills that map directly to", "Given [Company]'s focus", "uniquely positioned", "perfect fit".

STANDARDS FOR COVER LETTER:
- Salutation: Must begin with EXACTLY: "Dear Sir" (no comma, no Madam).
- 3 clean, impactful paragraphs with real project experience.
- Closing: Must end with EXACTLY:
  Sincerely,

  ${resolvedName}

Return JSON:
{
  "subject": "<compelling subject line>",
  "email_body": "<p>Dear Hiring Manager,</p><p>...</p><p>Best regards,<br>${resolvedName}</p>",
  "cover_letter": "Dear Sir\\n\\n...\\n\\nSincerely,\\n\\n${resolvedName}",
  "suggested_roles": ["<role 1>", "<role 2>", "<role 3>"]
}`;

  try {
    const rawText = await generateContent(prompt);
    const clean = rawText.trim().replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(clean);

    // Guarantee greeting in email_body
    if (!/^\s*<p>\s*(dear|hello|hi)\b/i.test(parsed.email_body || '')) {
      parsed.email_body = `<p>Dear Hiring Manager,</p>\n` + (parsed.email_body || '');
    }

    // Guarantee "Dear Sir" in cover_letter
    let cl = (parsed.cover_letter || '').trim();
    cl = cl.replace(/^(dear\s+(sir\s*,\s*madam|sir\s*\/\s*madam|sir|madam|hiring\s+manager)[,:\s]*)/i, '');
    cl = `Dear Sir\n\n` + cl.trim();
    if (!cl.includes(resolvedName)) {
      cl = cl.replace(/Sincerely,[\s\S]*$/i, `Sincerely,\n\n${resolvedName}`);
    }
    parsed.cover_letter = cl;

    return parsed;
  } catch (err) {
    logger.error('Email generation failed', { error: err.message });
    throw new Error(`Email generation failed: ${err.message}`);
  }
}

async function discoverJobs(resumeText, preferences) {
  const userPrefs = preferences || {};
  try {
    const roles    = userPrefs.preferred_roles    || 'Software Engineer, Developer';
    const locs     = userPrefs.preferred_locations || 'Remote, Bangalore';
    const skills   = userPrefs.skills             || '';
    const jobTypes = userPrefs.job_types          || 'Full-time, Internship';

    const prompt = `You are a job discovery assistant for an Indian job-seeker.

CANDIDATE PROFILE:
Preferred roles: ${roles}
Preferred locations: ${locs}
Key skills: ${skills}
Job types: ${jobTypes}

RESUME EXCERPT (first 800 chars):
${resumeText.substring(0, 800)}

TASK: Based on the resume and preferences above, generate exactly 8 specific, realistic job leads that this candidate should apply to.

Rules:
1. Only suggest roles at REAL, named companies (e.g. Google, Flipkart, Infosys, Razorpay, CRED, Swiggy, etc.)
2. For apply_url use the company's actual careers page or a real LinkedIn/Internshala search link
3. Write a 3-4 sentence description explaining the role's responsibilities and required skills
4. match_estimate must be 60-95 — be realistic given the resume
5. reason must reference a specific skill from the resume

Return ONLY a valid JSON object, no markdown:
{
  "recommended_roles": [
    {
      "title": "exact job title",
      "company": "real company name",
      "location": "city or Remote",
      "description": "3-4 sentence role description with required skills",
      "apply_url": "https://careers.[company].com or https://www.linkedin.com/jobs/search/?keywords=[title]+[company]",
      "match_estimate": <60-95>,
      "reason": "why this matches the candidate's profile",
      "keywords_to_use": ["keyword1", "keyword2", "keyword3"],
      "source": "ai_suggestion"
    }
  ],
  "search_queries": ["query1 for job boards", "query2", "query3"],
  "tips": "One actionable tip to improve job search success based on the resume."
}`;

    const rawText = await generateContent(prompt);
    let result = { recommended_roles: [], search_queries: [], tips: '' };
    try {
      const clean = rawText.trim().replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(clean);
      if (parsed.recommended_roles && Array.isArray(parsed.recommended_roles)) {
        result = parsed;
      } else if (Array.isArray(parsed)) {
        // fallback: AI returned an array directly
        result.recommended_roles = parsed;
      }
    } catch {
      result.recommended_roles = [];
    }
    return result;
  } catch (err) {
    logger.error('Job discovery failed', { error: err.message });
    throw new Error(`Job discovery failed: ${err.message}`);
  }
}

async function analyzeFeedbackAndLearn(feedbackHistory, resumeText) {
  if (!feedbackHistory || feedbackHistory.length < 2) return null;

  const summary = feedbackHistory.map(f => {
    let answersSnippet = '';
    if (f.answers_used) {
      try {
        const a = JSON.parse(f.answers_used);
        answersSnippet = a.slice(0, 2).map(x => `Q: ${(x.question || '').slice(0, 40)} | Tone: ${x.personality}`).join('; ');
      } catch {}
    }
    return `Job: ${f.job_title} @ ${f.company} | Score: ${f.match_score} | Outcome: ${f.outcome} | Resume: ${f.resume_version} | Answers: ${answersSnippet}`;
  }).join('\n');

  const prompt = `You are an AI career coach analyzing job application outcomes.

FEEDBACK HISTORY:
${summary}

CURRENT RESUME EXCERPT:
${resumeText.substring(0, 1500)}

Analyze patterns and return ONLY valid JSON:
{
  "success_rate": <0-100>,
  "top_performing_roles": ["role1", "role2"],
  "weak_areas": ["area1", "area2"],
  "resume_improvements": ["specific actionable improvement 1", "improvement 2"],
  "answer_strategy_improvements": ["what worked", "what to change"],
  "recommended_min_score": <40-90>,
  "success_probability_factors": ["factor1", "factor2"],
  "summary": "<2-sentence coaching insight>"
}`;

  try {
    const rawText = await generateContent(prompt);
    const clean = rawText.trim().replace(/```json|```/g, '').trim();
    return JSON.parse(clean);
  } catch (err) {
    logger.error('Learning analysis failed', { error: err.message });
    return null;
  }
}

module.exports = {
  matchJobToResume,
  tailorResume,
  generateApplicationAnswer,
  generateEmailApplication,
  discoverJobs,
  analyzeFeedbackAndLearn
};
