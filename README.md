# JobAI — Intelligent Career, Placement & Interview Platform

Full-stack AI career assistant built with **React + Vite**, **Node.js + Express**, **SQLite (`better-sqlite3`)**, and **Google Gemini AI**. Covers profile onboarding, ATS resume tooling, job discovery & matching, cold email outreach, LinkedIn optimization, campus placement tracking, and mock interview coaching.

---

## Key Features

### 1. Authentication, 2FA & Profile Onboarding (`/auth`, `/profile-setup`)
- **Two-Factor Auth**: Signup and signin with password + email OTP verification (`/api/auth/signup-step1`, `/signup-step2`, `/signin-step1`, `/signin-step2`, `/resend-otp`), plus forgot/reset password, email verification links, password change, and account deletion.
- **Candidate Profile (`/api/profile`)**: Structured academic records (Class 10, Class 12, Diploma, UG, PG), technical skills, languages, frameworks, cloud/tools, projects, work experience, certifications, achievements, coding links, and profile completion tracking used across all AI features.

### 2. Resume Suite (`/resume`, `/resume-builder`, `/resume-analyzer`, `/resume-tailor`)
- **Resume Manager (`/api/resume`)**: Upload (`.pdf`, `.docx`, `.txt`), activate, download, and delete resumes with extracted text context.
- **Resume Builder (`/api/resume-builder`)**: Interactive gap check (`/check-questions`) and profile-grounded resume generation with downloadable `.pdf` and `.docx` output.
- **Resume Analyzer (`/api/resume-analyzer`)**: ATS audit grounded in domain knowledge (`atsKnowledge.js`), targeted follow-up questions, actionable review feedback, and one-click improved PDF/DOCX export.
- **Resume Tailor (`/api/resume-tailor`)**: Customizes resume content for a target job description and exports PDF/DOCX.

### 3. Job Discovery, Matching & Eligibility (`/discover`, `/match`, `/eligibility`)
- **Discover Jobs (`/api/jobs/discover`, `/api/jobs/discovered`)**: Aggregates and normalizes postings from **Remotive** and **Adzuna** (`jobProviders/`), runs a scheduled daily Remotive sync (`16:00 Asia/Kolkata`), tracks daily Adzuna quota, and supports apply/reject/restore workflows.
- **Job Matcher (`/api/jobs`)**: Scores job descriptions against your active resume and profile, breaking down matched skills and missing requirements.
- **Eligibility Checker (`/api/eligibility`)**: Interactive multi-step Q&A flow to evaluate eligibility and fit for a target role.

### 4. Applications & Cold Email Outreach (`/applications`, `/email`, `/email-analytics`)
- **Applications (`/api/applications`)**: Paginated tracker (20/page), status counts, AI question-answering assistant (`/answer-question`), Playwright browser automation (`/auto-apply`), logs, and CSV export (`/export`).
- **Email Apply & Email AI (`/api/email`)**: Generates personalized cold emails with selectable personalities plus tailored PDF resume and cover letter attachments; queues and paces outbound SMTP delivery via `nodemailer`; tracks outcomes (`accepted`, `rejected`, `no_response`) and feeds email performance analytics.

### 5. LinkedIn Optimizer (`/linkedin`)
- Upload either a LinkedIn **Save to PDF** export or a `.docx` resume (`/api/linkedin/parse-file`, magic-byte header validation for `%PDF-` / DOCX ZIP up to 5 MB in memory, no raw file retention) or enter sections manually.
- Generates targeted audits and grounded rewrites for Headline, About, Experience, Skills, and Featured sections (`/api/linkedin/analyze`), with review history (`/api/linkedin/history`, `/:id`).

### 6. Campus Placement Tracker (`/placements`)
- **Drive Pipeline (`/api/placements`)**: Track drives across `interested` -> `registered` -> `shortlisted` -> `in_process` -> `offered` / `rejected` / `skipped`, rounds/deadlines, and summary stats (`/stats`).
- **Multimodal Notice Parser (`/api/placements/parse`)**: Extracts structured placement drive details from text or uploaded files (`PNG`, `JPG`, `WEBP`, `PDF`, `DOCX`, `TXT`; up to 5 files, 10 MB each) via Gemini (`generateWithFiles` / `generateText`), supporting multi-drive notices, `DD/MM/YYYY` IST dates, per-field confidence highlights, `"All Branches"` normalization, and duplicate-drive warnings.
- **Deterministic Eligibility Check (`/api/placements/:id/eligibility`)**: Evaluates CGPA/percentage, branch aliases, active backlogs, and graduation year strictly from your saved profile (never guesses metrics or converts percentage to CGPA).
- **48-Hour Deadline & Drive Reminders**: Checks upcoming deadlines/drives within the next 48 hours (`Asia/Kolkata`) on server startup and daily at `09:00 Asia/Kolkata`, creating deduplicated in-app notifications.

