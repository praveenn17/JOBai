const { generateContent } = require('./geminiService');
const { generateResumePDF, generateCoverLetterPDF } = require('./pdfService');
const { generateDocxFromText } = require('./resumeService');
const logger = require('../utils/logger');

// ─── 5 Email Templates (structure + tone variation) ───────────────────────────
const EMAIL_TEMPLATES = [
  {
    index: 0,
    style: 'Professional narrative',
    opening: 'connection_to_company',
    closing: 'forward_looking',
    description: 'Leads with why this specific company, ends with a specific ask'
  },
  {
    index: 1,
    style: 'Achievement-first',
    opening: 'lead_with_result',
    closing: 'mutual_benefit',
    description: 'Opens with a quantified achievement, pivots to role fit'
  },
  {
    index: 2,
    style: 'Problem-solution',
    opening: 'company_challenge',
    closing: 'offer_value',
    description: 'Identifies a company challenge, positions candidate as solution'
  },
  {
    index: 3,
    style: 'Concise direct',
    opening: 'direct_ask',
    closing: 'brief_cta',
    description: 'Short, punchy, respects their time — under 150 words'
  },
  {
    index: 4,
    style: 'Curiosity-driven',
    opening: 'interesting_observation',
    closing: 'open_ended_question',
    description: 'Opens with a genuine observation about the company, ends with a question'
  },
];

// ─── Anti-spam: banned / overused phrases ─────────────────────────────────────
// ─── Anti-spam & quality standards: banned / overused / robotic AI phrases ───
const BANNED_PHRASES = [
  'urgent', 'application for', 'i am applying', 'job opportunity',
  'i would like to express', 'please find attached', 'to whom it may concern',
  'dear sir/madam', 'hello sir/madam', 'dear sir, madam',
  'i am a hard worker', 'passionate about', 'team player', 'results-driven', 'detail-oriented',
  'my background bridges', 'immediate asset', 'makes me an immediate asset',
  'skills that map directly', 'map directly to', 'uniquely positioned',
  'thrilled to leverage', 'perfect fit', 'proven track record', 'synergy', 'innovative and dynamic'
];

// ─── Anti-spam: subject line templates ────────────────────────────────────────
const SUBJECT_TEMPLATES = [
  (role, company) => `${role} — ${company} fit?`,
  (role, company) => `Re: ${role} role at ${company}`,
  (role, company) => `Quick note — ${role} at ${company}`,
  (role, company) => `${company} × ${role} — Worth a conversation?`,
  (role, company) => `${role} background — ${company} alignment`,
  (role, company) => `Exploring ${role} opportunities — ${company}`,
];

