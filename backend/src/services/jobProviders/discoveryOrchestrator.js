/**
 * JobAI — Job Discovery Orchestrator
 *
 * Replaces legacy AI job fabrication with real job listings from Remotive & Adzuna:
 * - Syncs Remotive remote jobs into job_listings (broad sync, fair-use cache).
 * - Queries Adzuna on-demand per user with quota tracking and cross-user query caching.
 * - Deduplicates listings via provider IDs and cross_provider_dedup_key.
 * - Serves user job feed from job_listings + user_job_interactions (excluding ai_legacy).
 * - "applications" table is the single source of truth for "applied".
 * - Never uses source='discovery' or 'ai_discovery'.
 */

'use strict';

const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../../database/db');
const logger = require('../../utils/logger');
const remotiveService = require('./remotiveService');
const adzunaService = require('./adzunaService');
const { generateCrossProviderDedupKey } = require('./jobNormalizer');

const DEFAULT_ADZUNA_DAILY_LIMIT = parseInt(process.env.ADZUNA_DAILY_QUOTA_LIMIT, 10) || 250;
const CACHE_TTL_HOURS = 6;
const NON_GEOGRAPHIC_LOCATIONS = new Set([
  'remote', 'worldwide', 'anywhere', 'global', 'any', 'work from home', 'wfh',
]);

function parsePreferenceList(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.map(v => String(v || '').trim()).filter(Boolean);
  }
  const str = String(value).trim();
  if (!str) return [];
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return parsed.map(v => String(v || '').trim()).filter(Boolean);
      }
    } catch (_) {}
  }
  return str.split(',').map(s => s.trim()).filter(Boolean);
}

function isNonGeographicLocation(loc) {
  if (!loc || typeof loc !== 'string') return true;
  return NON_GEOGRAPHIC_LOCATIONS.has(loc.trim().toLowerCase());
}

function sanitizeKeywordQuery(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const firstClause = raw.split(/[,.;\n]/)[0].trim();
  if (!firstClause || firstClause.length > 50) return '';
  const words = firstClause.split(/\s+/).filter(Boolean);
  if (words.length > 5) return words.slice(0, 4).join(' ');
  return firstClause;
}

/**
 * Extracts clean Adzuna/discovery search criteria from overrides, user preferences, and user profile.
 * Avoids passing job_types ("Internship") as role keywords or "Remote" as Adzuna's geographic `where`.
 */
function extractDiscoveryCriteria(prefs, profile, overrides = {}) {
  const overrideQuery = typeof overrides.query === 'string' ? overrides.query.trim()
    : (typeof overrides.keywords === 'string' ? overrides.keywords.trim() : '');

  const prefRoles = parsePreferenceList(prefs?.preferred_roles);
  const profileRoles = parsePreferenceList(profile?.preferred_roles);
  const prefSkills = parsePreferenceList(prefs?.skills);
  const profileInterests = parsePreferenceList(profile?.areas_of_interest);

  let keywords = sanitizeKeywordQuery(overrideQuery)
    || sanitizeKeywordQuery(prefRoles[0])
    || sanitizeKeywordQuery(profileRoles[0])
    || (prefSkills.length > 0 ? sanitizeKeywordQuery(prefSkills.slice(0, 2).join(' ')) : '')
    || sanitizeKeywordQuery(profileInterests[0])
    || 'software developer';

  if (!keywords) keywords = 'software developer';

  let location = '';
  const overrideLoc = typeof overrides.location === 'string' ? overrides.location.trim() : '';
  const prefLocs = parsePreferenceList(prefs?.preferred_locations);
  if (overrideLoc) {
    location = isNonGeographicLocation(overrideLoc) ? '' : overrideLoc;
  } else if (prefLocs.length > 0) {
    location = prefLocs.find(l => !isNonGeographicLocation(l)) || '';
  } else {
    const profileLocs = [
      ...parsePreferenceList(profile?.preferred_locations),
      ...(profile?.city ? [String(profile.city).trim()] : []),
    ];
    location = profileLocs.find(l => !isNonGeographicLocation(l)) || '';
  }

  let country = overrides.country
    ? adzunaService.normalizeCountryCode(overrides.country)
    : adzunaService.normalizeCountryCode(profile?.country || 'us');

  return { keywords, location, country };
}