### 7. Interview Prep Coach (`/interview`)
- **Role & Profile-Grounded Sessions (`/api/interview/start`)**: Generates 10–12 interview questions across `technical`, `hr`, `behavioral`, and `project` categories calibrated to `fresher`, `junior`, or `mid` levels, using only factual profile/resume context and surfacing warnings if profile/project data is missing.
- **Strict Rubric & Per-User Rate Limiter (`/api/interview/:sessionId/answer`)**: Evaluates answers against a calibrated 0–10 rubric with a per-user limiter (50 AI requests/hour keyed by `req.user.id`) and automatic Gemini fallback models (`gemini-flash-lite-latest`, `gemini-3.1-flash-lite`) on transient `503` overload errors. Returns Strengths, Gaps, Follow-Up Question, and `Your answer, improved` separately from each question's grounded `ideal_answer`.
- **Show Answer Tracking & Side-by-Side Comparison**:
  - `POST /api/interview/:sessionId/view-answer` persists `"answer viewed"` in `interview_answer_views` if **Show Answer** is opened before submitting, excludes viewed answers from category/overall score averages, and records `answer_viewed` in the `answer_submitted` feature event.
  - Drafts are auto-saved in `localStorage` per user, session, and question across refreshes and cleared only on a `200` submit.
  - Sessions can be skipped, paused, resumed at the first unanswered question with restored Useful/Not Useful ratings (`feature_events`), and finished (`POST /api/interview/:sessionId/finish`)—even when all questions are skipped—to view a 7-day prep plan, `"not attempted"` unassisted category indicators, and a full side-by-side **Written Answer vs Ideal Answer** comparison.

### 8. Feedback, Telemetry, Notifications & Ops (`/feedback`, `/limits`, `/settings`)
- **Application Feedback & Learning (`/api/feedback`)**: Collects outcome feedback and runs AI insights analysis.
- **Feature Telemetry (`/api/events`)**: Shared `feature_events` logging (`suggestion_accepted`, `suggestion_rejected`, `analysis_completed`, `drive_status_changed`, `answer_submitted`, `question_skipped`).
- **Notifications & Rate Limits (`/api/notifications`, `/api/limits`)**: In-app notification center and live rate-limit/queue visibility.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| Frontend | React 18, Vite 5, React Router DOM 6, Zustand, Axios, Lucide React |
| Backend | Node.js (>=18), Express 4, SQLite (`better-sqlite3` WAL mode), `node-cron` |
| AI | Google Gemini (`@google/generative-ai` — `generateText` & `generateWithFiles`) |
| Documents & Browser | `pdf-parse`, `pdfkit`, `mammoth`, `docx`, `multer`, `playwright`, `nodemailer`, `sanitize-html` |
| Security & Logging | `helmet`, `cors`, `bcryptjs`, `jsonwebtoken`, `express-rate-limit`, `winston`, `morgan` |

---

## Architecture Overview

```text
JobAI_fixed/
├── backend/
│   ├── src/
│   │   ├── server.js                  # Express app, rate limiters, static/upload guards, crons
│   │   ├── database/
│   │   │   ├── db.js                  # SQLite WAL connection, backup/maintenance & migrations 001..016
│   │   │   ├── migrate.js             # CLI migration runner & status
│   │   │   └── setup.js               # Schema bootstrap & DB health check CLI
│   │   ├── middleware/                # JWT authMiddleware
│   │   ├── routes/                    # auth, profile, resume*, jobs, applications, email,
│   │   │                              # feedback, limits, notifications, eligibility, linkedin,
│   │   │                              # placements, interview, events
│   │   └── services/                  # geminiService, aiService, atsKnowledge, eventLogger,
│   │                                  # otpService, pdfService, resumeService, email*, rateLimitService,
│   │                                  # automationService, placementReminderService, jobProviders/
│   ├── tests/                         # api.test.js, jobProviders.test.js
│   └── .env.example
└── frontend/
    └── src/
        ├── App.jsx                    # Route tree & PrivateRoute onboarding guard
        ├── theme.css                  # Light theme CSS design tokens
        ├── components/                # Layout shell, UI primitives, Toast, Confirm, Loader, Progress
        ├── pages/                     # Feature pages (19 routes)
        ├── services/                  # api.js (Axios + JWT interceptor), endpoints.js
        └── store/                     # authStore.js (Zustand)
```

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js** `>= 18`
- **Google Gemini API Key**

