const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

const UPLOADS_DIR = process.env.UPLOADS_PATH ||
  path.join(__dirname, '../../uploads');
const TAILORED_DIR = path.join(UPLOADS_DIR, 'tailored');

if (!fs.existsSync(TAILORED_DIR)) {
  fs.mkdirSync(TAILORED_DIR, { recursive: true });
}

// ─── Section priority for truncation (cut lowest priority first) ──────────────
const SECTION_CUT_PRIORITY = [
  /^LANGUAGES?\b/i,
  /^ACTIVITIES\b/i,
  /^ACHIEVEMENTS?\b/i,
  /^CERTIFICATIONS?\b/i,
];

/**
 * Split resume text into sections by ALL-CAPS header lines.
 * Returns an array of { header, lines } objects.
 */
function splitIntoSections(lines) {
  const sections = [];
  let current = { header: '__PREAMBLE__', lines: [] };
  for (const line of lines) {
    const trimmed = line.trim();
    const isHeader =
      /^[A-Z][A-Z\s&\/\-]{2,35}$/.test(trimmed) &&
      trimmed.length <= 40 &&
      !trimmed.includes('@');
    if (isHeader && current.lines.length > 0) {
      sections.push(current);
      current = { header: trimmed, lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.length > 0) sections.push(current);
  return sections;
}

/**
 * Remove the lowest-priority section from the sections array (mutates).
 * Returns true if a section was removed, false if nothing left to cut.
 */
function cutLowestPrioritySection(sections) {
  for (const pattern of SECTION_CUT_PRIORITY) {
    const idx = sections.findIndex(s => pattern.test(s.header));
    if (idx !== -1) {
      sections.splice(idx, 1);
      return true;
    }
  }
  return false;
}

/**
 * Reconstruct resume text from sections array.
 */
function sectionsToText(sections) {
  return sections
    .map(s =>
      s.header === '__PREAMBLE__'
        ? s.lines.join('\n')
        : [s.header, ...s.lines].join('\n')
    )
    .join('\n');
}

/**
 * Internal: render resume text into an open PDFDocument.
 * Uses tight 1-page typography settings.
 * @param {object} profile - optional user profile with linkedin_url, github_url, portfolio_url, email, phone
 */
function _renderResume(doc, resumeText, fontSize, margins, profile = {}) {
  const lines  = resumeText.split('\n');
  let firstLine = true;
  const leftX  = margins.left;
  const rightX = doc.page.width - margins.right;

  // Pre-compute URL map from profile for contact line link matching
  const urlMap = {
    linkedin:  profile.linkedin_url  || '',
    github:    profile.github_url    || '',
    portfolio: profile.portfolio_url || '',
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      doc.moveDown(0.2);
      continue;
    }

    // Name — very first non-empty line: 13pt bold
    if (firstLine) {
      doc.font('Helvetica-Bold').fontSize(13).fillColor('#1a3557')
        .text(line, { align: 'center' });
      doc.moveDown(0.2);
      firstLine = false;
      continue;
    }

    const isHeader =
      /^[A-Z][A-Z\s&\/\-]{2,35}$/.test(line) &&
      line.length <= 40 &&
      !line.includes('@');
    const isBullet  = /^[•\-\*]/.test(line);
    const isContact = line.includes('@') || /^\+?\d[\d\s\-]{7,}$/.test(line);
    const isBold    = /^(Full Stack|Software|Developer|Engineer|Intern|Manager|Lead|Senior|Junior)/.test(line);

    if (isHeader) {
      // Between sections: 4pt gap
      doc.moveDown(0.25);
      // Section heading: 9.5pt bold
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#1a3557')
        .text(line.toUpperCase());
      const y = doc.y;
      doc.moveTo(leftX, y).lineTo(rightX, y)
        .strokeColor('#1a3557').lineWidth(0.7).stroke();
      doc.moveDown(0.15);
    } else if (isContact) {
      // ── Contact line: render each segment; links are blue + underlined ──
      doc.font('Helvetica').fontSize(8);

      // Split on common separators ( | , ; and whitespace-pipe combos)
      const rawParts = line.split(/\s*[|,;]\s*/).filter(Boolean);

      // Build parts array: { text, url }
      const parts = rawParts.map(seg => {
        const s = seg.trim();
        // Detect label keywords and map to URLs from profile
        if (/^linkedin$/i.test(s) && urlMap.linkedin)
          return { text: 'LinkedIn', url: urlMap.linkedin };
        if (/^github$/i.test(s) && urlMap.github)
          return { text: 'GitHub', url: urlMap.github };
        if (/^portfolio$/i.test(s) && urlMap.portfolio)
          return { text: 'Portfolio', url: urlMap.portfolio };
        // Detect raw URLs embedded in the line
        if (/^https?:\/\//i.test(s)) {
          const label = s.includes('linkedin') ? 'LinkedIn'
            : s.includes('github') ? 'GitHub'
            : s.includes('portfolio') ? 'Portfolio'
            : s;
          return { text: label, url: s };
        }
        // Plain text (email, phone)
        return { text: s, url: null };
      });

      // Measure total width to center the contact line
      // (PDFKit doesn't support centering with 'continued', so we write left-aligned
      //  inside the text box — visually centred by pdfkit's text layout)
      parts.forEach((part, i) => {
        const isLast = i === parts.length - 1;
        // Separator before each part except the first
        if (i > 0) {
          doc.fillColor('#475569').text(' | ', { continued: true });
        }
        if (part.url) {
          doc.fillColor('#2563eb').text(part.text, {
            continued: !isLast,
            underline: true,
            link: part.url,
          });
        } else {
          doc.fillColor('#475569').text(part.text, {
            continued: !isLast,
          });
        }
      });
      // Reset color after contact line
      doc.fillColor('#1a1a1a');
    } else if (isBullet) {
      // Bullet text: line gap 1pt, wrap to 1 line max where possible
      const text = line.replace(/^[•\-\*]\s*/, '');
      doc.font('Helvetica').fontSize(fontSize).fillColor('#1e293b')
        .text(`• ${text}`, { indent: 10, lineGap: 1 });
    } else if (isBold) {
      doc.font('Helvetica-Bold').fontSize(fontSize).fillColor('#1e293b')
        .text(line, { lineGap: 1 });
    } else {
      // Body text: line spacing 2 (tight)
      doc.font('Helvetica').fontSize(fontSize).fillColor('#334155')
        .text(line, { lineGap: 2 });
    }
  }
}

/**
 * Generate a professional PDF resume from plain text.
 * Enforces strict 1-page output:
 *   1. Font size 9 first pass
 *   2. Reduce to font size 8 if still > 1 page
 *   3. Truncate lowest-priority sections until fits
 * @param {string} resumeText
 * @param {string} fileName
 * @param {object} [profile] - { linkedin_url, github_url, portfolio_url, email, phone }
 * Returns the output file path.
 */
async function generateResumePDF(resumeText, fileName = 'resume', profile = {}) {
  const outPath = path.join(TAILORED_DIR, `${fileName}_${Date.now()}.pdf`);
  const MARGIN  = 28;
  const margins = { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN };

  // Measure page count by rendering into a buffer (no file I/O)
  const measurePages = (text, fontSize) =>
    new Promise((resolve, reject) => {
      const tmpDoc = new PDFDocument({
        size: 'A4', margins, bufferPages: true,
        info: { Title: 'Resume', Author: 'JobAI Platform' },
      });
      tmpDoc.on('data', () => {});   // drain
      let pageCount = 1;
      tmpDoc.on('end', () => resolve(pageCount));
      _renderResume(tmpDoc, text, fontSize, margins, profile);
      pageCount = tmpDoc.bufferedPageRange().count;
      tmpDoc.end();
    });

  let fontSize    = 9;
  let sections    = splitIntoSections(resumeText.split('\n'));
  let currentText = resumeText;

  // Pass 1: font 9
  let pages = await measurePages(currentText, fontSize);

  // Pass 2: font 8
  if (pages > 1) {
    fontSize = 8;
    pages = await measurePages(currentText, fontSize);
  }

  // Pass 3: section truncation
  while (pages > 1) {
    if (!cutLowestPrioritySection(sections)) break;
    currentText = sectionsToText(sections);
    pages = await measurePages(currentText, fontSize);
  }

  // Final render to file
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margins, bufferPages: true,
      info: { Title: 'Resume', Author: 'JobAI Platform' },
    });
    const stream = fs.createWriteStream(outPath);
    doc.pipe(stream);
    _renderResume(doc, currentText, fontSize, margins, profile);
    const finalPages = doc.bufferedPageRange().count;
    doc.end();

    stream.on('finish', () => {
      if (finalPages > 1) {
        logger.warn(`Resume PDF generated ${finalPages} pages — should be 1. Check content length.`);
      }
      logger.info('PDF resume generated', { path: outPath, pages: finalPages, fontSize });
      resolve(outPath);
    });
    stream.on('error', reject);
  });
}