/**
 * Syncs listings from Remotive API into the job_listings table.
 * Respects Remotive fair use (cached, non-spammed).
 *
 * @param {object} [options]
 * @param {string} [options.category='software-dev']
 * @param {string} [options.search='']
 * @param {number} [options.limit=50]
 * @returns {Promise<{ ok: boolean, fetched: number, inserted: number, updated: number }>}
 */
async function syncRemotiveJobs(options = {}) {
  const {
    category = 'software-dev',
    search = '',
    limit = 50,
  } = options;

  const db = getDb();
  const startTime = Date.now();
  const syncLogId = uuidv4();

  // Log sync start
  db.prepare(`
    INSERT INTO job_sync_logs (id, provider, sync_type, status, started_at)
    VALUES (?, 'remotive', 'background_sync', 'in_progress', CURRENT_TIMESTAMP)
  `).run(syncLogId);

  try {
    const fetchFn = remotiveService.fetchJobs || remotiveService.getRemoteJobs;
    const remotiveResult = await fetchFn({ category, search, limit });
    const rawJobs = Array.isArray(remotiveResult.jobs) ? remotiveResult.jobs : [];

    let inserted = 0;
    let updated = 0;

    const findExisting = db.prepare(`
      SELECT id FROM job_listings
      WHERE (provider = 'remotive' AND provider_job_id = ?)
         OR (cross_provider_dedup_key IS NOT NULL AND cross_provider_dedup_key = ?)
      LIMIT 1
    `);

    const updateListing = db.prepare(`
      UPDATE job_listings
      SET last_seen_at = CURRENT_TIMESTAMP,
          last_sync_at = CURRENT_TIMESTAMP,
          apply_url    = COALESCE(apply_url, ?),
          provider_url = COALESCE(provider_url, ?)
      WHERE id = ?
    `);

    const insertListing = db.prepare(`
      INSERT INTO job_listings (
        id, provider, provider_job_id, dedup_key, cross_provider_dedup_key,
        title, company, company_logo, location, country, candidate_required_location,
        is_remote, work_arrangement, employment_type, category,
        salary_min, salary_max, salary_currency, salary_raw,
        description, description_is_snippet, provider_url, apply_url,
        publication_date, source_attribution, raw_metadata,
        first_seen_at, last_seen_at, last_sync_at, status
      ) VALUES (
        ?, 'remotive', ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'active'
      )
    `);

    const tx = db.transaction(() => {
      for (const job of rawJobs) {
        if (!job.provider_job_id || !job.title) continue;

        const existing = findExisting.get(job.provider_job_id, job.cross_provider_dedup_key);
        if (existing) {
          updateListing.run(job.apply_url || null, job.provider_url || null, existing.id);
          updated++;
        } else {
          const newId = uuidv4();
          const dedupKey = `remotive:${job.provider_job_id}`;
          insertListing.run(
            newId,
            job.provider_job_id,
            dedupKey,
            job.cross_provider_dedup_key || null,
            job.title,
            job.company || 'Unknown Company',
            job.company_logo || null,
            job.location || 'Remote',
            job.country || null,
            job.candidate_required_location || 'Worldwide',
            job.is_remote ? 1 : 0,
            job.work_arrangement || 'remote',
            job.employment_type || job.job_type || 'full_time',
            job.category || category,
            job.salary_min || null,
            job.salary_max || null,
            job.salary_currency || null,
            job.salary_raw || null,
            job.description || '',
            job.description_is_snippet ? 1 : 0,
            job.provider_url || null,
            job.apply_url || job.provider_url || null,
            job.publication_date || new Date().toISOString(),
            job.source_attribution || 'Remotive',
            JSON.stringify(job.raw_metadata || {})
          );
          inserted++;
        }
      }
    });

    tx();

    const durationMs = Date.now() - startTime;
    db.prepare(`
      UPDATE job_sync_logs
      SET status = 'success',
          items_fetched = ?,
          items_inserted = ?,
          items_updated = ?,
          completed_at = CURRENT_TIMESTAMP,
          duration_ms = ?
      WHERE id = ?
    `).run(rawJobs.length, inserted, updated, durationMs, syncLogId);

    logger.info(`[DiscoveryOrchestrator] Remotive sync completed: fetched ${rawJobs.length}, inserted ${inserted}, updated ${updated}`);
    return { ok: true, fetched: rawJobs.length, inserted, updated };
  } catch (err) {
    const durationMs = Date.now() - startTime;
    db.prepare(`
      UPDATE job_sync_logs
      SET status = 'failed',
          error_message = ?,
          completed_at = CURRENT_TIMESTAMP,
          duration_ms = ?
      WHERE id = ?
    `).run(err.message, durationMs, syncLogId);

    logger.error(`[DiscoveryOrchestrator] Remotive sync failed: ${err.message}`);
    return { ok: false, error: err.message, fetched: 0, inserted: 0, updated: 0 };
  }
}

