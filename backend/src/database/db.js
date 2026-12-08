/**
 * JobAI — Production Database Module
 *
 * SQLite via better-sqlite3.  All pragmas, migrations, WAL checkpoint,
 * graceful shutdown, automated backup, and a DB-level health check are
 * handled here so nothing else in the codebase has to think about them.
 */

'use strict';

const Database = require('better-sqlite3');
const path     = require('path');
const fs       = require('fs');
require('dotenv').config();

// ─── Path resolution ──────────────────────────────────────────────────────────

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../../jobai.db');

// Ensure the parent directory exists BEFORE SQLite tries to create the file.
// Critical in Docker where /app/data is a named volume that may not yet exist.
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

// ─── Singleton connection ─────────────────────────────────────────────────────

/** @type {import('better-sqlite3').Database | null} */
let db = null;

/**
 * Return (or lazily create) the single shared DB connection.
 * All production-grade PRAGMAs are applied on first open.
 */
function getDb() {
  if (db) return db;

  db = new Database(DB_PATH);

  // ── Performance & durability pragmas ─────────────────────────────────────

  // WAL: readers never block writers; writers never block readers.
  db.pragma('journal_mode = WAL');

  // NORMAL is safe in WAL mode — syncs at each WAL checkpoint, not each commit.
  db.pragma('synchronous = NORMAL');

  // Enforce FK constraints — SQLite disables this by default.
  db.pragma('foreign_keys = ON');

  // Wait up to 5 s before throwing SQLITE_BUSY.
  // Prevents "database is locked" crashes under concurrent API requests.
  db.pragma('busy_timeout = 5000');

  // 64 MB page cache (negative value = kibibytes).
  db.pragma('cache_size = -65536');

  // Keep temp tables and indices in RAM instead of a disk file.
  db.pragma('temp_store = MEMORY');

  // Memory-mapped I/O — 256 MB. Speeds up large sequential reads.
  db.pragma('mmap_size = 268435456');

  // Auto-checkpoint every 1 000 pages (~4 MB). Prevents WAL from growing
  // unbounded in production under sustained write load.
  db.pragma('wal_autocheckpoint = 1000');

  console.log(`[DB] Opened: ${DB_PATH}`);
  return db;
}

// ─── Schema ───────────────────────────────────────────────────────────────────