/**
 * Generate a professional PDF cover letter
 */
/**
 * Generate a professional PDF cover letter matching the reference standard:
 * - Pure white background (#FFFFFF)
 * - All text, headings, icons/lines strictly Black (#000000)
 * - Large, prominent candidate full name header
 * - Clean contact line with phone, email, portfolio, LinkedIn, GitHub
 * - Solid black divider line
 * - Salutation: strictly "Dear Sir" (no comma, no Madam)
 * - Clean body paragraphs with comfortable lineGap and paragraphGap
 * - Closing: "Sincerely,\n\n[Actual Full Name]" (no handwritten font, no "John Doe")
 *
 * @param {string} coverLetterText - Raw or edited cover letter text
 * @param {string} candidateName   - User's actual full name
 * @param {string} companyName     - Target company name
 * @param {string} role            - Target job role
 * @param {object} [profile]       - User profile containing contact/social links
 * @returns {Promise<string>} output file path
 */
async function generateCoverLetterPDF(coverLetterText, candidateName = '', companyName = '', role = '', profile = {}) {
  const fileName = `cover_letter_${companyName.replace(/[^a-z0-9]/gi, '_')}_${Date.now()}.pdf`;
  const outPath = path.join(TAILORED_DIR, fileName);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 54, bottom: 54, left: 54, right: 54 },
      info: { Title: `Cover Letter — ${role} at ${companyName}`, Author: candidateName || 'JobAI Candidate' }
    });

    const stream = fs.createWriteStream(outPath);
    doc.pipe(stream);

    // Resolve real candidate full name (never John Doe)
    const resolvedName = (
      candidateName ||
      [profile?.first_name, profile?.middle_name, profile?.last_name].filter(Boolean).join(' ') ||
      profile?.name ||
      'Candidate'
    ).trim();

    // ── 1. HEADER: Candidate full name in large, prominent font ──────────────
    doc.font('Helvetica-Bold').fontSize(22).fillColor('#000000').text(resolvedName);
    doc.moveDown(0.25);

    // ── 2. CONTACT INFORMATION: Below name, clean black text ─────────────────
    const contactParts = [];
    const phone = profile?.phone || profile?.alternate_phone || '';
    const email = profile?.email || '';
    const location = [profile?.city, profile?.state, profile?.country].filter(Boolean).join(', ');
    const linkedin = profile?.linkedin_url || '';
    const github = profile?.github_url || '';
    const portfolio = profile?.portfolio_url || profile?.personal_website || '';

    if (email) contactParts.push({ text: email, url: null });
    if (phone) contactParts.push({ text: phone, url: null });
    if (location) contactParts.push({ text: location, url: null });
    if (linkedin) contactParts.push({ text: 'LinkedIn', url: linkedin });
    if (github) contactParts.push({ text: 'GitHub', url: github });
    if (portfolio) contactParts.push({ text: 'Portfolio', url: portfolio });

    if (contactParts.length > 0) {
      doc.font('Helvetica').fontSize(9).fillColor('#000000');
      contactParts.forEach((part, i) => {
        const isLast = i === contactParts.length - 1;
        if (i > 0) {
          doc.fillColor('#000000').text('  |  ', { continued: true });
        }
        if (part.url) {
          doc.fillColor('#000000').text(part.text, {
            continued: !isLast,
            link: part.url,
            underline: true,
          });
        } else {
          doc.fillColor('#000000').text(part.text, {
            continued: !isLast,
          });
        }
      });
      doc.moveDown(0.7);
    }

    // ── 3. HORIZONTAL DIVIDER: Solid black line ──────────────────────────────
    const lineY = doc.y;
    const rightMargin = doc.page.width - 54;
    doc.moveTo(54, lineY).lineTo(rightMargin, lineY)
      .strokeColor('#000000').lineWidth(0.8).stroke();
    doc.moveDown(1.0);

    // ── 4. DATE & TARGET RE: Clean business line ─────────────────────────────
    const today = new Date().toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
    doc.font('Helvetica').fontSize(9.5).fillColor('#000000').text(today);
    if (role || companyName) {
      const reLine = [role ? `Application for: ${role}` : '', companyName ? `at ${companyName}` : ''].filter(Boolean).join(' ');
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#000000').text(reLine);
    }
    doc.moveDown(1.1);

    // ── 5. SALUTATION: Strictly "Dear Sir" (no comma, no Madam) ──────────────
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#000000').text('Dear Sir');
    doc.moveDown(1.0);

    // ── 6. BODY PARAGRAPHS: Clean, readable, black text (#000000) ────────────
    // Clean raw cover letter text to prevent duplicate salutations or signatures
    let cleanedText = (coverLetterText || '')
      // Remove any existing salutations
      .replace(/^(dear\s+(sir\s*,\s*madam|sir\s*\/\s*madam|sir|madam|hiring\s+manager|recruiter)[,:\s]*)/i, '')
      .trim();

    // Remove any existing closings at the end
    cleanedText = cleanedText
      .replace(/\n\s*(sincerely|best\s+regards|warm\s+regards|regards|yours\s+truly|yours\s+sincerely)[\s\S]*$/i, '')
      .trim();

    const paragraphs = cleanedText.split(/\n\n+/).map(p => p.trim()).filter(Boolean);

    for (const para of paragraphs) {
      // Skip if somehow a residual "Dear Sir" or signature made it through
      if (/^(dear\s+sir|sincerely|best\s+regards|john\s+doe)/i.test(para)) continue;

      doc.font('Helvetica').fontSize(10.5).fillColor('#000000').text(para, {
        lineGap: 3.5,
        paragraphGap: 10,
        align: 'left'
      });
      doc.moveDown(0.6);
    }

    // ── 7. CLOSING: Strictly "Sincerely,\n\n[User's Actual Full Name]" ────────
    doc.moveDown(0.8);
    doc.font('Helvetica').fontSize(10.5).fillColor('#000000').text('Sincerely,');
    doc.moveDown(0.8);
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#000000').text(resolvedName);

    doc.end();
    stream.on('finish', () => {
      logger.info('Monochrome cover letter PDF generated', { path: outPath, candidate: resolvedName });
      resolve(outPath);
    });
    stream.on('error', reject);
  });
}