/**
 * Searches Adzuna on-demand for a specific user query.
 * Checks configuration, enforces daily quotas atomically, and utilizes query caching.
 *
 * @param {object} options
 * @param {string} options.userId
 * @param {string} [options.what]
 * @param {string} [options.where]
 * @param {string} [options.country='us']
 * @param {number} [options.results_per_page=20]
 * @returns {Promise<{ configured: boolean, ok: boolean, cached: boolean, status: string, jobs: Array, count: number }>}
 */
async function searchAdzunaOnDemand(options = {}) {
  const {
    what = '',
    where = '',
    country = 'us',
    results_per_page = 20,
  } = options;

  const db = getDb();

  // 1. Check configuration
  if (!adzunaService.isConfigured()) {
    return {
      configured: false,
      ok: false,
      cached: false,
      status: 'Adzuna not configured',
      count: 0,
      jobs: [],
    };
  }

  // 2. Normalize and hash query for cache lookup
  const normCountry = adzunaService.normalizeCountryCode(country);
  const normWhat = (what || '').trim().toLowerCase() || 'software developer';
  const normWhere = isNonGeographicLocation(where) ? '' : (where || '').trim().toLowerCase();

  const buildQueryHash = (c, w, wh, rpp) =>
    crypto.createHash('sha256').update(`${c}:${w}:${wh}:${rpp}`).digest('hex');

  const getCachedQuery = (qHash) => {
    const row = db.prepare(`
      SELECT * FROM provider_query_cache
      WHERE provider = 'adzuna' AND query_hash = ? AND expires_at > CURRENT_TIMESTAMP
      LIMIT 1
    `).get(qHash);
    if (!row) return null;
    try {
      const jobIds = JSON.parse(row.job_ids);
      if (Array.isArray(jobIds) && jobIds.length > 0) {
        const placeholders = jobIds.map(() => '?').join(',');
        const cachedJobs = db.prepare(`
          SELECT * FROM job_listings WHERE id IN (${placeholders})
        `).all(...jobIds);
        if (cachedJobs.length > 0) return cachedJobs;
      }
    } catch (_) {}
    return null;
  };

  const primaryHash = buildQueryHash(normCountry, normWhat, normWhere, results_per_page);
  const primaryCached = getCachedQuery(primaryHash);
  if (primaryCached) {
    logger.info(`[DiscoveryOrchestrator] Adzuna query cache hit for "${normWhat}" (${primaryCached.length} jobs)`);
    return {
      configured: true,
      ok: true,
      cached: true,
      status: 'success (cached)',
      count: primaryCached.length,
      jobs: primaryCached,
    };
  }

  // 3. Quota helper & atomic increment
  const today = new Date().toISOString().split('T')[0];
  const tryConsumeQuota = () => {
    const quotaRow = db.prepare(`
      SELECT call_count, daily_limit FROM provider_daily_quotas
      WHERE provider = 'adzuna' AND quota_date = ?
    `).get(today);
    const currentCount = quotaRow ? quotaRow.call_count : 0;
    const limit = quotaRow ? quotaRow.daily_limit : DEFAULT_ADZUNA_DAILY_LIMIT;
    if (currentCount >= limit) {
      return { allowed: false, currentCount, limit };
    }
    db.prepare(`
      INSERT INTO provider_daily_quotas (provider, quota_date, call_count, daily_limit, last_call_at)
      VALUES ('adzuna', ?, 1, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(provider, quota_date) DO UPDATE SET
        call_count = call_count + 1,
        last_call_at = CURRENT_TIMESTAMP
    `).run(today, limit);
    return { allowed: true, currentCount: currentCount + 1, limit };
  };

  // Build progressive query attempts: exact -> country-wide (drop `where`) -> broader role
  const attempts = [{ what: normWhat, where: normWhere }];
  if (normWhere) {
    attempts.push({ what: normWhat, where: '' });
  }
  if (normWhat !== 'software developer') {
    attempts.push({ what: 'software developer', where: '' });
  }

  let result = null;
  let effectiveAttempt = attempts[0];
  let cachedFallbackJobs = null;

  for (const attempt of attempts) {
    effectiveAttempt = attempt;
    const attemptHash = buildQueryHash(normCountry, attempt.what, attempt.where, results_per_page);
    if (attemptHash !== primaryHash) {
      const hit = getCachedQuery(attemptHash);
      if (hit) {
        logger.info(`[DiscoveryOrchestrator] Adzuna fallback cache hit for "${attempt.what}" (${hit.length} jobs)`);
        cachedFallbackJobs = hit;
        break;
      }
    }

    const quota = tryConsumeQuota();
    if (!quota.allowed) {
      logger.warn(`[DiscoveryOrchestrator] Adzuna daily quota exceeded: ${quota.currentCount}/${quota.limit} on ${today}`);
      if (!result) {
        return {
          configured: true,
          ok: false,
          cached: false,
          status: 'Adzuna daily quota exceeded',
          count: 0,
          jobs: [],
        };
      }
      break;
    }

    result = await adzunaService.searchJobs({
      what: attempt.what,
      where: attempt.where,
      country: normCountry,
      results_per_page,
    });

    if (!result.ok) {
      return {
        configured: true,
        ok: false,
        cached: false,
        status: result.status,
        error: result.error,
        count: 0,
        jobs: [],
      };
    }

    if (Array.isArray(result.jobs) && result.jobs.length > 0) {
      break;
    }

    logger.info(`[DiscoveryOrchestrator] Adzuna returned 0 results for what="${attempt.what}" where="${attempt.where}" country="${normCountry}"; trying broader fallback`);
  }

  if (cachedFallbackJobs) {
    return {
      configured: true,
      ok: true,
      cached: true,
      status: 'success (cached fallback)',
      count: cachedFallbackJobs.length,
      jobs: cachedFallbackJobs,
    };
  }

  // 5. Insert new listings into job_listings
  const rawJobs = Array.isArray(result?.jobs) ? result.jobs : [];
  const storedJobIds = [];

  const findExisting = db.prepare(`
    SELECT id FROM job_listings
    WHERE (provider = 'adzuna' AND provider_job_id = ?)
       OR (cross_provider_dedup_key IS NOT NULL AND cross_provider_dedup_key = ?)
    LIMIT 1
  `);

  const updateExisting = db.prepare(`
    UPDATE job_listings
    SET last_seen_at = CURRENT_TIMESTAMP,
        last_sync_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `);

  const insertListing = db.prepare(`
    INSERT INTO job_listings (
      id, provider, provider_job_id, dedup_key, cross_provider_dedup_key,
      title, company, location, country,
      is_remote, work_arrangement, employment_type, category,
      salary_min, salary_max, salary_currency, salary_raw,
      description, description_is_snippet, provider_url, apply_url,
      publication_date, source_attribution, raw_metadata,
      first_seen_at, last_seen_at, last_sync_at, status
    ) VALUES (
      ?, 'adzuna', ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?,
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'active'
    )
  `);

  const tx = db.transaction(() => {
    for (const job of rawJobs) {
      if (!job.provider_job_id || !job.title) continue;

      const existing = findExisting.get(job.provider_job_id, job.cross_provider_dedup_key);
      if (existing) {
        updateExisting.run(existing.id);
        storedJobIds.push(existing.id);
      } else {
        const newId = uuidv4();
        const dedupKey = `adzuna:${job.provider_job_id}`;
        insertListing.run(
          newId,
          job.provider_job_id,
          dedupKey,
          job.cross_provider_dedup_key || null,
          job.title,
          job.company || 'Unknown Company',
          job.location || '',
          normCountry,
          job.is_remote ? 1 : 0,
          job.work_arrangement || (job.is_remote ? 'remote' : 'onsite'),
          job.employment_type || job.job_type || 'full_time',
          job.category || 'general',
          job.salary_min || null,
          job.salary_max || null,
          job.salary_currency || null,
          job.salary_raw || null,
          job.description || '',
          1, // snippet
          job.provider_url || null,
          job.apply_url || job.provider_url || null,
          job.publication_date || new Date().toISOString(),
          'Adzuna',
          JSON.stringify(job.raw_metadata || {})
        );
        storedJobIds.push(newId);
      }
    }
  });

  tx();

  // 6. Record query cache ONLY when results exist (prevents poisoning cache with empty results)
  if (storedJobIds.length > 0) {
    const expiresAt = new Date(Date.now() + CACHE_TTL_HOURS * 3600 * 1000).toISOString();
    const effectiveHash = buildQueryHash(normCountry, effectiveAttempt.what, effectiveAttempt.where, results_per_page);
    const upsertCache = db.prepare(`
      INSERT INTO provider_query_cache (id, provider, query_hash, query_params, result_count, job_ids, expires_at)
      VALUES (?, 'adzuna', ?, ?, ?, ?, ?)
      ON CONFLICT(query_hash) DO UPDATE SET
        result_count = excluded.result_count,
        job_ids      = excluded.job_ids,
        expires_at   = excluded.expires_at
    `);
    upsertCache.run(
      uuidv4(),
      primaryHash,
      JSON.stringify({ what: normWhat, where: normWhere, country: normCountry, resolved_what: effectiveAttempt.what, resolved_where: effectiveAttempt.where }),
      storedJobIds.length,
      JSON.stringify(storedJobIds),
      expiresAt
    );
    if (effectiveHash !== primaryHash) {
      upsertCache.run(
        uuidv4(),
        effectiveHash,
        JSON.stringify({ what: effectiveAttempt.what, where: effectiveAttempt.where, country: normCountry }),
        storedJobIds.length,
        JSON.stringify(storedJobIds),
        expiresAt
      );
    }
  }

  return {
    configured: true,
    ok: true,
    cached: false,
    status: 'success',
    count: storedJobIds.length,
    jobs: rawJobs,
    query_used: { ...effectiveAttempt, country: normCountry },
  };
}

