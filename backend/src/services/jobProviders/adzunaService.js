/**
 * JobAI — Adzuna Job Provider Service
 *
 * Integrates the official Adzuna Search API.
 * Docs: https://developer.adzuna.com/docs/search
 * Activedocs: https://developer.adzuna.com/activedocs
 *
 * Key specifications:
 * - Reads credentials from ADZUNA_APP_ID and ADZUNA_APP_KEY.
 * - ZERO-CREDENTIAL RESILIENCE: If credentials are not configured, cleanly returns
 *   { configured: false, status: 'Adzuna not configured', jobs: [], total: 0 } without error.
 * - Never fabricates fake credentials or fictitious job listings.
 * - Built-in mock fixture capability for testing without active credentials.
 * - Supports country codes, keywords, location, pagination, and contract filters.
 * - Labels description as a search snippet (description_is_snippet: 1).
 * - Directs users to Adzuna's actual redirect_url.
 */

'use strict';

const logger = require('../../utils/logger');
const { normalizeAdzunaJob } = require('./jobNormalizer');

const ADZUNA_BASE_URL = 'https://api.adzuna.com/v1/api/jobs';
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes for query searches

// In-memory cache for search queries to preserve API quota
const queryCache = new Map();

/**
 * Official Adzuna supported country codes (ISO 3166-1 alpha-2 lowercase)
 */
const SUPPORTED_COUNTRIES = [
  'gb', 'us', 'at', 'au', 'be', 'br', 'ca', 'ch', 'de',
  'es', 'fr', 'in', 'it', 'nl', 'nz', 'pl', 'ru', 'sg', 'za'
];

/**
 * Checks whether Adzuna credentials are validly configured in environment
 *
 * @returns {boolean}
 */
function isConfigured() {
  const appId = (process.env.ADZUNA_APP_ID || '').trim();
  const appKey = (process.env.ADZUNA_APP_KEY || '').trim();
  return Boolean(appId && appKey && !appId.includes('your_') && !appKey.includes('your_'));
}

/**
 * Returns configuration metadata for frontend and status dashboards.
 * NEVER exposes the secret keys.
 *
 * @returns {{ configured: boolean, supportedCountries: string[] }}
 */
function getStatus() {
  return {
    configured: isConfigured(),
    supportedCountries: [...SUPPORTED_COUNTRIES],
  };
}

/**
 * Validates and normalizes country code
 *
 * @param {string} country
 * @returns {string} Normalized 2-letter country code (default 'us' or 'in')
 */
function normalizeCountryCode(country) {
  if (!country || typeof country !== 'string') return 'us';
  const clean = country.trim().toLowerCase();
  if (SUPPORTED_COUNTRIES.includes(clean)) return clean;

  // Common aliases
  const aliasMap = {
    usa: 'us',
    'united states': 'us',
    uk: 'gb',
    'united kingdom': 'gb',
    india: 'in',
    germany: 'de',
    france: 'fr',
    australia: 'au',
    canada: 'ca',
  };
  return aliasMap[clean] || 'us';
}

/**
 * Builds Adzuna Search API URL
 * Format: https://api.adzuna.com/v1/api/jobs/{country}/search/{page}?app_id=...&app_key=...
 *
 * @param {object} params
 * @returns {string}
 */
function buildSearchUrl(params = {}) {
  const country = normalizeCountryCode(params.country);
  const page = Math.max(1, parseInt(params.page, 10) || 1);

  const url = new URL(`${ADZUNA_BASE_URL}/${country}/search/${page}`);
  url.searchParams.set('app_id', process.env.ADZUNA_APP_ID || '');
  url.searchParams.set('app_key', process.env.ADZUNA_APP_KEY || '');
  url.searchParams.set('content-type', 'application/json');

  if (params.what && typeof params.what === 'string') {
    url.searchParams.set('what', params.what.trim());
  }
  if (params.where && typeof params.where === 'string') {
    url.searchParams.set('where', params.where.trim());
  }
  if (params.results_per_page) {
    url.searchParams.set('results_per_page', String(params.results_per_page));
  }
  if (params.full_time === 1 || params.full_time === true) {
    url.searchParams.set('full_time', '1');
  }
  if (params.part_time === 1 || params.part_time === true) {
    url.searchParams.set('part_time', '1');
  }
  if (params.contract === 1 || params.contract === true) {
    url.searchParams.set('contract', '1');
  }
  if (params.permanent === 1 || params.permanent === true) {
    url.searchParams.set('permanent', '1');
  }
  if (params.salary_min) {
    url.searchParams.set('salary_min', String(params.salary_min));
  }
  if (params.salary_max) {
    url.searchParams.set('salary_max', String(params.salary_max));
  }
  if (params.max_days_old) {
    url.searchParams.set('max_days_old', String(params.max_days_old));
  }

  return url.toString();
}

