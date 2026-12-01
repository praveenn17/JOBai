/**
 * JobAI — Remotive Job Provider Service
 *
 * Integrates Remotive's Remote Jobs API.
 * Docs: https://remotive.com/remote-jobs/api
 *
 * Key features:
 * - Direct HTTP integration using native fetch with AbortController timeout
 * - Caching with configurable TTL (default 6h) to respect Remotive's ≤ 4 calls/day guideline
 * - Full parameter support: search, category, company_name, limit
 * - Normalization via jobNormalizer
 * - Sanitization of rich HTML descriptions
 * - Robust error handling (timeouts, HTTP errors, malformed responses)
 */

'use strict';

const logger = require('../../utils/logger');
const { normalizeRemotiveJob } = require('./jobNormalizer');

const REMOTIVE_API_BASE = 'https://remotive.com/api/remote-jobs';
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

// In-memory cache store: Map<cacheKey, { timestamp: number, data: object }>
const cacheStore = new Map();

/**
 * List of officially supported Remotive job categories
 */
const SUPPORTED_CATEGORIES = [
  'software-dev',
  'customer-support',
  'design',
  'marketing',
  'sales',
  'product',
  'business',
  'data',
  'devops',
  'finance-legal',
  'hr',
  'qa',
  'writing',
  'all-other',
];

/**
 * Build URL with query parameters for Remotive API
 *
 * @param {object} params
 * @returns {string}
 */
function buildRemotiveUrl(params = {}) {
  const url = new URL(REMOTIVE_API_BASE);

  if (params.search && typeof params.search === 'string') {
    url.searchParams.set('search', params.search.trim());
  }
  if (params.category && typeof params.category === 'string') {
    url.searchParams.set('category', params.category.trim());
  }
  if (params.company_name && typeof params.company_name === 'string') {
    url.searchParams.set('company_name', params.company_name.trim());
  }
  if (params.limit && Number.isInteger(Number(params.limit))) {
    url.searchParams.set('limit', String(params.limit));
  }

  return url.toString();
}

/**
 * Generates a cache key for the query parameters
 *
 * @param {object} params
 * @returns {string}
 */
function getCacheKey(params = {}) {
  const s = (params.search || '').trim().toLowerCase();
  const c = (params.category || '').trim().toLowerCase();
  const co = (params.company_name || '').trim().toLowerCase();
  const l = params.limit || '';
  return `remotive:${s}|${c}|${co}|${l}`;
}

/**
 * Fetch and normalize jobs from Remotive API.
 * Uses cached results if available and unexpired unless `forceRefresh` is true.
 *
 * @param {object} [options={}]
 * @param {string} [options.search] - Search keywords
 * @param {string} [options.category] - Category slug
 * @param {string} [options.company_name] - Company filter
 * @param {number} [options.limit] - Max items to return
 * @param {boolean} [options.forceRefresh=false] - Bypass cache
 * @param {number} [options.timeoutMs=10000] - Request timeout
 * @returns {Promise<{ ok: boolean, count: number, jobs: Array, cached: boolean, error?: string }>}
 */
async function fetchJobs(options = {}) {
  const {
    search,
    category,
    company_name,
    limit,
    forceRefresh = false,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = options;

  const cacheKey = getCacheKey({ search, category, company_name, limit });

  // 1. Check in-memory cache
  if (!forceRefresh && cacheStore.has(cacheKey)) {
    const cached = cacheStore.get(cacheKey);
    const age = Date.now() - cached.timestamp;
    if (age < DEFAULT_CACHE_TTL_MS) {
      logger.info(`[Remotive] Serving cached results for "${cacheKey}" (age: ${Math.round(age / 1000)}s)`);
      return {
        ok: true,
        count: cached.jobs.length,
        jobs: cached.jobs,
        cached: true,
      };
    }
    cacheStore.delete(cacheKey);
  }

  const targetUrl = buildRemotiveUrl({ search, category, company_name, limit });
  logger.info(`[Remotive] Fetching live listings: ${targetUrl}`);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'JobAI-Platform/1.0 (https://jobai.app; support@jobai.app)',
      },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      logger.error(`[Remotive] API returned HTTP ${response.status}`, { status: response.status, body: errorText.slice(0, 300) });
      return {
        ok: false,
        count: 0,
        jobs: [],
        cached: false,
        error: `Remotive API error (HTTP ${response.status})`,
      };
    }

    const payload = await response.json();
    let rawJobs = Array.isArray(payload.jobs) ? payload.jobs : [];

    // Strictly enforce limit parameter (Remotive API may return more than requested)
    const maxLimit = limit && Number.isInteger(Number(limit)) && Number(limit) > 0 ? Number(limit) : null;
    if (maxLimit !== null && rawJobs.length > maxLimit) {
      rawJobs = rawJobs.slice(0, maxLimit);
    }

    // Normalize each listing, skipping any malformed items
    const normalizedJobs = [];
    for (const raw of rawJobs) {
      try {
        const normalized = normalizeRemotiveJob(raw);
        normalizedJobs.push(normalized);
      } catch (err) {
        logger.warn(`[Remotive] Skipping malformed job item: ${err.message}`, { id: raw?.id });
      }
    }

    // Update cache
    cacheStore.set(cacheKey, {
      timestamp: Date.now(),
      jobs: normalizedJobs,
    });

    logger.info(`[Remotive] Successfully fetched and normalized ${normalizedJobs.length} jobs`);

    return {
      ok: true,
      count: normalizedJobs.length,
      jobs: normalizedJobs,
      cached: false,
    };

  } catch (err) {
    clearTimeout(timeoutId);
    const isTimeout = err.name === 'AbortError' || err.code === 20;
    const msg = isTimeout ? `Request timed out after ${timeoutMs}ms` : err.message;
    logger.error(`[Remotive] Fetch failed: ${msg}`, { error: err.message });

    // Fallback: If live fetch fails but stale cache exists, serve stale cache with warning
    if (cacheStore.has(cacheKey)) {
      logger.warn(`[Remotive] Serving stale cache after network error: ${msg}`);
      const stale = cacheStore.get(cacheKey);
      return {
        ok: true,
        count: stale.jobs.length,
        jobs: stale.jobs,
        cached: true,
        warning: 'Network error occurred; serving cached listings.',
      };
    }

    return {
      ok: false,
      count: 0,
      jobs: [],
      cached: false,
      error: `Failed to fetch Remotive jobs: ${msg}`,
    };
  }
}

/**
 * Clear in-memory cache
 */
function clearCache() {
  cacheStore.clear();
}

/**
 * Return supported categories
 */
function getSupportedCategories() {
  return [...SUPPORTED_CATEGORIES];
}

module.exports = {
  fetchJobs,
  getRemoteJobs: fetchJobs,
  clearCache,
  getSupportedCategories,
  buildRemotiveUrl,
};