/**
 * Retrieves the discovered job feed for a user from job_listings + user_job_interactions.
 * Single source of truth for "applied": applications table.
 * Excludes legacy AI rows.
 *
 * @param {string} userId
 * @param {object} [options]
 * @param {string} [options.status='pending'] 'pending' | 'saved' | 'rejected'
 * @param {number} [options.page=1]
 * @param {number} [options.limit=25]
 * @param {string} [options.search]
 * @returns {{ jobs: Array, total: number, pending_count: number }}
 */
function getFeedForUser(userId, options = {}) {
  const db = getDb();
  const {
    status = 'pending',
    page = 1,
    limit = 25,
    search = '',
    provider = '',
  } = options;

  const offset = (Math.max(1, parseInt(page, 10)) - 1) * Math.max(1, parseInt(limit, 10));

  let whereClauses = [
    "jl.status = 'active'",
    "jl.provider != 'ai_legacy'" // Never surface legacy AI rows in real feed
  ];
  const filterParams = [];

  if (status === 'pending') {
    whereClauses.push('(uji.is_rejected IS NULL OR uji.is_rejected = 0)');
  } else if (status === 'rejected') {
    whereClauses.push('uji.is_rejected = 1');
  } else if (status === 'saved') {
    whereClauses.push('uji.is_saved = 1 AND (uji.is_rejected IS NULL OR uji.is_rejected = 0)');
  }

  if (provider && provider !== 'all') {
    whereClauses.push('jl.provider = ?');
    filterParams.push(provider.trim().toLowerCase());
  }

  if (search && search.trim()) {
    whereClauses.push('(jl.title LIKE ? OR jl.company LIKE ? OR jl.description LIKE ? OR jl.location LIKE ?)');
    const term = `%${search.trim()}%`;
    filterParams.push(term, term, term, term);
  }

  const whereSql = whereClauses.join(' AND ');

  const querySql = `
    SELECT
      jl.id,
      jl.provider,
      jl.provider_job_id,
      jl.title,
      jl.company,
      jl.company_logo,
      jl.location,
      jl.country,
      jl.candidate_required_location,
      jl.is_remote,
      jl.work_arrangement,
      jl.employment_type,
      jl.category,
      jl.salary_min,
      jl.salary_max,
      jl.salary_currency,
      jl.salary_raw,
      jl.description,
      jl.description_is_snippet,
      jl.provider_url,
      jl.apply_url,
      jl.publication_date,
      jl.source_attribution,
      jl.first_seen_at,
      COALESCE(uji.is_saved, 0) as is_saved,
      COALESCE(uji.is_rejected, 0) as is_rejected,
      uji.match_score,
      uji.score_version,
      EXISTS (
        SELECT 1 FROM applications a
        JOIN jobs j ON a.job_id = j.id
        WHERE (j.job_listing_id = jl.id OR (jl.apply_url IS NOT NULL AND jl.apply_url != '' AND j.apply_url = jl.apply_url))
          AND a.user_id = ?
          AND a.status = 'applied'
      ) AS is_applied
    FROM job_listings jl
    LEFT JOIN user_job_interactions uji ON uji.job_listing_id = jl.id AND uji.user_id = ?
    WHERE ${whereSql}
    ORDER BY
      ROW_NUMBER() OVER (PARTITION BY jl.provider ORDER BY jl.publication_date DESC, jl.first_seen_at DESC) ASC,
      jl.publication_date DESC,
      jl.first_seen_at DESC
    LIMIT ? OFFSET ?
  `;

  // First two params are for the subquery & LEFT JOIN
  const allParams = [userId, userId, ...filterParams, parseInt(limit, 10), offset];
  const rows = db.prepare(querySql).all(...allParams);

  // Count total for this filter
  const countParams = [userId, ...filterParams];
  const totalCountSql = `
    SELECT COUNT(*) as count
    FROM job_listings jl
    LEFT JOIN user_job_interactions uji ON uji.job_listing_id = jl.id AND uji.user_id = ?
    WHERE ${whereSql}
  `;
  const total = db.prepare(totalCountSql).get(...countParams).count;

  // Count pending items
  const pendingCount = db.prepare(`
    SELECT COUNT(*) as count
    FROM job_listings jl
    LEFT JOIN user_job_interactions uji ON uji.job_listing_id = jl.id AND uji.user_id = ?
    WHERE jl.status = 'active'
      AND jl.provider != 'ai_legacy'
      AND (uji.is_rejected IS NULL OR uji.is_rejected = 0)
  `).get(userId).count;

  const providerCountsRows = db.prepare(`
    SELECT jl.provider, COUNT(*) as count
    FROM job_listings jl
    LEFT JOIN user_job_interactions uji ON uji.job_listing_id = jl.id AND uji.user_id = ?
    WHERE jl.status = 'active'
      AND jl.provider != 'ai_legacy'
      AND (uji.is_rejected IS NULL OR uji.is_rejected = 0)
    GROUP BY jl.provider
  `).all(userId);
  const provider_counts = providerCountsRows.reduce((acc, row) => {
    acc[row.provider] = row.count;
    return acc;
  }, {});

  // Format objects for frontend Discover.jsx backwards compatibility
  const formattedJobs = rows.map(r => ({
    id: r.id,
    title: r.title,
    company: r.company || 'Various Companies',
    location: r.location || (r.is_remote ? 'Remote' : ''),
    description: r.description,
    description_is_snippet: Boolean(r.description_is_snippet),
    apply_url: r.apply_url || r.provider_url || '',
    provider_url: r.provider_url || '',
    source_attribution: r.source_attribution || 'JobAI',
    provider: r.provider,
    is_remote: Boolean(r.is_remote),
    work_arrangement: r.work_arrangement,
    employment_type: r.employment_type,
    category: r.category,
    salary_raw: r.salary_raw,
    salary_min: r.salary_min,
    salary_max: r.salary_max,
    salary_currency: r.salary_currency,
    publication_date: r.publication_date,
    is_saved: Boolean(r.is_saved),
    is_rejected: Boolean(r.is_rejected),
    is_applied: Boolean(r.is_applied),
    match_score: r.match_score,
    match_estimate: r.match_score || 75,
    discovered_at: r.first_seen_at,
  }));

  return {
    jobs: formattedJobs,
    total,
    pending_count: pendingCount,
    provider_counts,
  };
}