/**
 * Generates an in-memory query cache key
 *
 * @param {object} params
 * @returns {string}
 */
function getCacheKey(params = {}) {
  const c = normalizeCountryCode(params.country);
  const p = params.page || 1;
  const w = (params.what || '').trim().toLowerCase();
  const wh = (params.where || '').trim().toLowerCase();
  const rpp = params.results_per_page || 20;
  return `adzuna:${c}:${p}:${w}:${wh}:${rpp}`;
}

/**
 * Search Adzuna jobs.
 *
 * If credentials are missing, returns clean unconfigured status without error.
 * If mockData is passed (or mockMode is enabled), uses the mock fixture for testing.
 *
 * @param {object} [options={}]
 * @param {string} [options.what] - Keywords / job title
 * @param {string} [options.where] - Location name
 * @param {string} [options.country='us'] - 2-letter country code
 * @param {number} [options.page=1] - Page number (1-indexed)
 * @param {number} [options.results_per_page=20] - Results per page
 * @param {boolean} [options.mockMode=false] - For tests: return mock data
 * @param {object} [options.mockData] - Optional direct mock response payload
 * @param {boolean} [options.forceRefresh=false]
 * @param {number} [options.timeoutMs=10000]
 * @returns {Promise<{ configured: boolean, ok: boolean, count: number, total: number, jobs: Array, cached: boolean, status: string, error?: string }>}
 */
async function searchJobs(options = {}) {
  const {
    what,
    where,
    country = 'us',
    page = 1,
    results_per_page = 20,
    mockMode = false,
    mockData = null,
    forceRefresh = false,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = options;

  const countryCode = normalizeCountryCode(country);

  // 1. Mock mode handling (strictly test-only)
  if (mockMode || mockData) {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error('[Adzuna Security] Mock mode is strictly prohibited outside NODE_ENV === "test".');
    }
    logger.info('[Adzuna] Using mock response fixture (TEST ONLY - CANNOT BE PERSISTED)');
    const rawPayload = mockData || getSampleMockResponse(what, countryCode);
    const rawResults = Array.isArray(rawPayload.results) ? rawPayload.results : [];

    const normalizedJobs = [];
    for (const raw of rawResults) {
      try {
        const job = normalizeAdzunaJob(raw, countryCode);
        job.is_mock = true; // Security stamp: guarantees mock jobs can never be persisted to DB
        normalizedJobs.push(job);
      } catch (err) {
        logger.warn(`[Adzuna Mock] Skipped invalid item: ${err.message}`);
      }
    }

    return {
      configured: false, // Truthful: real API is not configured
      ok: true,
      count: normalizedJobs.length,
      total: rawPayload.count || normalizedJobs.length,
      jobs: normalizedJobs,
      cached: false,
      status: 'mock_test_only',
      is_mock: true,
    };
  }

  // 2. Check credentials
  if (!isConfigured()) {
    logger.info('[Adzuna] Credentials not configured (ADZUNA_APP_ID / ADZUNA_APP_KEY missing). Skipping live call.');
    return {
      configured: false,
      ok: false,
      count: 0,
      total: 0,
      jobs: [],
      cached: false,
      status: 'Adzuna not configured',
    };
  }

  // 3. Check cache
  const cacheKey = getCacheKey({ country: countryCode, page, what, where, results_per_page });
  if (!forceRefresh && queryCache.has(cacheKey)) {
    const cached = queryCache.get(cacheKey);
    if (Date.now() - cached.timestamp < DEFAULT_CACHE_TTL_MS) {
      logger.info(`[Adzuna] Serving cached response for "${cacheKey}"`);
      return {
        configured: true,
        ok: true,
        count: cached.jobs.length,
        total: cached.total,
        jobs: cached.jobs,
        cached: true,
        status: 'success (cached)',
      };
    }
    queryCache.delete(cacheKey);
  }

  // 4. Execute live API call
  const targetUrl = buildSearchUrl({ ...options, country: countryCode });
  logger.info(`[Adzuna] Executing live search (country: ${countryCode}, page: ${page}, what: "${what || ''}", where: "${where || ''}")`);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'JobAI-Platform/1.0',
      },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      if (response.status === 401 || response.status === 403) {
        logger.error('[Adzuna] Authentication failed: check ADZUNA_APP_ID / ADZUNA_APP_KEY', { status: response.status });
        return {
          configured: true,
          ok: false,
          count: 0,
          total: 0,
          jobs: [],
          cached: false,
          status: 'Authentication failed',
          error: 'Invalid Adzuna credentials (HTTP 401/403)',
        };
      }

      if (response.status === 429) {
        logger.warn('[Adzuna] Quota / rate limit exceeded (HTTP 429)');
        return {
          configured: true,
          ok: false,
          count: 0,
          total: 0,
          jobs: [],
          cached: false,
          status: 'Rate limit exceeded',
          error: 'Adzuna rate limit exceeded. Please try again later.',
        };
      }

      logger.error(`[Adzuna] API error (HTTP ${response.status})`, { body: errBody.slice(0, 300) });
      return {
        configured: true,
        ok: false,
        count: 0,
        total: 0,
        jobs: [],
        cached: false,
        status: `API error (HTTP ${response.status})`,
        error: `Adzuna API returned status ${response.status}`,
      };
    }

    const payload = await response.json();
    const rawResults = Array.isArray(payload.results) ? payload.results : [];

    const normalizedJobs = [];
    for (const raw of rawResults) {
      try {
        normalizedJobs.push(normalizeAdzunaJob(raw, countryCode));
      } catch (err) {
        logger.warn(`[Adzuna] Skipped malformed item: ${err.message}`, { id: raw?.id });
      }
    }

    // Cache successful non-empty search results
    if (normalizedJobs.length > 0) {
      queryCache.set(cacheKey, {
        timestamp: Date.now(),
        jobs: normalizedJobs,
        total: payload.count || normalizedJobs.length,
      });
    }

    logger.info(`[Adzuna] Found ${normalizedJobs.length} listings for ${countryCode}`);

    return {
      configured: true,
      ok: true,
      count: normalizedJobs.length,
      total: payload.count || normalizedJobs.length,
      jobs: normalizedJobs,
      cached: false,
      status: 'success',
    };

  } catch (err) {
    clearTimeout(timeoutId);
    const isTimeout = err.name === 'AbortError' || err.code === 20;
    const msg = isTimeout ? `Request timed out after ${timeoutMs}ms` : err.message;
    logger.error(`[Adzuna] Search failed: ${msg}`, { error: err.message });

    return {
      configured: true,
      ok: false,
      count: 0,
      total: 0,
      jobs: [],
      cached: false,
      status: 'error',
      error: `Adzuna search request failed: ${msg}`,
    };
  }
}