/**
 * Generate a tailored resume PDF (1-page optimised, tight margins).
 * Used by the Resume Tailor feature.
 * @param {string} resumeText - plain text resume
 * @param {string} userId     - owner user id (used in filename)
 * @param {object} [profile]  - { linkedin_url, github_url, portfolio_url, email, phone }
 * @returns {Promise<string>} absolute path to generated PDF
 */
async function generateTailoredResumePDF(resumeText, userId = 'user', profile = {}) {
  const safeId   = String(userId).replace(/[^a-z0-9]/gi, '_');
  const fileName = `tailored_${safeId}_${Date.now()}.pdf`;
  const outPath  = path.join(TAILORED_DIR, fileName);
  const MARGIN   = 28;
  const margins  = { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN };

  // Measure page count by rendering into a buffer
  const measurePages = (text, fontSize) =>
    new Promise((resolve, reject) => {
      const tmpDoc = new PDFDocument({
        size: 'A4', margins, bufferPages: true,
        info: { Title: 'Tailored Resume', Author: 'JobAI Platform' },
      });
      tmpDoc.on('data', () => {});
      let pageCount = 1;
      tmpDoc.on('end', () => resolve(pageCount));
      _renderResume(tmpDoc, text, fontSize, margins, profile);
      pageCount = tmpDoc.bufferedPageRange().count;
      tmpDoc.end();
    });

  let fontSize    = 9;
  let sections    = splitIntoSections(resumeText.split('\n'));
  let currentText = resumeText;

  // Pass 1: font 9
  let pages = await measurePages(currentText, fontSize);

  // Pass 2: font 8
  if (pages > 1) {
    fontSize = 8;
    pages = await measurePages(currentText, fontSize);
  }

  // Pass 3: section truncation
  while (pages > 1) {
    if (!cutLowestPrioritySection(sections)) break;
    currentText = sectionsToText(sections);
    pages = await measurePages(currentText, fontSize);
  }

  // Final render to file
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margins, bufferPages: true,
      info: { Title: 'Tailored Resume', Author: 'JobAI Platform' },
    });
    const stream = fs.createWriteStream(outPath);
    doc.pipe(stream);
    _renderResume(doc, currentText, fontSize, margins, profile);
    const finalPages = doc.bufferedPageRange().count;
    doc.end();

    stream.on('finish', () => {
      if (finalPages > 1) {
        logger.warn(`Resume PDF generated ${finalPages} pages — should be 1. Check content length.`);
      }
      logger.info('Tailored resume PDF generated', { path: outPath, pages: finalPages, fontSize });
      resolve(outPath);
    });
    stream.on('error', reject);
  });
}

module.exports = { generateResumePDF, generateCoverLetterPDF, generateTailoredResumePDF };