/**
 * Performs an action on a discovered job: 'apply' (send to matcher), 'reject', or 'save'.
 * Uses real provider names as source (NEVER 'discovery' or 'ai_discovery').
 *
 * @param {string} userId
 * @param {string} listingId
 * @param {string} action 'apply' | 'reject' | 'restore' | 'save'
 * @param {object} [customParams]
 * @returns {{ message: string, job_id?: string, job?: object }}
 */
function actionFeedJob(userId, listingId, action, customParams = {}) {
  const db = getDb();

  // 1. Find the job listing
  let listing = db.prepare('SELECT * FROM job_listings WHERE id = ?').get(listingId);

  // Fallback to legacy discovered_jobs row if not yet migrated
  if (!listing) {
    const legacyDj = db.prepare('SELECT * FROM discovered_jobs WHERE id = ? AND user_id = ?').get(listingId, userId);
    if (!legacyDj) {
      const err = new Error('Job listing not found.');
      err.status = 404;
      throw err;
    }
    listing = {
      id: legacyDj.id,
      title: legacyDj.title,
      company: legacyDj.company,
      location: legacyDj.location,
      description: legacyDj.description,
      apply_url: legacyDj.apply_url,
      provider: 'remotive',
      match_score: legacyDj.match_estimate,
    };
  }

  const interactionId = uuidv4();

  // REJECT
  if (action === 'reject') {
    db.prepare(`
      INSERT INTO user_job_interactions (id, user_id, job_listing_id, is_rejected, rejected_at, updated_at)
      VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id, job_listing_id) DO UPDATE SET
        is_rejected = 1,
        rejected_at = CURRENT_TIMESTAMP,
        updated_at  = CURRENT_TIMESTAMP
    `).run(interactionId, userId, listing.id);

    // Also record URL in rejected_jobs to suppress matching
    const urlToStore = customParams.apply_url || listing.apply_url;
    if (urlToStore) {
      db.prepare(`
        INSERT OR IGNORE INTO rejected_jobs (id, user_id, apply_url, job_title)
        VALUES (?, ?, ?, ?)
      `).run(uuidv4(), userId, urlToStore, listing.title);
    }

    return { message: 'Job rejected. It will not appear in future suggestions.' };
  }

  // RESTORE
  if (action === 'restore') {
    db.prepare(`
      INSERT INTO user_job_interactions (id, user_id, job_listing_id, is_rejected, rejected_at, updated_at)
      VALUES (?, ?, ?, 0, NULL, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id, job_listing_id) DO UPDATE SET
        is_rejected = 0,
        rejected_at = NULL,
        updated_at  = CURRENT_TIMESTAMP
    `).run(interactionId, userId, listing.id);

    return { message: 'Job restored to your feed.' };
  }

  // SAVE
  if (action === 'save') {
    db.prepare(`
      INSERT INTO user_job_interactions (id, user_id, job_listing_id, is_saved, saved_at, updated_at)
      VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id, job_listing_id) DO UPDATE SET
        is_saved = CASE WHEN is_saved = 1 THEN 0 ELSE 1 END,
        saved_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
    `).run(interactionId, userId, listing.id);

    return { message: 'Job saved state updated.' };
  }

  // APPLY (Send to Job Matcher)
  if (action === 'apply') {
    const finalUrl = customParams.apply_url || listing.apply_url || null;
    const finalDesc = customParams.description || listing.description || listing.title;

    // Check if jobs record already exists for this listing
    let existingJob = db.prepare(`
      SELECT id FROM jobs WHERE user_id = ? AND job_listing_id = ?
    `).get(userId, listing.id);

    // Fallback check by apply_url
    if (!existingJob && finalUrl) {
      existingJob = db.prepare(`
        SELECT id FROM jobs WHERE user_id = ? AND apply_url = ?
      `).get(userId, finalUrl);
    }

    let jobId;
    if (existingJob) {
      jobId = existingJob.id;
    } else {
      jobId = uuidv4();
      // Notice: Source is listing.provider or 'provider_sync' (NEVER 'discovery' or 'ai_discovery')
      const validSource = (listing.provider && listing.provider !== 'ai_legacy') ? listing.provider : 'remotive';
      db.prepare(`
        INSERT INTO jobs (
          id, user_id, title, company, location, description, apply_url,
          job_listing_id, source, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
      `).run(
        jobId,
        userId,
        listing.title,
        listing.company || 'Various Companies',
        listing.location || '',
        finalDesc,
        finalUrl,
        listing.id,
        validSource
      );
    }

    // Touch user_job_interactions
    db.prepare(`
      INSERT INTO user_job_interactions (id, user_id, job_listing_id, updated_at)
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id, job_listing_id) DO UPDATE SET updated_at = CURRENT_TIMESTAMP
    `).run(interactionId, userId, listing.id);

    return {
      message: 'Job added to matcher. Go to Job Matcher to analyze and apply.',
      job_id: jobId,
      job: {
        id: jobId,
        title: listing.title,
        company: listing.company || 'Various Companies',
        location: listing.location || '',
        description: finalDesc,
        apply_url: finalUrl || '',
        match_estimate: listing.match_score || 75,
      },
    };
  }

  const err = new Error("Action must be 'apply', 'reject', 'restore', or 'save'");
  err.status = 400;
  throw err;
}