/**
 * Returns a standard sample mock response matching official Adzuna Search JSON format
 *
 * @param {string} [query='Software Engineer']
 * @param {string} [country='us']
 * @returns {object}
 */
function getSampleMockResponse(query = 'Software Engineer', country = 'us') {
  return {
    results: [
      {
        id: 'adzuna_mock_001',
        title: `Senior <strong>${query || 'Frontend'}</strong> Developer`,
        company: { display_name: 'Stripe Inc' },
        location: {
          display_name: 'San Francisco, CA',
          area: ['US', 'California', 'San Francisco']
        },
        description: `Join our team as a <strong>${query || 'Frontend'}</strong> Developer. Build scalable web applications using React, TypeScript, and Node.js. Great benefits and remote flexibility.`,
        redirect_url: 'https://www.adzuna.com/land/ad/adzuna_mock_001?se=mock&utm_medium=api',
        salary_min: 130000,
        salary_max: 165000,
        salary_is_predicted: 0,
        contract_time: 'full_time',
        contract_type: 'permanent',
        created: '2026-10-28T10:00:00Z',
        category: { tag: 'it-jobs', label: 'IT Jobs' }
      },
      {
        id: 'adzuna_mock_002',
        title: `Full Stack <strong>Engineer</strong> (Node.js / React)`,
        company: { display_name: 'Acme Cloud Solutions' },
        location: {
          display_name: 'New York, NY',
          area: ['US', 'New York', 'New York']
        },
        description: 'Seeking a Full Stack Engineer to build reliable cloud infrastructure and modern APIs. Experience with SQLite, Express, and modern React required.',
        redirect_url: 'https://www.adzuna.com/land/ad/adzuna_mock_002?se=mock&utm_medium=api',
        salary_min: 110000,
        salary_max: 140000,
        salary_is_predicted: 0,
        contract_time: 'full_time',
        contract_type: 'permanent',
        created: '2026-10-27T14:30:00Z',
        category: { tag: 'it-jobs', label: 'IT Jobs' }
      }
    ],
    count: 2,
    mean: 136250
  };
}

/**
 * Clear in-memory query cache
 */
function clearCache() {
  queryCache.clear();
}

module.exports = {
  isConfigured,
  getStatus,
  normalizeCountryCode,
  buildSearchUrl,
  searchJobs,
  getSampleMockResponse,
  clearCache,
  SUPPORTED_COUNTRIES,
};