async function generateVariedEmail({
  resumeText, userContext = '', profile = {}, user = {}, candidateName = '',
  companyName, role, companyInfo, personality, outreachContext = 'direct_application',
  templateIndex, subjectVariant, existingSubjectsUsed = [],
  strategyHints = null, personalizationType = 'company_mention',
  recipientEmail = '', recipientName = ''
}) {
  const template = EMAIL_TEMPLATES[templateIndex % EMAIL_TEMPLATES.length];

  // 1. Resolve candidate full name
  const resolvedCandidateName = (
    candidateName ||
    [profile?.first_name, profile?.middle_name, profile?.last_name].filter(Boolean).join(' ') ||
    user?.name ||
    profile?.name ||
    ''
  ).trim();

  // 2. Resolve recipient name & greeting
  let detectedRecipientName = (recipientName || '').trim();
  if (!detectedRecipientName && recipientEmail) {
    const userPart = recipientEmail.split('@')[0] || '';
    if (!/^(hr|careers?|jobs?|info|contact|support|recruiting|admin|team|talent|hello)$/i.test(userPart)) {
      const cleanPart = userPart.split(/[._-]/)[0];
      if (cleanPart && cleanPart.length >= 2 && cleanPart.length <= 15 && /^[a-zA-Z]+$/.test(cleanPart)) {
        detectedRecipientName = cleanPart.charAt(0).toUpperCase() + cleanPart.slice(1).toLowerCase();
      }
    }
  }

  let defaultGreeting = 'Dear Hiring Manager,';
  if (detectedRecipientName) {
    defaultGreeting = `Dear ${detectedRecipientName},`;
  } else if (outreachContext === 'referral_request') {
    defaultGreeting = 'Hello,';
  } else if (personality === 'formal') {
    defaultGreeting = 'Dear Sir,';
  }

  // 3. Context-specific purpose & CTA guidance
  const contextGuidance = {
    direct_application: {
      purpose: 'Formal job application inquiring about consideration for the specific role.',
      cta: 'Low-pressure, respectful request to connect briefly or review code samples.',
      exampleCta: 'If this aligns with what your team needs, I would welcome the opportunity to connect briefly or share further details.'
    },
    recruiter_outreach: {
      purpose: 'Direct outreach to a recruiter or talent partner about the open role.',
      cta: 'Ask whether they are open to a brief introductory conversation or reviewing your profile.',
      exampleCta: 'I have attached my resume and cover letter for your review. Would you be open to a brief introductory call this week or next?'
    },
    referral_request: {
      purpose: 'Reaching out politely to an existing employee to ask about a referral or team culture.',
      cta: 'Politely ask if they would feel comfortable referring you. DO NOT demand a 15-minute call.',
      exampleCta: 'If you feel my background is a solid match, would you be comfortable referring me for this position? Either way, I appreciate your time and consideration.'
    },
    internship_inquiry: {
      purpose: 'Inquiring about internship or early-career developer opportunities.',
      cta: 'Ask if the engineering team is taking on interns for the upcoming cycle.',
      exampleCta: 'I would love to learn if your team is considering interns for this cycle, and I would be glad to share project demos or discuss further.'
    },
    hiring_manager_intro: {
      purpose: 'Direct outreach to an engineering manager demonstrating practical technical competence.',
      cta: 'Low-pressure offer to discuss how your past technical work relates to their current systems.',
      exampleCta: 'If this sounds relevant to what your team is currently building, I would be glad to share a quick overview or answer any questions.'
    },
    application_followup: {
      purpose: 'Polite follow-up on a previously submitted application for this position.',
      cta: 'Check in on status and reiterate interest with a fresh relevant point.',
      exampleCta: 'I wanted to check in on the status of my application and reiterate my interest in contributing to your engineering team.'
    }
  }[outreachContext] || {
    purpose: 'Professional outreach regarding an engineering opportunity.',
    cta: 'Polite, low-pressure request for consideration or conversation.',
    exampleCta: 'If this aligns with what your team needs, I would welcome the opportunity to connect briefly.'
  };

  const strategySection = strategyHints ? `
LEARNED STRATEGY (apply these insights from past performance):
- Opening style that works: ${strategyHints.bestOpening || 'not specified'}
- Closing style that works: ${strategyHints.bestClosing || 'not specified'}
- Target length: ${strategyHints.bestLength || '120-160'} words
- Phrases that got responses: ${strategyHints.promote.join(', ') || 'none yet'}
- Phrases to AVOID (poor performers): ${strategyHints.avoid.join(', ') || 'none yet'}
` : '';

  let subject = '';
  for (let i = 0; i < SUBJECT_TEMPLATES.length; i++) {
    const candidate = SUBJECT_TEMPLATES[(subjectVariant + i) % SUBJECT_TEMPLATES.length](role, companyName);
    if (!existingSubjectsUsed.includes(candidate)) {
      subject = candidate;
      break;
    }
  }
  if (!subject) subject = SUBJECT_TEMPLATES[subjectVariant % SUBJECT_TEMPLATES.length](role, companyName);

  const personalities = [
    'formal_confident', 'friendly_professional',
    'concise_direct', 'enthusiastic_genuine', 'analytical_detailed'
  ];
  const defaultPersonality = personalities[Math.floor(Math.random() * personalities.length)];

  const toneMap = {
    formal: 'Polite, structured, professional, respectful. No contractions.',
    confident: 'Strong, clear, achievement-focused, active voice without boastfulness.',
    formal_confident: 'Professional AND assertive — well-structured, confident, and humble.',
    friendly_professional: 'Warm, personable, yet professional and respectful of time.',
    concise_direct: 'Short, punchy, direct to the point without filler.',
    enthusiastic_genuine: 'Authentic interest in the company and engineering mission.',
    analytical_detailed: 'Data-driven, logical, highlighting technical metrics and real outcomes.',
  };
  const tone = toneMap[personality] || toneMap[defaultPersonality] || toneMap.formal_confident;

  // Prioritize rich user context if available, fallback to resumeText
  const contextSnippet = (userContext || resumeText || '').substring(0, 3000);

  const prompt = `You are a world-class professional career advisor and executive copywriter.
Generate an elite, 9/10+ quality outreach email and cover letter that sound authentically human, polished, and compelling.

CANDIDATE VERIFIED PROFILE & BACKGROUND:
${contextSnippet}

TARGET COMPANY: ${companyName}
TARGET ROLE: ${role}
RECIPIENT EMAIL: ${recipientEmail || 'Not specified'}
${detectedRecipientName ? `RECIPIENT NAME: ${detectedRecipientName}` : ''}
OUTREACH CONTEXT: ${outreachContext} (${contextGuidance.purpose})
${companyInfo ? `COMPANY CONTEXT: ${companyInfo}` : ''}

TEMPLATE STYLE: ${template.style}
TONE: ${tone}
${strategySection}

CRITICAL RULES FOR 9/10+ OUTREACH EMAIL QUALITY:

1. GREETING IS MANDATORY:
   - The email MUST start with an appropriate greeting on its own line:
     ${detectedRecipientName ? `Use: "Dear ${detectedRecipientName}," or "Hello ${detectedRecipientName},"` : `Use: "${defaultGreeting}"`}
   - NEVER begin directly with a body paragraph.
   - NEVER use "Dear Sir/Madam" or "Hello Sir/Madam".

2. OPENING & PURPOSE (1-2 sentences):
   - Clearly state why you are reaching out in natural, confident business English.
   - Purpose context: ${contextGuidance.purpose}

3. RELEVANT EXPERIENCE (1 tight paragraph, 3-4 sentences):
   - Highlight 1 or 2 concrete, verified accomplishments or technical projects from the candidate's background.
   - Mention the specific technologies and the real outcome or problem solved.
   - Be confident but humble: let the work speak for itself.
   - NEVER make exaggerated or boastful claims.

4. CONNECTION TO THE ROLE (1-2 sentences):
   - Concisely explain how your background connects to the role at ${companyName}.
   - Grounded in factual reality — do not fabricate company initiatives.

5. CLEAR, CONTEXT-MATCHED CALL TO ACTION (1 sentence):
   - Low-pressure, respectful of recipient's time:
   - Context guidance: "${contextGuidance.exampleCta}"

6. PROFESSIONAL SIGN-OFF:
   - "Best regards," followed by "${resolvedCandidateName || 'the candidate'}" and links (LinkedIn, Portfolio) if available.

7. STRICTLY BANNED PHRASES (DO NOT USE ANY OF THESE):
   - "My background bridges..."
   - "makes me an immediate asset..."
   - "an immediate asset to your team"
   - "skills that map directly to..."
   - "map directly to"
   - "Given [Company]'s focus on..."
   - "I am uniquely positioned"
   - "thrilled to leverage"
   - "perfect fit"
   - "urgent", "application for", "please find attached", "to whom it may concern"
   - "passionate about", "team player", "results-driven", "synergy", "cutting-edge"

8. LENGTH & FORMAT:
   - 110-150 words total body.
   - Return email body as clean HTML paragraphs using <p> tags.

9. COVER LETTER SPECIFICATION:
   - Salutation: Must begin with EXACTLY: "Dear Sir" (no comma, no Madam).
   - Paragraph 1: Engaging hook connecting background to ${role} at ${companyName}.
   - Paragraph 2: Specific evidence — 2 concrete projects/accomplishments with technologies and outcomes.
   - Paragraph 3: Specific rationale for ${companyName} and professional closing ask.
   - Sign-off: Must end with EXACTLY:
     Sincerely,

     ${resolvedCandidateName || 'Applicant'}
     (NEVER "John Doe", never a placeholder).

Return ONLY valid JSON (no markdown formatting, no code fences):
{
  "subject": "compelling, natural subject line",
  "email_body": "<p>Dear ...</p><p>...</p><p>Best regards,<br>${resolvedCandidateName || 'Applicant'}</p>",
  "cover_letter": "Dear Sir\\n\\n...\\n\\nSincerely,\\n\\n${resolvedCandidateName || 'Applicant'}",
  "suggested_roles": ["<suggested role 1>", "<suggested role 2>", "<suggested role 3>"]
}`;

  try {
    const rawText = await generateContent(prompt);
    const clean = rawText.trim().replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    const result = JSON.parse(clean);

    let emailHtml = result.email_body || '';

    // ── Guarantee 1: Mandatory Greeting ──────────────────────────────────────
    const hasGreeting = /^\s*<p>\s*(dear|hello|hi|good\s+morning|good\s+afternoon)\b/i.test(emailHtml);
    if (!hasGreeting) {
      emailHtml = `<p>${defaultGreeting}</p>\n` + emailHtml;
    } else {
      // Fix any accidental "Dear Sir/Madam" or "Hello Sir/Madam"
      emailHtml = emailHtml.replace(
        /<p>\s*(dear|hello)\s+sir\s*[\/,]\s*madam[,:\s]*<\/p>/gi,
        `<p>${defaultGreeting}</p>`
      );
    }

    // ── Guarantee 2: Purge Robotic AI Clichés ────────────────────────────────
    emailHtml = emailHtml
      .replace(/\bmy background bridges robust backend architecture with practical machine learning implementation\b/gi, 'I have hands-on experience in backend systems and practical machine learning')
      .replace(/\bmy background bridges\b/gi, 'My background includes')
      .replace(/\bmakes me an immediate asset to your engineering team\b/gi, 'allows me to contribute effectively to your engineering projects')
      .replace(/\bmakes me an immediate asset\b/gi, 'enables me to make meaningful contributions')
      .replace(/\ban immediate asset\b/gi, 'a strong contributor')
      .replace(/\bskills that map directly to\b/gi, 'experience that aligns well with')
      .replace(/\bmap directly to\b/gi, 'align with')
      .replace(/Given [^,]+'s focus on delivering scalable, enterprise-grade digital solutions,?\s*/gi, '')
      .replace(/Given [^,]+'s focus on [^,]+,?\s*/gi, '')
      .replace(/\bI am uniquely positioned to\b/gi, 'I am well-prepared to')
      .replace(/\bI would be thrilled to leverage my expertise\b/gi, 'I would welcome the opportunity to apply my skills')
      .replace(/\bI believe I would be a perfect fit\b/gi, 'I am confident in my ability to contribute');

    // ── Guarantee 3: Professional Sign-Off with Real Name & Links ─────────────
    if (resolvedCandidateName && !emailHtml.includes(resolvedCandidateName)) {
      const links = [
        profile?.linkedin_url ? `<a href="${profile.linkedin_url}">LinkedIn</a>` : '',
        profile?.portfolio_url ? `<a href="${profile.portfolio_url}">Portfolio</a>` : '',
        profile?.github_url ? `<a href="${profile.github_url}">GitHub</a>` : ''
      ].filter(Boolean).join(' | ');

      if (!/best regards|sincerely|warm regards|regards/i.test(emailHtml)) {
        emailHtml += `\n<p>Best regards,<br><strong>${resolvedCandidateName}</strong>${links ? '<br>' + links : ''}</p>`;
      }
    }

    // ── Guarantee 4: Cover Letter Clean Standard ──────────────────────────────
    let coverLetter = (result.cover_letter || '').trim();

    // Enforce "Dear Sir" (no comma, no Madam)
    coverLetter = coverLetter.replace(
      /^(dear\s+(sir\s*,\s*madam|sir\s*\/\s*madam|sir|madam|hiring\s+manager)[,:\s]*)/i,
      ''
    );
    coverLetter = `Dear Sir\n\n` + coverLetter.trim();

    // Replace any placeholder signature like "John Doe" with user's actual name
    const finalCandidateName = resolvedCandidateName || 'Applicant';
    coverLetter = coverLetter
      .replace(/Sincerely,\s*(John Doe|Candidate|Your Name|\[User's Actual Full Name\]|\[Your Name\])/gi, `Sincerely,\n\n${finalCandidateName}`)
      .replace(/\n\s*(Sincerely|Best regards)[,\s]*$/i, `\n\nSincerely,\n\n${finalCandidateName}`);

    if (finalCandidateName && !coverLetter.includes(finalCandidateName)) {
      if (!/sincerely,/i.test(coverLetter)) {
        coverLetter += `\n\nSincerely,\n\n${finalCandidateName}`;
      } else {
        coverLetter = coverLetter.replace(/sincerely,[\s\S]*$/i, `Sincerely,\n\n${finalCandidateName}`);
      }
    }

    return {
      subject: result.subject || `${role} — ${companyName}`,
      email_body: emailHtml,
      cover_letter: coverLetter,
      suggested_roles: result.suggested_roles || [],
      template_index: templateIndex
    };
  } catch (err) {
    logger.error('Email variation generation failed', { error: err.message });
    throw new Error(`Email variation failed: ${err.message}`);
  }
}

async function generateResumeVariant(resumeText, candidateName, variant) {
  const variantStyles = {
    0: 'Standard format: Experience → Skills → Education → Certifications',
    1: 'Compact format: Skills summary → Experience (condensed bullets) → Education',
    2: 'Skills-first format: Technical Skills highlighted first → Experience → Education',
  };

  const style = variantStyles[variant % 3] || variantStyles[0];

  const prompt = `Rewrite this resume in a DIFFERENT FORMAT to avoid pattern detection by email systems.

FORMAT TO USE: ${style}

ORIGINAL RESUME:
${resumeText}

RULES:
- Keep all facts and data IDENTICAL — do not add or remove experience/skills
- Change the structure, section order, and bullet phrasing
- Vary sentence beginnings (not all starting with action verbs)
- Keep ATS keywords but rephrase surrounding text
- Maintain professional quality

Return ONLY the rewritten resume text. No explanations.`;

  try {
    const rawText = await generateContent(prompt);
    const variantText = rawText.trim();

    const baseName = `resume_v${variant}_${Date.now()}`;
    const pdfPath = await generateResumePDF(variantText, baseName).catch(() => null);
    const docxPath = await generateDocxFromText(variantText, baseName).catch(() => null);

    return { text: variantText, pdf_path: pdfPath, docx_path: docxPath, variant };
  } catch (err) {
    logger.error('Resume variant generation failed', { error: err.message, variant });
    throw err;
  }
}

async function generateCoverLetterVariant(coverLetterText, candidateName, companyName, role, variant, profile = {}) {
  const toneVariants = [
    'Enthusiastic but professional — shows genuine excitement about the company and engineering mission',
    'Measured and analytical — focuses on concrete outcomes, architectural challenges, and specific contributions',
    'Narrative approach — opens with a compelling technical problem solved that connects directly to the role',
  ];
  const tone = toneVariants[variant % 3];
  const resolvedName = candidateName || profile?.name || 'Applicant';

  const prompt = `Rewrite this cover letter with a DIFFERENT tone and phrasing structure.

NEW TONE: ${tone}
COMPANY: ${companyName}
ROLE: ${role}

ORIGINAL COVER LETTER:
${coverLetterText}

CRITICAL RULES:
- Keep all factual claims identical (same achievements, same skills)
- Salutation: Must begin with EXACTLY: "Dear Sir" (no comma, no Madam)
- Closing: Must end with EXACTLY:
  Sincerely,

  ${resolvedName}
  (Never use "John Doe" or placeholders)
- No banned AI phrases: "passionate about", "team player", "immediate asset", "bridges backend", "map directly to"
- 3 clean paragraphs, plain text
- Natural, human-sounding business English

Return ONLY the rewritten cover letter text.`;

  try {
    const rawText = await generateContent(prompt);
    let variantText = rawText.trim();

    // Enforce "Dear Sir" (no comma, no Madam)
    variantText = variantText.replace(
      /^(dear\s+(sir\s*,\s*madam|sir\s*\/\s*madam|sir|madam|hiring\s+manager)[,:\s]*)/i,
      ''
    );
    variantText = `Dear Sir\n\n` + variantText.trim();

    // Enforce "Sincerely,\n\n[User's Actual Full Name]"
    variantText = variantText
      .replace(/Sincerely,\s*(John Doe|Candidate|Your Name|\[User's Actual Full Name\]|\[Your Name\])/gi, `Sincerely,\n\n${resolvedName}`)
      .replace(/\n\s*(Sincerely|Best regards)[,\s]*$/i, `\n\nSincerely,\n\n${resolvedName}`);

    if (resolvedName && !variantText.includes(resolvedName)) {
      if (!/sincerely,/i.test(variantText)) {
        variantText += `\n\nSincerely,\n\n${resolvedName}`;
      } else {
        variantText = variantText.replace(/sincerely,[\s\S]*$/i, `Sincerely,\n\n${resolvedName}`);
      }
    }

    const pdfPath = await generateCoverLetterPDF(variantText, resolvedName, companyName, role, profile).catch(() => null);
    return { text: variantText, pdf_path: pdfPath };
  } catch (err) {
    logger.error('Cover letter variant generation failed', { error: err.message });
    throw err;
  }
}

function getInitialStrategy(userId = null) {
  const personalities = [
    'formal_confident', 'friendly_professional',
    'concise_direct', 'enthusiastic_genuine', 'analytical_detailed'
  ];
  const defaultPersonality = personalities[Math.floor(Math.random() * personalities.length)];
  return {
    best_tone: defaultPersonality,
    best_personalization: 'company_mention',
    best_length_range: '150-200',
    best_opening_style: null,
    best_closing_style: null,
    avoid_patterns: [],
    promote_patterns: [],
    template_weights: {}
  };
}

module.exports = {
  generateVariedEmail,
  generateResumeVariant,
  generateCoverLetterVariant,
  EMAIL_TEMPLATES,
  BANNED_PHRASES,
  personalities: [
    'formal_confident', 'friendly_professional',
    'concise_direct', 'enthusiastic_genuine', 'analytical_detailed'
  ],
  getInitialStrategy,
};