/**
 * High-level discovery trigger:
 * Ensures Remotive jobs are in database and optionally executes Adzuna search.
 *
 * @param {string} userId
 * @returns {Promise<{ stored_count: number, message: string }>}
 */
async function runDiscoveryOrchestrator(userId, options = {}) {
  const db = getDb();

  // 1. Query user preferences and profile for targeted search
  const prefs = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(userId);
  const profile = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(userId);
  const { keywords, location, country } = extractDiscoveryCriteria(prefs, profile, options);

  // 2. Sync Remotive remote jobs (cached in-memory for 6h to respect API guidelines)
  let remotiveSummary = { ok: false, fetched: 0, inserted: 0 };
  try {
    const explicitSearch = typeof options.query === 'string' ? options.query.trim() : '';
    remotiveSummary = await syncRemotiveJobs({
      category: 'software-dev',
      search: explicitSearch,
      limit: 50,
    });
    if (explicitSearch && remotiveSummary.fetched === 0) {
      remotiveSummary = await syncRemotiveJobs({ category: 'software-dev', limit: 50 });
    }
  } catch (err) {
    logger.warn(`[DiscoveryOrchestrator] Remotive sync warning: ${err.message}`);
  }

  // 3. Execute Adzuna on-demand search (with automatic fallback if narrow query returns 0)
  let adzunaSummary = { configured: adzunaService.isConfigured(), ok: false, count: 0, status: 'skipped' };
  if (adzunaSummary.configured) {
    try {
      const adzRes = await searchAdzunaOnDemand({
        userId,
        what: keywords,
        where: location,
        country,
        results_per_page: 20,
      });
      adzunaSummary = {
        configured: adzRes.configured,
        ok: adzRes.ok,
        count: adzRes.count,
        cached: adzRes.cached,
        status: adzRes.status,
        query_used: adzRes.query_used || { what: keywords, where: location, country },
      };
    } catch (err) {
      logger.warn(`[DiscoveryOrchestrator] Adzuna on-demand search warning: ${err.message}`);
      adzunaSummary.status = err.message;
    }
  }

  const searchQueries = [
    `${keywords} remote`,
    location ? `${keywords} ${location}` : `${keywords} developer`,
    `${keywords} engineer`,
  ].filter(Boolean);

  const feed = getFeedForUser(userId, {
    status: 'pending',
    limit: 50,
    search: typeof options.query === 'string' && options.query.trim() ? options.query.trim() : '',
  });
  return {
    stored_count: feed.jobs.length,
    discovered: feed.jobs,
    search_queries: searchQueries,
    sources: {
      remotive: remotiveSummary,
      adzuna: adzunaSummary,
    },
    provider_counts: feed.provider_counts,
    tips: `Found ${feed.jobs.length} verified listings across Remotive and Adzuna. Analyze them against your resume or apply directly.`,
    message: `${feed.jobs.length} verified job opportunities ready in your feed.`,
  };
}

module.exports = {
  syncRemotiveJobs,
  searchAdzunaOnDemand,
  getFeedForUser,
  actionFeedJob,
  runDiscoveryOrchestrator,
  extractDiscoveryCriteria,
};
