/**
 * JobAI — Job Normalizer Service
 *
 * Normalizes disparate job listings from external providers (Remotive, Adzuna)
 * into a single unified internal schema.
 *
 * Includes:
 * - HTML sanitization (XSS prevention for full HTML descriptions)
 * - Plain-text cleaning (strips HTML tags from titles/snippets)
 * - Strict URL validation (http/https only)
 * - Cross-provider deduplication key generation
 */

'use strict';

/**
 * Validates external URLs — strictly allows only http and https protocols.
 * Prevents javascript:, data:, and relative link exploits.
 *
 * @param {string} urlStr
 * @returns {string|null} Sanitized URL or null if invalid
 */
function validateUrl(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return null;
  const trimmed = urlStr.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Strips all HTML tags and unescapes common entities.
 * Used for plain text fields: title, company name, location.
 *
 * @param {string} text
 * @returns {string}
 */
function stripHtml(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const sanitizeHtmlLib = require('sanitize-html');

const SANITIZE_OPTIONS = {
  allowedTags: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'p', 'a', 'ul', 'ol',
    'nl', 'li', 'b', 'i', 'strong', 'em', 'strike', 'code', 'hr', 'br', 'div',
    'table', 'thead', 'caption', 'tbody', 'tr', 'th', 'td', 'pre', 'span'
  ],
  allowedAttributes: {
    a: ['href', 'name', 'target', 'rel'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  transformTags: {
    'a': (tagName, attribs) => {
      const href = attribs.href || '';
      if (!href.startsWith('http://') && !href.startsWith('https://') && !href.startsWith('mailto:')) {
        return { tagName: 'span', text: attribs.name || '' };
      }
      return {
        tagName: 'a',
        attribs: {
          href,
          target: '_blank',
          rel: 'noopener noreferrer'
        }
      };
    }
  }
};

/**
 * Sanitizes HTML content for rich job descriptions (e.g., from Remotive) using sanitize-html.
 * Strips script tags, iframes, stylesheets, on* handlers, javascript: URIs, and dangerous attributes.
 *
 * @param {string} rawHtml
 * @returns {string}
 */
function sanitizeHtml(rawHtml) {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  return sanitizeHtmlLib(rawHtml, SANITIZE_OPTIONS).trim();
}

/**
 * Normalizes text for deduping purposes: lowercase, alphanumeric characters only.
 *
 * @param {string} str
 * @returns {string}
 */
function slugify(str) {
  if (!str) return '';
  return String(str)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

/**
 * Generates a stable cross-provider deduplication key.
 * Allows identifying the same job even if posted on both Adzuna and Remotive.
 *
 * @param {object} params
 * @param {string} params.title
 * @param {string} params.company
 * @param {string} [params.location]
 * @returns {string} e.g. "seniorfullstackengineer_acmecorp_remote"
 */
function generateCrossProviderDedupKey({ title, company, location }) {
  const t = slugify(title);
  const c = slugify(company);
  const l = slugify(location || 'any');
  return `${t}__${c}__${l}`;
}

/**
 * Normalizes a raw job object from Remotive API into JobAI unified schema.
 * Docs: https://remotive.com/remote-jobs/api
 *
 * @param {object} raw - Raw item from Remotive `jobs` array
 * @returns {object} Normalized job listing
 */
function normalizeRemotiveJob(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid Remotive job: object expected');
  }

  const providerJobId = String(raw.id || '').trim();
  if (!providerJobId) {
    throw new Error('Remotive job missing required ID');
  }

  const title = stripHtml(raw.title || 'Untitled Position');
  const company = stripHtml(raw.company_name || 'Confidential Company');
  const providerUrl = validateUrl(raw.url) || `https://remotive.com/remote-jobs/${providerJobId}`;

  const candidateLocation = stripHtml(raw.candidate_required_location || 'Worldwide');
  const isWorldwide = /worldwide|anywhere|global/i.test(candidateLocation);

  // Extract raw salary string
  const salaryRaw = raw.salary ? String(raw.salary).trim() : null;

  // Attempt to parse min/max numeric salary if formatted like "$100k - $120k" or "$80,000"
  let salaryMin = null;
  let salaryMax = null;
  let salaryCurrency = null;

  if (salaryRaw) {
    if (salaryRaw.includes('$')) salaryCurrency = 'USD';
    else if (salaryRaw.includes('€')) salaryCurrency = 'EUR';
    else if (salaryRaw.includes('£')) salaryCurrency = 'GBP';

    const numbers = salaryRaw.match(/\d+(?:[.,]\d+)?(?:\s*k)?/gi) || [];
    if (numbers.length >= 1) {
      const parseVal = (s) => {
        const isK = /k$/i.test(s);
        const n = parseFloat(s.replace(/,/g, '').replace(/k$/i, ''));
        return isK ? n * 1000 : n;
      };
      salaryMin = parseVal(numbers[0]);
      if (numbers.length >= 2) {
        salaryMax = parseVal(numbers[1]);
      }
    }
  }

  // Work arrangement and employment type
  let employmentType = 'unspecified';
  if (raw.job_type) {
    const jt = String(raw.job_type).toLowerCase();
    if (jt.includes('full')) employmentType = 'full_time';
    else if (jt.includes('part')) employmentType = 'part_time';
    else if (jt.includes('contract')) employmentType = 'contract';
    else if (jt.includes('intern')) employmentType = 'internship';
  }

  const rawDesc = raw.description || '';
  const sanitizedDescription = sanitizeHtml(rawDesc);

  return {
    provider: 'remotive',
    provider_job_id: providerJobId,
    dedup_key: `remotive:${providerJobId}`,
    cross_provider_dedup_key: generateCrossProviderDedupKey({
      title,
      company,
      location: candidateLocation,
    }),
    title,
    company,
    company_logo: validateUrl(raw.company_logo) || null,
    location: candidateLocation,
    country: isWorldwide ? 'Worldwide' : candidateLocation,
    candidate_required_location: candidateLocation,
    is_remote: 1, // Remotive is 100% remote by definition
    work_arrangement: 'remote',
    employment_type: employmentType,
    category: raw.category ? stripHtml(raw.category) : 'General',
    salary_min: salaryMin,
    salary_max: salaryMax,
    salary_currency: salaryCurrency,
    salary_raw: salaryRaw,
    description: sanitizedDescription,
    description_is_snippet: 0, // Remotive provides full HTML description
    provider_url: providerUrl,
    apply_url: null, // Remotive directs applicants to their listing URL where the apply button lives
    publication_date: raw.publication_date ? new Date(raw.publication_date).toISOString() : new Date().toISOString(),
    source_attribution: 'Remotive',
    raw_metadata: raw,
  };
}

/**
 * Normalizes a raw job object from Adzuna Search API into JobAI unified schema.
 * Docs: https://developer.adzuna.com/docs/search
 *
 * @param {object} raw - Raw item from Adzuna `results` array
 * @param {string} [countryCode='gb'] - Country code queried (e.g. 'us', 'in', 'gb')
 * @returns {object} Normalized job listing
 */
function normalizeAdzunaJob(raw, countryCode = 'gb') {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid Adzuna job: object expected');
  }

  const providerJobId = String(raw.id || '').trim();
  if (!providerJobId) {
    throw new Error('Adzuna job missing required ID');
  }

  // Adzuna titles and descriptions often contain <strong> highlighting tags
  const title = stripHtml(raw.title || 'Untitled Position');
  const company = stripHtml(raw.company?.display_name || 'Confidential Company');

  const locationName = stripHtml(raw.location?.display_name || countryCode.toUpperCase());
  const providerUrl = validateUrl(raw.redirect_url);
  if (!providerUrl) {
    throw new Error(`Adzuna job ${providerJobId} missing valid redirect_url`);
  }

  // Adzuna description is a search snippet (~200 chars)
  const descriptionSnippet = stripHtml(raw.description || '');

  // Determine remote arrangement if indicated
  const isRemote = /remote|work from home|wfh|telecommute/i.test(`${title} ${locationName} ${descriptionSnippet}`) ? 1 : 0;

  let workArrangement = 'onsite';
  if (isRemote) workArrangement = 'remote';
  else if (/hybrid/i.test(`${title} ${locationName} ${descriptionSnippet}`)) workArrangement = 'hybrid';

  let employmentType = 'unspecified';
  if (raw.contract_time) {
    const ct = String(raw.contract_time).toLowerCase();
    if (ct.includes('full')) employmentType = 'full_time';
    else if (ct.includes('part')) employmentType = 'part_time';
  } else if (raw.contract_type) {
    const ct = String(raw.contract_type).toLowerCase();
    if (ct.includes('contract')) employmentType = 'contract';
    else if (ct.includes('permanent')) employmentType = 'full_time';
  }

  // Currency lookup based on country code
  const currencyMap = {
    gb: 'GBP', us: 'USD', in: 'INR', ca: 'CAD', au: 'AUD',
    de: 'EUR', fr: 'EUR', nl: 'EUR', it: 'EUR', es: 'EUR',
    at: 'EUR', be: 'EUR', sg: 'SGD', nz: 'NZD', br: 'BRL',
    za: 'ZAR', ch: 'CHF', pl: 'PLN', ru: 'RUB'
  };
  const salaryCurrency = currencyMap[countryCode.toLowerCase()] || null;

  const salaryMin = typeof raw.salary_min === 'number' ? raw.salary_min : null;
  const salaryMax = typeof raw.salary_max === 'number' ? raw.salary_max : null;

  let salaryRaw = null;
  if (salaryMin !== null && salaryMax !== null) {
    salaryRaw = `${salaryCurrency || ''} ${salaryMin.toLocaleString()} - ${salaryMax.toLocaleString()}`.trim();
  } else if (salaryMin !== null) {
    salaryRaw = `From ${salaryCurrency || ''} ${salaryMin.toLocaleString()}`.trim();
  } else if (salaryMax !== null) {
    salaryRaw = `Up to ${salaryCurrency || ''} ${salaryMax.toLocaleString()}`.trim();
  }

  return {
    provider: 'adzuna',
    provider_job_id: providerJobId,
    dedup_key: `adzuna:${providerJobId}`,
    cross_provider_dedup_key: generateCrossProviderDedupKey({
      title,
      company,
      location: locationName,
    }),
    title,
    company,
    company_logo: null,
    location: locationName,
    country: countryCode.toUpperCase(),
    candidate_required_location: locationName,
    is_remote: isRemote,
    work_arrangement: workArrangement,
    employment_type: employmentType,
    category: raw.category?.label ? stripHtml(raw.category.label) : (raw.category?.tag || 'General'),
    salary_min: salaryMin,
    salary_max: salaryMax,
    salary_currency: salaryCurrency,
    salary_raw: salaryRaw,
    description: descriptionSnippet,
    description_is_snippet: 1, // Adzuna search provides snippet only
    provider_url: providerUrl,
    apply_url: null,
    publication_date: raw.created ? new Date(raw.created).toISOString() : new Date().toISOString(),
    source_attribution: 'Adzuna',
    raw_metadata: raw,
  };
}

module.exports = {
  validateUrl,
  stripHtml,
  sanitizeHtml,
  generateCrossProviderDedupKey,
  normalizeRemotiveJob,
  normalizeAdzunaJob,
};