### 1. Backend Setup
```bash
cd backend
cp .env.example .env
npm install
npm run install:browsers   # Playwright Chromium (needed only for browser auto-apply)
```

Edit `backend/.env` and set at minimum:
- `GEMINI_API_KEY=<your-gemini-api-key>`
- `JWT_SECRET=<random-32+-char-hex-string>`

Start the backend (`http://localhost:5000`):
```bash
npm run dev
```

### 2. Frontend Setup
Open a new terminal:
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`. Vite proxies `/api` requests to `http://localhost:5000` (configured in `frontend/vite.config.js`).

---

## Environment Variables (`backend/.env`)

| Variable | Required | Default / Notes |
|---|---|---|
| `PORT` | Optional | `5000` |
| `NODE_ENV` | Optional | `development` or `production` |
| `JWT_SECRET` | **Yes** | Secret used to sign/verify JWT sessions |
| `JWT_EXPIRES_IN` | Optional | `7d` |
| `GEMINI_API_KEY` | **Yes** | Google Gemini API key |
| `GEMINI_MODEL` | Optional | Defaults to `gemini-3.5-flash-lite` |
| `DB_PATH` | Optional | SQLite database file path |
| `DB_BACKUP_PATH` | Optional | Directory for automated backups |
| `DB_BACKUP_KEEP_N` | Optional | Number of retained backups (`5`) |
| `UPLOADS_PATH` | Optional | Directory for user uploads |
| `FRONTEND_URL` | Optional | Allowed CORS origin in production |
| `EMAIL_HOST` | Optional | SMTP host (e.g. `smtp.gmail.com`) |
| `EMAIL_PORT` | Optional | SMTP port (e.g. `587`) |
| `EMAIL_USER` | Optional | SMTP sender address (OTP & cold emails) |
| `EMAIL_PASS` | Optional | SMTP app password |
| `EMAIL_FROM` | Optional | Sender display header |
| `ADZUNA_APP_ID` | Optional | Adzuna Jobs API app ID |
| `ADZUNA_APP_KEY` | Optional | Adzuna Jobs API key |
| `ADZUNA_DAILY_QUOTA_LIMIT` | Optional | Daily Adzuna API request cap |
| `MAX_USERS` | Optional | Max registered accounts cap |
| `AUTH_RATE_LIMIT_MAX` | Optional | Auth route rate limit ceiling |
| `AUTH_RATE_LIMIT_WINDOW_MS` | Optional | Auth rate limit window in ms |

**Frontend (`frontend/.env`):**
- `VITE_API_URL` (Optional): Defaults to `/api` via Vite dev proxy; set explicitly (e.g. `https://api.example.com/api`) when building for separate-origin hosting.

---

## Useful Scripts

### Backend (`cd backend`)
- `npm start` — Run production server (`node src/server.js`)
- `npm run dev` — Run with `nodemon`
- `npm run setup` — Initialize SQLite schema & migrations
- `npm run db:status` / `npm run db:migrate` — Check or apply SQLite migrations (`001`–`016`)
- `npm run db:check` / `npm run db:backup` / `npm run db:maintain` — Health check, backup, and pruning
- `npm test` — Run API and job provider test suites (`tests/api.test.js`, `tests/jobProviders.test.js`)

### Frontend (`cd frontend`)
- `npm run dev` — Start Vite dev server
- `npm run build` — Build production bundle into `frontend/dist`
- `npm run preview` — Preview production build locally

---

## Background Schedules (Backend)
- **Daily `02:00`**: Prune expired verification/reset tokens and old notifications (>30 days)
- **Daily `03:00`**: Non-blocking SQLite hot backup (`backupDatabase()`)
- **Daily `09:00` (`Asia/Kolkata`) + On Startup**: Campus placement 48-hour deadline/drive notifications
- **Daily `16:00` (`Asia/Kolkata`)**: Background Remotive job discovery sync
- **Weekly Sunday**: Old tailored file cleanup (>7 days) and DB maintenance (`04:00`)

---

## Security & Deployment
- JWT authentication (`authMiddleware`) with per-user SQL scoping across routes.
- Upload paths behind authenticated `/uploads` handler with path-traversal protection; LinkedIn parser validates `%PDF-` / DOCX ZIP magic bytes in memory.
- Parameterized SQLite queries via `better-sqlite3`, HTML sanitization via `sanitize-html`, `helmet` security headers, CORS whitelist, and tiered `express-rate-limit` policies (including per-user Interview Coach AI limits).
- Deployment configs included at repo root: `docker-compose.yml`, `ecosystem.config.js` (PM2), `nginx.conf`, `nginx.docker.conf`, and `DEPLOY.md`.

---

Built by Praveen Kumar (`krpraveen2212@gmail.com`)