function setupDatabase() {
  const database = getDb();

  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id             TEXT PRIMARY KEY,
      name           TEXT NOT NULL,
      email          TEXT UNIQUE NOT NULL,
      password_hash  TEXT NOT NULL,
      phone          TEXT,
      location       TEXT,
      email_verified INTEGER DEFAULT 0,
      created_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at     DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS resumes (
      id            TEXT PRIMARY KEY,
      user_id       TEXT NOT NULL,
      filename      TEXT NOT NULL,
      original_name TEXT NOT NULL,
      file_path     TEXT NOT NULL,
      file_type     TEXT NOT NULL,
      parsed_text   TEXT,
      is_active     INTEGER DEFAULT 1,
      created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id                   TEXT PRIMARY KEY,
      user_id              TEXT NOT NULL,
      title                TEXT NOT NULL,
      company              TEXT,
      location             TEXT,
      description          TEXT,
      apply_url            TEXT,
      source               TEXT DEFAULT 'manual',
      match_score          INTEGER DEFAULT 0,
      skills_matched       TEXT,
      missing_requirements TEXT,
      should_apply         INTEGER DEFAULT 0,
      match_reason         TEXT,
      status               TEXT DEFAULT 'pending',
      discovered_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, apply_url),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS applications (
      id                   TEXT PRIMARY KEY,
      user_id              TEXT NOT NULL,
      job_id               TEXT NOT NULL,
      resume_id            TEXT,
      tailored_resume_path TEXT,
      status               TEXT DEFAULT 'pending',
      match_score          INTEGER,
      applied_at           DATETIME,
      error_message        TEXT,
      actions_log          TEXT,
      answers_generated    TEXT,
      created_at           DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at           DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id)   REFERENCES users(id)    ON DELETE CASCADE,
      FOREIGN KEY (job_id)    REFERENCES jobs(id)     ON DELETE CASCADE,
      FOREIGN KEY (resume_id) REFERENCES resumes(id)
    );

    CREATE TABLE IF NOT EXISTS email_applications (
      id               TEXT PRIMARY KEY,
      user_id          TEXT NOT NULL,
      company_name     TEXT NOT NULL,
      role             TEXT NOT NULL,
      recipient_email  TEXT NOT NULL,
      subject          TEXT,
      body             TEXT,
      cover_letter     TEXT,
      resume_path      TEXT,
      status           TEXT DEFAULT 'draft',
      sent_at          DATETIME,
      created_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      id                      TEXT PRIMARY KEY,
      user_id                 TEXT UNIQUE NOT NULL,
      preferred_roles         TEXT,
      preferred_locations     TEXT,
      min_salary              INTEGER DEFAULT 0,
      max_salary              INTEGER,
      job_types               TEXT,
      skills                  TEXT,
      daily_discovery_enabled INTEGER DEFAULT 0,
      discovery_time          TEXT DEFAULT '16:00',
      created_at              DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at              DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS logs (
      id         TEXT PRIMARY KEY,
      user_id    TEXT,
      type       TEXT NOT NULL,
      action     TEXT NOT NULL,
      details    TEXT,
      status     TEXT DEFAULT 'info',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS discovered_jobs (
      id             TEXT PRIMARY KEY,
      user_id        TEXT NOT NULL,
      title          TEXT NOT NULL,
      company        TEXT,
      location       TEXT,
      description    TEXT,
      apply_url      TEXT,
      match_estimate INTEGER DEFAULT 0,
      reason         TEXT,
      source         TEXT DEFAULT 'ai_discovery',
      status         TEXT DEFAULT 'pending',
      discovered_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
      actioned_at    DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS application_feedback (
      id             TEXT PRIMARY KEY,
      user_id        TEXT NOT NULL,
      application_id TEXT NOT NULL,
      job_title      TEXT,
      company        TEXT,
      role           TEXT,
      match_score    INTEGER,
      outcome        TEXT NOT NULL CHECK(outcome IN ('interview','rejected','no_response')),
      feedback_notes TEXT,
      resume_version TEXT,
      answers_used   TEXT,
      submitted_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id)        REFERENCES users(id)        ON DELETE CASCADE,
      FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS learning_insights (
      id                           TEXT PRIMARY KEY,
      user_id                      TEXT UNIQUE NOT NULL,
      success_rate                 INTEGER DEFAULT 0,
      top_performing_roles         TEXT,
      weak_areas                   TEXT,
      resume_improvements          TEXT,
      answer_strategy_improvements TEXT,
      recommended_min_score        INTEGER DEFAULT 80,
      success_probability_factors  TEXT,
      summary                      TEXT,
      last_analyzed                DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS rate_limits (
      id           TEXT PRIMARY KEY,
      user_id      TEXT NOT NULL,
      action_type  TEXT NOT NULL,
      performed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS application_queue (
      id             TEXT PRIMARY KEY,
      user_id        TEXT NOT NULL,
      job_id         TEXT NOT NULL,
      user_confirmed INTEGER DEFAULT 0,
      queued_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
      status         TEXT DEFAULT 'queued',
      process_after  DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (job_id)  REFERENCES jobs(id)  ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS email_queue (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL,
      email_app_id    TEXT,
      company_name    TEXT NOT NULL,
      role            TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      company_info    TEXT,
      personality     TEXT DEFAULT 'formal_confident',
      queued_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
      status          TEXT DEFAULT 'queued',
      process_after   DATETIME,
      error_message   TEXT,
      template_index  INTEGER DEFAULT 0,
      resume_variant  INTEGER DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS email_performance (
      id                   TEXT PRIMARY KEY,
      user_id              TEXT NOT NULL,
      email_app_id         TEXT,
      company_name         TEXT,
      role                 TEXT,
      recipient_email      TEXT,
      subject              TEXT,
      email_body           TEXT,
      cover_letter         TEXT,
      template_id          INTEGER DEFAULT 0,
      resume_variant       INTEGER DEFAULT 0,
      cover_letter_variant INTEGER DEFAULT 0,
      personality          TEXT DEFAULT 'formal_confident',
      personalization_type TEXT,
      email_length         INTEGER DEFAULT 0,
      outcome              TEXT,
      outcome_set_at       DATETIME,
      sent_at              DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS template_scores (
      id                TEXT PRIMARY KEY,
      user_id           TEXT NOT NULL,
      template_id       INTEGER NOT NULL,
      sent_count        INTEGER DEFAULT 0,
      accepted_count    INTEGER DEFAULT 0,
      rejected_count    INTEGER DEFAULT 0,
      ignored_count     INTEGER DEFAULT 0,
      performance_score REAL DEFAULT 50.0,
      weight            REAL DEFAULT 1.0,
      last_updated      DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, template_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS subject_performance (
      id                TEXT PRIMARY KEY,
      user_id           TEXT NOT NULL,
      subject           TEXT NOT NULL,
      pattern           TEXT,
      sent_count        INTEGER DEFAULT 1,
      response_count    INTEGER DEFAULT 0,
      performance_score REAL DEFAULT 50.0,
      last_updated      DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS email_strategy (
      id                   TEXT PRIMARY KEY,
      user_id              TEXT UNIQUE NOT NULL,
      best_tone            TEXT DEFAULT 'formal_confident',
      best_personalization TEXT DEFAULT 'company_mention',
      best_length_range    TEXT DEFAULT '150-200',
      best_opening_style   TEXT,
      best_closing_style   TEXT,
      avoid_patterns       TEXT,
      promote_patterns     TEXT,
      template_weights     TEXT,
      response_rate        REAL DEFAULT 0,
      acceptance_rate      REAL DEFAULT 0,
      ignore_rate          REAL DEFAULT 0,
      emails_analyzed      INTEGER DEFAULT 0,
      last_analyzed        DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS email_send_log (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL,
      email_app_id    TEXT,
      template_index  INTEGER DEFAULT 0,
      resume_variant  INTEGER DEFAULT 0,
      subject         TEXT,
      sent_at         DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL,
      type       TEXT NOT NULL,
      title      TEXT NOT NULL,
      message    TEXT NOT NULL,
      read       INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS email_verification_tokens (
      token      TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL,
      expires_at DATETIME NOT NULL,
      used       INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS rejected_jobs (
      id          TEXT PRIMARY KEY,
      user_id     TEXT NOT NULL,
      apply_url   TEXT NOT NULL,
      job_title   TEXT,
      rejected_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, apply_url),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token      TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL,
      expires_at DATETIME NOT NULL,
      used       INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // ── Indexes ──────────────────────────────────────────────────────────────
  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_users_email          ON users(email);
    CREATE INDEX IF NOT EXISTS idx_resumes_user         ON resumes(user_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_jobs_user            ON jobs(user_id, status, match_score);
    CREATE INDEX IF NOT EXISTS idx_jobs_url             ON jobs(user_id, apply_url);
    CREATE INDEX IF NOT EXISTS idx_applications_user    ON applications(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_applications_job     ON applications(job_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_applications_updated ON applications(updated_at);
    CREATE INDEX IF NOT EXISTS idx_email_apps_user      ON email_applications(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_email_perf_user      ON email_performance(user_id, outcome, sent_at);
    CREATE INDEX IF NOT EXISTS idx_feedback_user        ON application_feedback(user_id, submitted_at);
    CREATE INDEX IF NOT EXISTS idx_rate_limits_user     ON rate_limits(user_id, action_type, performed_at);
    CREATE INDEX IF NOT EXISTS idx_rate_limits_time     ON rate_limits(performed_at);
    CREATE INDEX IF NOT EXISTS idx_logs_user            ON logs(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_logs_created         ON logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_app_queue_user       ON application_queue(user_id, status, process_after);
    CREATE INDEX IF NOT EXISTS idx_email_queue_user     ON email_queue(user_id, status, process_after);
    CREATE INDEX IF NOT EXISTS idx_disc_jobs_user       ON discovered_jobs(user_id, status, discovered_at);
    CREATE INDEX IF NOT EXISTS idx_template_scores      ON template_scores(user_id, template_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user   ON notifications(user_id, read, created_at);
    CREATE INDEX IF NOT EXISTS idx_ev_tokens_user       ON email_verification_tokens(user_id, used);
    CREATE INDEX IF NOT EXISTS idx_pr_tokens_user       ON password_reset_tokens(user_id, used);
    CREATE INDEX IF NOT EXISTS idx_rejected_jobs_user   ON rejected_jobs(user_id, apply_url);
  `);

  console.log('✅ Database schema initialised');

  runMigrations(database);
  cleanupStaleSyncLogs(database);

  return database;
}

function cleanupStaleSyncLogs(database) {
  try {
    const info = database.prepare(`
      UPDATE job_sync_logs
      SET status = 'failed', error_message = 'Interrupted by server restart', completed_at = CURRENT_TIMESTAMP
      WHERE status = 'in_progress'
    `).run();
    if (info.changes > 0) {
      console.log(`[DB] Cleaned up ${info.changes} stale in-progress sync logs.`);
    }
  } catch (_) {
    // Table may not exist yet
  }
}

// ─── Migration runner ─────────────────────────────────────────────────────────

const MIGRATIONS = [
  {
    id: '001_users_email_verified',
    up(d) {
      const cols = d.prepare('PRAGMA table_info(users)').all();
      if (!cols.find(c => c.name === 'email_verified')) {
        d.prepare('ALTER TABLE users ADD COLUMN email_verified INTEGER DEFAULT 0').run();
      }
    },
  },
  {
    id: '002_applications_answers_generated',
    up(d) {
      const cols = d.prepare('PRAGMA table_info(applications)').all();
      if (!cols.find(c => c.name === 'answers_generated')) {
        d.prepare('ALTER TABLE applications ADD COLUMN answers_generated TEXT').run();
      }
    },
  },
  {
    id: '003_password_reset_tokens',
    up(d) {
      d.exec(`
        CREATE TABLE IF NOT EXISTS password_reset_tokens (
          token TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          expires_at DATETIME NOT NULL,
          used INTEGER DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_pr_tokens_user ON password_reset_tokens(user_id, used);
      `);
    },
  },
  {
    id: '004_rate_limits_time_index',
    up(d) {
      d.exec(`CREATE INDEX IF NOT EXISTS idx_rate_limits_time ON rate_limits(performed_at);`);
    },
  },
  {
    id: '005_otp_tokens',
    up(d) {
      d.exec(`
        CREATE TABLE IF NOT EXISTS otp_tokens (
          id              TEXT PRIMARY KEY,
          email           TEXT NOT NULL,
          otp             TEXT NOT NULL,
          purpose         TEXT NOT NULL,
          attempts        INTEGER DEFAULT 0,
          max_attempts    INTEGER DEFAULT 5,
          expires_at      TEXT NOT NULL,
          used            INTEGER DEFAULT 0,
          resend_count    INTEGER DEFAULT 0,
          last_resend_at  TEXT,
          details         TEXT,
          created_at      TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_otp_email_purpose ON otp_tokens(email, purpose, used, expires_at);
      `);
    },
  },
  {
    id: '006_user_profiles',
    up(d) {
      d.exec(`
        CREATE TABLE IF NOT EXISTS user_profiles (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL UNIQUE,

          -- Personal
          first_name TEXT,
          middle_name TEXT,
          last_name TEXT,
          date_of_birth TEXT,
          gender TEXT,
          alternate_phone TEXT,

          -- Address
          current_address TEXT,
          permanent_address TEXT,
          city TEXT,
          state TEXT,
          country TEXT DEFAULT 'India',
          pincode TEXT,

          -- Parent/Guardian
          parent_name TEXT,
          parent_phone TEXT,
          parent_relation TEXT,
          emergency_contact_name TEXT,
          emergency_contact_phone TEXT,

          -- Academic: Class 10
          class10_school TEXT,
          class10_board TEXT,
          class10_year TEXT,
          class10_percentage TEXT,
          class10_cgpa TEXT,

          -- Academic: Class 12
          class12_school TEXT,
          class12_board TEXT,
          class12_stream TEXT,
          class12_year TEXT,
          class12_percentage TEXT,
          class12_cgpa TEXT,

          -- Academic: Diploma
          has_diploma INTEGER DEFAULT 0,
          diploma_institute TEXT,
          diploma_course TEXT,
          diploma_specialization TEXT,
          diploma_year TEXT,
          diploma_percentage TEXT,

          -- Academic: UG
          ug_college TEXT,
          ug_university TEXT,
          ug_degree TEXT,
          ug_course TEXT,
          ug_branch TEXT,
          ug_enrollment_year TEXT,
          ug_graduation_year TEXT,
          ug_current_semester TEXT,
          ug_cgpa TEXT,
          ug_percentage TEXT,
          ug_backlogs INTEGER DEFAULT 0,
          ug_active_backlogs INTEGER DEFAULT 0,

          -- Academic: PG
          has_pg INTEGER DEFAULT 0,
          pg_college TEXT,
          pg_degree TEXT,
          pg_specialization TEXT,
          pg_year TEXT,
          pg_cgpa TEXT,
          pg_percentage TEXT,

          -- Skills (JSON arrays stored as TEXT)
          technical_skills TEXT DEFAULT '[]',
          programming_languages TEXT DEFAULT '[]',
          frameworks TEXT DEFAULT '[]',
          databases TEXT DEFAULT '[]',
          cloud_skills TEXT DEFAULT '[]',
          dev_tools TEXT DEFAULT '[]',
          soft_skills TEXT DEFAULT '[]',
          languages_known TEXT DEFAULT '[]',

          -- Professional Links
          portfolio_url TEXT,
          github_url TEXT,
          linkedin_url TEXT,
          gitlab_url TEXT,
          personal_website TEXT,
          leetcode_url TEXT,
          hackerrank_url TEXT,
          codechef_url TEXT,
          codeforces_url TEXT,
          kaggle_url TEXT,
          other_links TEXT DEFAULT '[]',

          -- Professional Summary
          professional_summary TEXT,
          career_objective TEXT,
          areas_of_interest TEXT,

          -- Job Preferences
          preferred_roles TEXT DEFAULT '[]',
          preferred_industries TEXT DEFAULT '[]',
          preferred_domains TEXT DEFAULT '[]',
          preferred_employment_type TEXT DEFAULT '[]',
          preferred_work_mode TEXT,
          preferred_locations TEXT DEFAULT '[]',
          willing_to_relocate INTEGER DEFAULT 0,
          expected_salary TEXT,
          notice_period TEXT,
          availability_to_join TEXT,
          career_interests TEXT,

          -- Placement Info
          current_placement_status TEXT DEFAULT 'actively_looking',
          placement_eligibility INTEGER DEFAULT 1,
          graduation_year TEXT,
          current_academic_status TEXT,
          is_fresher INTEGER DEFAULT 1,
          available_for_interviews INTEGER DEFAULT 1,
          preferred_interview_mode TEXT DEFAULT 'either',

          -- Completion tracking
          completion_percentage INTEGER DEFAULT 0,
          completed_sections TEXT DEFAULT '[]',
          is_complete INTEGER DEFAULT 0,

          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP,

          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_user_profiles_user ON user_profiles(user_id);
      `);
    },
  },
  {
    id: '007_user_projects',
    up(d) {
      d.exec(`
        CREATE TABLE IF NOT EXISTS user_projects (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT,
          problem_statement TEXT,
          technologies TEXT DEFAULT '[]',
          programming_languages TEXT DEFAULT '[]',
          frameworks TEXT DEFAULT '[]',
          user_role TEXT,
          duration TEXT,
          team_size INTEGER DEFAULT 1,
          is_team_project INTEGER DEFAULT 0,
          project_url TEXT,
          github_url TEXT,
          live_demo_url TEXT,
          key_features TEXT,
          major_contributions TEXT,
          outcome TEXT,
          display_order INTEGER DEFAULT 0,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_user_projects_user ON user_projects(user_id);
      `);
    },
  },
  {
    id: '008_user_experience',
    up(d) {
      d.exec(`
        CREATE TABLE IF NOT EXISTS user_experience (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          company_name TEXT NOT NULL,
          job_title TEXT NOT NULL,
          employment_type TEXT,
          start_date TEXT,
          end_date TEXT,
          is_current INTEGER DEFAULT 0,
          location TEXT,
          is_remote INTEGER DEFAULT 0,
          responsibilities TEXT,
          achievements TEXT,
          technologies TEXT DEFAULT '[]',
          key_contributions TEXT,
          display_order INTEGER DEFAULT 0,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_user_experience_user ON user_experience(user_id);
      `);
    },
  },
  {
    id: '009_user_certifications',
    up(d) {
      d.exec(`
        CREATE TABLE IF NOT EXISTS user_certifications (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          issuing_org TEXT NOT NULL,
          issue_date TEXT,
          expiry_date TEXT,
          credential_id TEXT,
          credential_url TEXT,
          display_order INTEGER DEFAULT 0,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_user_certs_user ON user_certifications(user_id);
      `);
    },
  },
  {
    id: '010_user_achievements',
    up(d) {
      d.exec(`
        CREATE TABLE IF NOT EXISTS user_achievements (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          type TEXT,
          title TEXT NOT NULL,
          description TEXT,
          date TEXT,
          organization TEXT,
          url TEXT,
          display_order INTEGER DEFAULT 0,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_user_achievements_user ON user_achievements(user_id);
      `);
    },
  },
  {
    id: '011_email_cover_letter_path',
    up(d) {
      const cols = d.prepare('PRAGMA table_info(email_applications)').all();
      if (!cols.find(c => c.name === 'cover_letter_path')) {
        d.prepare('ALTER TABLE email_applications ADD COLUMN cover_letter_path TEXT').run();
      }
    },
  },
  {
    id: '012_real_job_providers_pipeline',
    up(d) {
      d.exec(`
        -- 1. Shared Real Job Listings
        CREATE TABLE IF NOT EXISTS job_listings (
          id                          TEXT PRIMARY KEY,
          provider                    TEXT NOT NULL,
          provider_job_id             TEXT NOT NULL,
          dedup_key                   TEXT NOT NULL UNIQUE,
          cross_provider_dedup_key    TEXT NOT NULL,
          title                       TEXT NOT NULL,
          company                     TEXT,
          company_logo                TEXT,
          location                    TEXT,
          country                     TEXT,
          candidate_required_location TEXT,
          is_remote                   INTEGER DEFAULT 0,
          work_arrangement            TEXT DEFAULT 'unspecified',
          employment_type             TEXT DEFAULT 'unspecified',
          category                    TEXT,
          salary_min                  REAL,
          salary_max                  REAL,
          salary_currency             TEXT,
          salary_raw                  TEXT,
          description                 TEXT,
          description_is_snippet      INTEGER DEFAULT 0,
          provider_url                TEXT NOT NULL,
          apply_url                   TEXT,
          publication_date            DATETIME,
          source_attribution          TEXT NOT NULL,
          raw_metadata                TEXT,
          first_seen_at               DATETIME DEFAULT CURRENT_TIMESTAMP,
          last_seen_at                DATETIME DEFAULT CURRENT_TIMESTAMP,
          last_sync_at                DATETIME DEFAULT CURRENT_TIMESTAMP,
          status                      TEXT DEFAULT 'active',
          UNIQUE(provider, provider_job_id)
        );

        CREATE INDEX IF NOT EXISTS idx_job_listings_provider     ON job_listings(provider, provider_job_id);
        CREATE INDEX IF NOT EXISTS idx_job_listings_cross_dedup  ON job_listings(cross_provider_dedup_key);
        CREATE INDEX IF NOT EXISTS idx_job_listings_remote       ON job_listings(is_remote, country);
        CREATE INDEX IF NOT EXISTS idx_job_listings_pubdate      ON job_listings(publication_date DESC);
        CREATE INDEX IF NOT EXISTS idx_job_listings_status       ON job_listings(status);

        -- 2. User interactions
        CREATE TABLE IF NOT EXISTS user_job_interactions (
          id             TEXT PRIMARY KEY,
          user_id        TEXT NOT NULL,
          job_listing_id TEXT NOT NULL,
          is_saved       INTEGER DEFAULT 0,
          is_rejected    INTEGER DEFAULT 0,
          match_score    INTEGER DEFAULT NULL,
          score_version  INTEGER DEFAULT 1,
          resume_id      TEXT,
          resume_hash    TEXT,
          match_details  TEXT,
          saved_at       DATETIME,
          rejected_at    DATETIME,
          scored_at      DATETIME,
          notes          TEXT,
          created_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(user_id, job_listing_id),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (job_listing_id) REFERENCES job_listings(id) ON DELETE RESTRICT,
          FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_user_job_user_filter ON user_job_interactions(user_id, is_rejected, is_saved);
        CREATE INDEX IF NOT EXISTS idx_user_job_score_ver   ON user_job_interactions(user_id, score_version, scored_at);
        CREATE INDEX IF NOT EXISTS idx_user_job_listing_id  ON user_job_interactions(job_listing_id);
      `);

      // 3. Extend jobs table safely
      const jobCols = d.prepare('PRAGMA table_info(jobs)').all();
      if (!jobCols.find(c => c.name === 'job_listing_id')) {
        d.prepare('ALTER TABLE jobs ADD COLUMN job_listing_id TEXT REFERENCES job_listings(id) ON DELETE RESTRICT').run();
      }

      d.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_user_listing 
          ON jobs(user_id, job_listing_id) 
          WHERE job_listing_id IS NOT NULL;

        CREATE INDEX IF NOT EXISTS idx_jobs_listing_id ON jobs(job_listing_id);

        -- 4. Sync logs
        CREATE TABLE IF NOT EXISTS job_sync_logs (
          id              TEXT PRIMARY KEY,
          provider        TEXT NOT NULL,
          sync_type       TEXT NOT NULL,
          status          TEXT NOT NULL,
          items_fetched   INTEGER DEFAULT 0,
          items_inserted  INTEGER DEFAULT 0,
          items_updated   INTEGER DEFAULT 0,
          error_message   TEXT,
          started_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
          completed_at    DATETIME,
          duration_ms     INTEGER
        );

        CREATE INDEX IF NOT EXISTS idx_sync_logs_provider ON job_sync_logs(provider, started_at DESC);

        -- 5. Daily quotas
        CREATE TABLE IF NOT EXISTS provider_daily_quotas (
          provider      TEXT NOT NULL,
          quota_date    TEXT NOT NULL,
          call_count    INTEGER DEFAULT 0,
          daily_limit   INTEGER DEFAULT 250,
          last_call_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (provider, quota_date)
        );

        -- 6. Query cache
        CREATE TABLE IF NOT EXISTS provider_query_cache (
          id            TEXT PRIMARY KEY,
          provider      TEXT NOT NULL,
          query_hash    TEXT NOT NULL UNIQUE,
          query_params  TEXT NOT NULL,
          result_count  INTEGER DEFAULT 0,
          job_ids       TEXT NOT NULL,
          created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
          expires_at    DATETIME NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_query_cache_lookup ON provider_query_cache(provider, query_hash, expires_at);

        -- 7. Data migration: rename discovered_jobs status 'applied' -> 'sent_to_matcher'
        UPDATE discovered_jobs SET status = 'sent_to_matcher' WHERE status = 'applied';

        -- 8. Data migration: label legacy AI rows in jobs
        UPDATE jobs SET source = 'legacy_ai_suggestion' WHERE source IN ('discovery', 'ai_discovery');
      `);
    },
  },
  {
    id: '013_linkedin_and_feature_events',
    up(d) {
      d.exec(`
        -- Phase-2 shared telemetry table for ML feedback loop
        CREATE TABLE IF NOT EXISTS feature_events (
          id           TEXT PRIMARY KEY,
          user_id      TEXT NOT NULL,
          feature      TEXT NOT NULL,
          event_type   TEXT NOT NULL,
          entity_id    TEXT,
          payload_json TEXT,
          created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_feature_events_user_feat
          ON feature_events(user_id, feature, created_at DESC);

        CREATE INDEX IF NOT EXISTS idx_feature_events_entity
          ON feature_events(user_id, entity_id, created_at DESC);

        -- LinkedIn Profile Optimizer reviews
        CREATE TABLE IF NOT EXISTS linkedin_reviews (
          id          TEXT PRIMARY KEY,
          user_id     TEXT NOT NULL,
          target_role TEXT,
          input_json  TEXT NOT NULL,
          result_json TEXT NOT NULL,
          created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_linkedin_reviews_user
          ON linkedin_reviews(user_id, created_at DESC);
      `);
    },
  },
  {
    id: '014_placement_tracker',
    up(d) {
      d.exec(`
        -- Campus Placement Tracker drives
        CREATE TABLE IF NOT EXISTS placement_drives (
          id                    TEXT PRIMARY KEY,
          user_id               TEXT NOT NULL,
          company               TEXT NOT NULL,
          role                  TEXT NOT NULL,
          drive_date            TEXT,
          registration_deadline TEXT,
          ctc_lpa               REAL,
          location              TEXT,
          mode                  TEXT,
          eligibility_text      TEXT,
          min_cgpa              REAL,
          max_backlogs          INTEGER,
          allowed_branches      TEXT DEFAULT '[]',
          batch_year            TEXT,
          rounds_json           TEXT DEFAULT '[]',
          status                TEXT NOT NULL DEFAULT 'interested'
                                CHECK(status IN ('interested','registered','shortlisted','in_process','offered','rejected','skipped')),
          notes                 TEXT,
          link                  TEXT,
          created_at            DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at            DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_placement_drives_user_status
          ON placement_drives(user_id, status);

        CREATE INDEX IF NOT EXISTS idx_placement_drives_dates
          ON placement_drives(user_id, drive_date, registration_deadline);

        -- Deduplication log for daily placement deadline/drive reminders
        CREATE TABLE IF NOT EXISTS placement_reminders (
          id            TEXT PRIMARY KEY,
          user_id       TEXT NOT NULL,
          drive_id      TEXT NOT NULL,
          reminder_type TEXT NOT NULL CHECK(reminder_type IN ('registration_deadline','drive_date')),
          target_at     TEXT NOT NULL,
          created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(drive_id, reminder_type, target_at),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (drive_id) REFERENCES placement_drives(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_placement_reminders_drive
          ON placement_reminders(drive_id, reminder_type);
      `);
    },
  },
  {
    id: '015_interview_coach',
    up(d) {
      d.exec(`
        -- Interview Prep Coach sessions
        CREATE TABLE IF NOT EXISTS interview_sessions (
          id              TEXT PRIMARY KEY,
          user_id         TEXT NOT NULL,
          role            TEXT NOT NULL,
          level           TEXT NOT NULL DEFAULT 'fresher' CHECK(level IN ('fresher','junior','mid')),
          job_description TEXT,
          focus_json      TEXT NOT NULL DEFAULT '[]',
          questions_json  TEXT NOT NULL DEFAULT '[]',
          summary_json    TEXT,
          status          TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress','completed')),
          created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
          completed_at    DATETIME,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_interview_sessions_user
          ON interview_sessions(user_id, created_at DESC);

        -- Interview Prep Coach per-question answers & feedback
        CREATE TABLE IF NOT EXISTS interview_answers (
          id            TEXT PRIMARY KEY,
          session_id    TEXT NOT NULL,
          user_id       TEXT NOT NULL,
          question_id   TEXT NOT NULL,
          category      TEXT NOT NULL,
          question_text TEXT NOT NULL,
          answer_text   TEXT,
          skipped       INTEGER NOT NULL DEFAULT 0,
          score         REAL,
          feedback_json TEXT,
          created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(session_id, question_id),
          FOREIGN KEY (session_id) REFERENCES interview_sessions(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_interview_answers_session
          ON interview_answers(session_id, question_id);
      `);
    },
  },
  {
    id: '016_interview_answer_views',
    up(d) {
      d.exec(`
        -- Tracks questions where the candidate clicked Show Answer before submitting
        CREATE TABLE IF NOT EXISTS interview_answer_views (
          id          TEXT PRIMARY KEY,
          session_id  TEXT NOT NULL,
          user_id     TEXT NOT NULL,
          question_id TEXT NOT NULL,
          viewed_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(session_id, question_id),
          FOREIGN KEY (session_id) REFERENCES interview_sessions(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_interview_answer_views_session
          ON interview_answer_views(session_id, question_id);
      `);
    },
  },
];

/**
 * Prunes backup files in the given directory by keeping only the most recent N files.
 * Deletes older .db files along with any accompanying -shm or -wal files.
 *
 * @param {string} dir Directory containing backups
 * @param {number} [keepN=5] Number of latest backups to retain
 */
function pruneBackups(dir, keepN = 5) {
  try {
    if (!fs.existsSync(dir)) return;
    const files = fs.readdirSync(dir)
      .filter(f => f.startsWith('jobai-') && f.endsWith('.db'))
      .map(f => {
        const full = path.join(dir, f);
        try {
          return { name: f, full, mtimeMs: fs.statSync(full).mtimeMs };
        } catch (_) {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs); // newest first

    if (files.length > keepN) {
      const toDelete = files.slice(keepN);
      for (const item of toDelete) {
        try {
          fs.unlinkSync(item.full);
          if (fs.existsSync(item.full + '-shm')) fs.unlinkSync(item.full + '-shm');
          if (fs.existsSync(item.full + '-wal')) fs.unlinkSync(item.full + '-wal');
          console.log(`[DB] Pruned old backup (kept last ${keepN}): ${item.name}`);
        } catch (err) {
          console.warn(`[DB] Failed to prune backup ${item.name}: ${err.message}`);
        }
      }
    }
  } catch (err) {
    console.warn(`[DB] Backup pruning error: ${err.message}`);
  }
}

function runMigrations(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const applied = new Set(
    database.prepare('SELECT id FROM schema_migrations').all().map(r => r.id)
  );

  const pending = MIGRATIONS.filter(m => !applied.has(m.id));
  if (pending.length === 0) {
    console.log('[DB] All migrations up to date (0 pending).');
    return;
  }

  console.log(`[DB] ${pending.length} pending migration(s) detected. Taking pre-migration backup...`);

  // 1. Finish backup before any transaction starts
  const resolvedDbPath = database.name || DB_PATH;
  const backupDir = process.env.DB_BACKUP_PATH || path.join(path.dirname(resolvedDbPath), 'backups');
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });

  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const backupDest = path.join(backupDir, `jobai-pre-migration-${ts}.db`);

  // Flush WAL to disk first, then copy
  database.pragma('wal_checkpoint(TRUNCATE)');
  fs.copyFileSync(resolvedDbPath, backupDest);

  // Verify backup integrity with quick_check before running any DDL
  const checkDb = new Database(backupDest, { readonly: true });
  const checkRow = checkDb.prepare('PRAGMA quick_check(1)').get();
  checkDb.close();

  if (!checkRow || Object.values(checkRow)[0] !== 'ok') {
    throw new Error(`[DB] Pre-migration backup integrity check failed: ${backupDest}`);
  }
  console.log(`[DB] Pre-migration backup verified healthy: ${backupDest}`);

  // Prune backups by keeping the last N (not by age)
  pruneBackups(backupDir, parseInt(process.env.DB_BACKUP_KEEP_N, 10) || 5);

  // 2. Run each migration inside an atomic transaction (no nested BEGIN)
  const insert = database.prepare('INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES (?, CURRENT_TIMESTAMP)');

  for (const m of pending) {
    const tx = database.transaction(() => {
      m.up(database);
      insert.run(m.id);
    });
    try {
      tx();
      console.log(`  ✅ Migration: ${m.id}`);
    } catch (err) {
      console.error(`  ⚠️  Migration ${m.id} failed: ${err.message}`);
      throw err;
    }
  }
}

// ─── Health check ─────────────────────────────────────────────────────────────

/**
 * Lightweight DB health check — tests read, write lock, and integrity.
 * Returns { ok, tableCount, sizeMB, walMode, message }.
 */
function healthCheck() {
  try {
    const database = getDb();

    const tables = database
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all()
      .map(r => r.name);

    const { page_count } = database.prepare('PRAGMA page_count').get();
    const { page_size }  = database.prepare('PRAGMA page_size').get();
    const { journal_mode } = database.prepare('PRAGMA journal_mode').get();
    const row = database.prepare('PRAGMA quick_check(1)').get();
    const integrityOk = row && Object.values(row)[0] === 'ok';

    // Verify we can acquire a write lock (rolled back immediately)
    database.prepare('BEGIN IMMEDIATE').run();
    database.prepare('ROLLBACK').run();

    return {
      ok: integrityOk,
      tableCount: tables.length,
      sizeMB: ((page_count * page_size) / 1024 / 1024).toFixed(2),
      walMode: journal_mode === 'wal',
      dbPath: DB_PATH,
      message: integrityOk ? 'Database is healthy' : 'Integrity check failed',
    };
  } catch (err) {
    return { ok: false, message: `DB health check failed: ${err.message}` };
  }
}

// ─── Backup ───────────────────────────────────────────────────────────────────

/**
 * Hot backup using SQLite's online backup API.
 * Non-blocking — reads continue during backup.
 *
 * @param {string} [backupDir]
 * @returns {Promise<string>} Absolute path of the backup file.
 */
async function backupDatabase(backupDir) {
  const database = getDb();
  const dir = backupDir || path.join(path.dirname(DB_PATH), 'backups');

  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const ts   = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dest = path.join(dir, `jobai-${ts}.db`);

  await database.backup(dest);

  // Prune backups by keeping the last N (not by age)
  pruneBackups(dir, parseInt(process.env.DB_BACKUP_KEEP_N, 10) || 5);

  console.log(`[DB] Backup written: ${dest}`);
  return dest;
}

// ─── WAL checkpoint ───────────────────────────────────────────────────────────

function checkpointWal() {
  try {
    const result = getDb().pragma('wal_checkpoint(TRUNCATE)');
    console.log('[DB] WAL checkpoint result:', result);
    return result;
  } catch (err) {
    console.error('[DB] WAL checkpoint failed:', err.message);
  }
}

// ─── Maintenance ─────────────────────────────────────────────────────────────

/**
 * Prune stale rows that accumulate in production.
 * Safe to call from a weekly cron.
 */
function runMaintenance() {
  const database = getDb();
  const tx = database.transaction(() => {
    database.prepare(`DELETE FROM email_verification_tokens
      WHERE used = 1 OR expires_at < datetime('now', '-7 days')`).run();

    database.prepare(`DELETE FROM password_reset_tokens
      WHERE used = 1 OR expires_at < datetime('now', '-1 day')`).run();

    database.prepare(`DELETE FROM rate_limits
      WHERE performed_at < datetime('now', '-1 day')`).run();

    database.prepare(`DELETE FROM logs
      WHERE created_at < datetime('now', '-90 days')`).run();

    database.prepare(`DELETE FROM notifications
      WHERE read = 1 AND created_at < datetime('now', '-30 days')`).run();

    // Clean expired / used OTP tokens
    try {
      database.prepare(`DELETE FROM otp_tokens
        WHERE used = 1 OR expires_at < datetime('now', '-1 day')`).run();
    } catch (_) {} // table may not exist on very old DBs
  });

  try {
    tx();
    console.log('[DB] Maintenance complete');
  } catch (err) {
    console.error('[DB] Maintenance failed:', err.message);
  }
}

// ─── Graceful shutdown ────────────────────────────────────────────────────────

function closeDatabase() {
  if (db && db.open) {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
      db.close();
      db = null;
      console.log('[DB] Connection closed gracefully');
    } catch (err) {
      console.error('[DB] Error closing connection:', err.message);
    }
  }
}

// Register signal handlers here — fire even when db.js is imported by scripts
// other than server.js (e.g. migration runners, backup jobs).
process.once('exit',    closeDatabase);
// SIGTERM / SIGINT are also registered in server.js for the HTTP server shutdown
// sequence; these are harmless duplicates that ensure coverage in all contexts.
process.once('SIGTERM', closeDatabase);
process.once('SIGINT',  closeDatabase);

// ─── Exports ──────────────────────────────────────────────────────────────────

module.exports = {
  getDb,
  setupDatabase,
  backupDatabase,
  healthCheck,
  checkpointWal,
  runMaintenance,
  closeDatabase,
};
