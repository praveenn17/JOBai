import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  MessageSquare, Sparkles, History, ArrowLeft, CheckCircle2, SkipForward,
  Flag, ThumbsUp, ThumbsDown, AlertTriangle, RefreshCw, Eye, EyeOff,
  Clock, Award, Lock, ChevronLeft, ChevronRight, FileText, Send,
} from 'lucide-react';
import api from '../services/api';
import { ENDPOINTS, buildUrl } from '../services/endpoints';
import useAuthStore from '../store/authStore';
import {
  Card, Btn, Input, Select, Textarea, Badge, Alert, Empty, SectionTitle, ProgressBar,
} from '../components/UI';
import { useToast } from '../components/Toast';
import Loader from '../components/Loader';
import { AIThinking } from '../components/Progress';

const LEVELS = [
  { value: 'fresher', label: 'Fresher (0-1 yr / Campus)' },
  { value: 'junior', label: 'Junior (1-3 yrs)' },
  { value: 'mid', label: 'Mid-Level (3-6 yrs)' },
];

const FOCUS_OPTIONS = [
  { id: 'technical', label: 'Technical' },
  { id: 'hr', label: 'HR & Fit' },
  { id: 'behavioral', label: 'Behavioral' },
  { id: 'project', label: 'Projects' },
];

const CATEGORY_LABELS = {
  technical: 'Technical',
  hr: 'HR & Fit',
  behavioral: 'Behavioral',
  project: 'Project Deep-Dive',
};

const GENERATING_MESSAGES = [
  'Reading your saved profile and active resume…',
  'Tailoring questions to your role and experience level…',
  'Ground-checking project and skill references…',
  'Preparing evaluation criteria for each question…',
];

const MAX_ANSWER_CHARS = 4000;

function getDraftKey(userId, sessionId, questionId) {
  return `jobai_interview_draft:${userId || 'anon'}:${sessionId}:${questionId}`;
}

function getWarningsKey(sessionId) {
  return `jobai_interview_warnings:${sessionId}`;
}

function readDraft(userId, sessionId, questionId) {
  if (!sessionId || !questionId) return null;
  try {
    return localStorage.getItem(getDraftKey(userId, sessionId, questionId));
  } catch {
    return null;
  }
}

function saveDraft(userId, sessionId, questionId, text) {
  if (!sessionId || !questionId) return;
  try {
    const key = getDraftKey(userId, sessionId, questionId);
    if (text && text.length > 0) {
      localStorage.setItem(key, text);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota / private mode issues
  }
}

function clearDraft(userId, sessionId, questionId) {
  if (!sessionId || !questionId) return;
  try {
    localStorage.removeItem(getDraftKey(userId, sessionId, questionId));
  } catch {
    // Ignore
  }
}

function formatInterviewError(err, context = 'general') {
  const status = err?.response?.status;
  const serverMsg = err?.response?.data?.error || err?.message || '';

  if (status === 429) {
    return 'Rate limit reached: Interview Coach allows up to 50 AI requests per hour. Please wait a short while before trying again — your typed work has been kept.';
  }

  const looksLikeNetworkOrAiDown =
    !err?.response ||
    err?.code === 'ERR_NETWORK' ||
    err?.code === 'ECONNABORTED' ||
    status >= 500 ||
    /fetch failed|network|timeout|ECONNREFUSED|ECONNRESET|ETIMEDOUT|GoogleGenerativeAI|Service Unavailable|high demand/i.test(serverMsg);

  if (status === 502) {
    if (context === 'start') {
      return 'Gemini returned an incomplete response while generating questions. Please try again.';
    }
    if (context === 'finish') {
      return 'Gemini returned an incomplete summary. Your session is still open — please retry Finish.';
    }
    return 'Gemini returned an unexpected response while evaluating your answer. Your typed answer has been kept — please try submitting again.';
  }

  if (looksLikeNetworkOrAiDown) {
    if (context === 'start') {
      return 'Unable to reach the AI service to generate interview questions (network or temporary server issue). Please check your connection and try again.';
    }
    if (context === 'answer') {
      return 'Unable to reach the AI service to evaluate your answer right now. Your typed answer has been kept — please retry in a moment.';
    }
    if (context === 'finish') {
      return 'Unable to reach the AI service to generate your summary right now. Your session remains open — please retry Finish.';
    }
    return 'Unable to connect to the server right now. Please try again in a moment.';
  }

  return serverMsg || 'Something went wrong. Please try again.';
}

function findFirstUnansweredIndex(questions = [], answers = []) {
  if (!Array.isArray(questions) || questions.length === 0) return 0;
  const answerMap = new Map(answers.map((a) => [a.question_id, a]));

  const untouchedIdx = questions.findIndex((q) => {
    const ans = answerMap.get(q.id);
    if (!ans) return true;
    return !ans.skipped && typeof ans.score !== 'number';
  });
  if (untouchedIdx !== -1) return untouchedIdx;

  const firstSkippedIdx = questions.findIndex((q) => answerMap.get(q.id)?.skipped);
  if (firstSkippedIdx !== -1) return firstSkippedIdx;

  return 0;
}

function scoreColor(score) {
  if (typeof score !== 'number') return 'gray';
  if (score >= 7) return 'green';
  if (score >= 4) return 'orange';
  return 'red';
}

function formatDateShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function computeLiveCategoryCounts(questions = [], answers = [], viewedSet = new Set()) {
  const answerMap = new Map(answers.map((a) => [a.question_id, a]));
  const buckets = new Map();

  for (const q of questions) {
    const cat = q.category || 'technical';
    if (!buckets.has(cat)) {
      buckets.set(cat, { category: cat, total: 0, answered: 0, skipped: 0, viewed: 0, countedForAvg: 0, scoreSum: 0 });
    }
    const b = buckets.get(cat);
    b.total += 1;
    const ans = answerMap.get(q.id);
    const isViewed = viewedSet.has(q.id) || Boolean(ans?.answer_viewed);
    if (isViewed) b.viewed += 1;

    if (ans) {
      if (ans.skipped) {
        b.skipped += 1;
      } else if (typeof ans.score === 'number') {
        b.answered += 1;
        if (!isViewed) {
          b.countedForAvg += 1;
          b.scoreSum += ans.score;
        }
      }
    }
  }

  return Array.from(buckets.values()).map((b) => ({
    ...b,
    average_score: b.countedForAvg > 0 ? Math.round((b.scoreSum / b.countedForAvg) * 10) / 10 : null,
  }));
}

// ── Setup Card ───────────────────────────────────────────────────────────────
function SessionSetupView({
  role,
  setRole,
  level,
  setLevel,
  focus,
  onToggleFocus,
  jobDescription,
  setJobDescription,
  starting,
  startError,
  onDismissError,
  onSubmit,
}) {
  return (
    <Card corners padding="28px">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
        <Badge color="orange">Text Practice</Badge>
        <Badge color="gray">Profile & Resume Grounded</Badge>
      </div>
      <h2 style={{
        fontSize: 20, fontWeight: 700, color: 'var(--text-primary)',
        margin: '0 0 6px', fontFamily: 'var(--font-heading)',
      }}>
        Configure Your Mock Interview
      </h2>
      <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: '0 0 22px', lineHeight: 1.55 }}>
        We will generate 10-12 role-specific questions calibrated to your experience level and grounded in your saved profile and active resume.
      </p>

      {startError && (
        <Alert type="error" onClose={onDismissError} style={{ marginBottom: 18 }}>
          {startError}
        </Alert>
      )}

      {starting ? (
        <div style={{ margin: '12px 0' }}>
          <AIThinking messages={GENERATING_MESSAGES} active={starting} />
        </div>
      ) : (
        <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="resp-grid-2">
            <Input
              label="Target Role *"
              placeholder="e.g., Backend Engineer Intern, React Developer"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              disabled={starting}
              required
            />
            <Select
              label="Experience Level"
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              disabled={starting}
            >
              {LEVELS.map((lvl) => (
                <option key={lvl.value} value={lvl.value}>{lvl.label}</option>
              ))}
            </Select>
          </div>

          <div>
            <label style={{
              display: 'block', fontSize: 13, fontWeight: 600,
              color: 'var(--text-secondary)', marginBottom: 8,
            }}>
              Question Focus Categories (select at least one)
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {FOCUS_OPTIONS.map((opt) => {
                const selected = focus.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={starting}
                    onClick={() => onToggleFocus(opt.id)}
                    style={{
                      padding: '8px 16px',
                      borderRadius: 'var(--r-pill)',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: starting ? 'not-allowed' : 'pointer',
                      border: `1px solid ${selected ? 'var(--orange-500)' : 'var(--border-strong)'}`,
                      background: selected ? 'var(--peach-100)' : 'var(--surface)',
                      color: selected ? 'var(--orange-600)' : 'var(--text-secondary)',
                      transition: 'all var(--t-fast)',
                    }}
                  >
                    {selected ? '✓ ' : ''}{opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <Textarea
            label="Job Description (Optional)"
            placeholder="Paste key responsibilities, stack requirements, or notice text to tailor questions even closer to this opening…"
            value={jobDescription}
            onChange={(e) => setJobDescription(e.target.value)}
            disabled={starting}
            style={{ minHeight: 110, fontFamily: 'var(--font-body)' }}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
            <Btn type="submit" loading={starting} disabled={starting || !role.trim()}>
              <Sparkles size={16} />
              Start Mock Interview
            </Btn>
          </div>
        </form>
      )}
    </Card>
  );
}

// ── History List ─────────────────────────────────────────────────────────────
function SessionHistoryList({
  sessions,
  loading,
  error,
  openingSessionId,
  onRetry,
  onOpenSession,
  onStartNew,
}) {
  if (loading) {
    return (
      <Card padding="36px">
        <Loader label="Loading your interview sessions…" />
      </Card>
    );
  }

  if (error) {
    return (
      <Alert type="error">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span>{error}</span>
          <Btn size="xs" variant="secondary" onClick={onRetry}>
            <RefreshCw size={13} /> Retry
          </Btn>
        </div>
      </Alert>
    );
  }

  if (!sessions || sessions.length === 0) {
    return (
      <Empty
        icon={MessageSquare}
        title="No interview sessions yet"
        sub="Start a mock interview tailored to your target role, resume, and projects. Your progress and AI feedback are saved so you can pause and resume anytime."
        action={
          <Btn onClick={onStartNew}>
            <Sparkles size={16} /> Start Your First Session
          </Btn>
        }
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {sessions.map((s) => {
        const isCompleted = s.status === 'completed';
        const isOpening = openingSessionId === s.id;
        return (
          <Card key={s.id} hover padding="18px 22px">
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              gap: 16, flexWrap: 'wrap',
            }}>
              <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                  <h3 style={{
                    margin: 0, fontSize: 16, fontWeight: 700,
                    color: 'var(--text-primary)', fontFamily: 'var(--font-heading)',
                  }}>
                    {s.role}
                  </h3>
                  <Badge color={isCompleted ? 'green' : 'orange'}>
                    {isCompleted ? 'Completed' : 'In Progress'}
                  </Badge>
                  <Badge color="gray">{s.level}</Badge>
                </div>

                <div style={{
                  display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
                  fontSize: 13, color: 'var(--text-secondary)',
                }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <CheckCircle2 size={14} color="var(--green)" />
                    {s.answered_count} answered / {s.total_questions} total
                    {s.skipped_count > 0 ? ` (${s.skipped_count} skipped)` : ''}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Award size={14} color="var(--orange-500)" />
                    Avg: {s.overall_average !== null && s.overall_average !== undefined
                      ? `${s.overall_average}/10`
                      : 'Not attempted'}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Clock size={14} color="var(--text-tertiary)" />
                    {formatDateShort(s.created_at)}
                  </span>
                </div>
              </div>

              <div style={{ flexShrink: 0 }}>
                <Btn
                  variant={isCompleted ? 'secondary' : 'primary'}
                  size="sm"
                  loading={isOpening}
                  disabled={Boolean(openingSessionId)}
                  onClick={() => onOpenSession(s.id)}
                >
                  {isCompleted ? 'View Report' : 'Resume Session'}
                </Btn>
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

// ── Completed Summary Report ─────────────────────────────────────────────────
function SessionSummaryReport({ summary, questions = [], answers = [], viewedQuestionIds = new Set() }) {
  const [showAllAnswers, setShowAllAnswers] = useState(true);

  if (!summary) return null;

  const categories = Array.isArray(summary.by_category) ? summary.by_category : [];
  const weaknesses = Array.isArray(summary.top_weaknesses) ? summary.top_weaknesses : [];
  const plan = Array.isArray(summary.seven_day_plan) ? summary.seven_day_plan : [];
  const answerByQId = new Map((answers || []).map((a) => [a.question_id, a]));

  return (
    <Card corners glow padding="24px" style={{ marginBottom: 20 }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 16, flexWrap: 'wrap', marginBottom: 20,
      }}>
        <div>
          <Badge color="green">Session Complete</Badge>
          <h2 style={{
            margin: '8px 0 4px', fontSize: 20, fontWeight: 800,
            color: 'var(--text-primary)', fontFamily: 'var(--font-heading)',
          }}>
            Interview Readiness Summary
          </h2>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
            {summary.answered_count} answered · {summary.skipped_count} skipped · {summary.total_questions} total questions
          </p>
        </div>

        <div style={{
          padding: '12px 20px',
          borderRadius: 'var(--r-md)',
          background: 'var(--surface)',
          border: '1px solid var(--border-strong)',
          textAlign: 'center',
          minWidth: 130,
        }}>
          <div style={{
            fontSize: 11, fontWeight: 700, textTransform: 'uppercase',
            color: 'var(--text-tertiary)', letterSpacing: '0.04em',
          }}>
            Overall Average
          </div>
          <div style={{
            fontSize: 24, fontWeight: 800, color: 'var(--orange-500)',
            fontFamily: 'var(--font-mono)', lineHeight: 1.2, marginTop: 2,
          }}>
            {summary.overall_average !== null && summary.overall_average !== undefined
              ? `${summary.overall_average}/10`
              : 'Not attempted'}
          </div>
        </div>
      </div>

      {/* Category Breakdown */}
      <h3 style={{
        fontSize: 14, fontWeight: 700, color: 'var(--text-primary)',
        margin: '0 0 10px', textTransform: 'uppercase', letterSpacing: '0.03em',
      }}>
        Category Performance
      </h3>
      <div className="resp-grid-2" style={{ marginBottom: 22 }}>
        {categories.map((cat) => {
          const notAttempted = cat.average_score === null || cat.average_score === undefined;
          return (
            <div key={cat.category} style={{
              padding: '14px 16px',
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--r-sm)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {CATEGORY_LABELS[cat.category] || cat.category}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {cat.answered} answered · {cat.skipped} skipped{cat.viewed > 0 ? ` · ${cat.viewed} answer viewed` : ''} · {cat.total} total
                </div>
              </div>
              <Badge color={notAttempted ? 'gray' : scoreColor(cat.average_score)}>
                {notAttempted ? 'not attempted' : `${cat.average_score}/10`}
              </Badge>
            </div>
          );
        })}
      </div>

      {/* Top Weaknesses */}
      {weaknesses.length > 0 && (
        <div style={{ marginBottom: 22 }}>
          <h3 style={{
            fontSize: 14, fontWeight: 700, color: 'var(--text-primary)',
            margin: '0 0 10px', textTransform: 'uppercase', letterSpacing: '0.03em',
          }}>
            Top Focus Areas to Improve
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {weaknesses.map((w, i) => (
              <div key={i} style={{
                padding: '10px 14px',
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderLeft: '3px solid var(--orange-500)',
                borderRadius: 'var(--r-xs)',
                fontSize: 13.5,
                color: 'var(--text-primary)',
              }}>
                {w}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7-Day Plan */}
      {plan.length > 0 && (
        <div style={{ marginBottom: questions.length > 0 ? 24 : 0 }}>
          <h3 style={{
            fontSize: 14, fontWeight: 700, color: 'var(--text-primary)',
            margin: '0 0 10px', textTransform: 'uppercase', letterSpacing: '0.03em',
          }}>
            7-Day Prep Plan
          </h3>
          <div className="resp-grid-2">
            {plan.map((item, idx) => (
              <div key={idx} style={{
                padding: '14px 16px',
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--r-sm)',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                  <Badge color="orange">{item.day}</Badge>
                  <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                    {item.focus}
                  </span>
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  {(item.tasks || []).map((t, tIdx) => (
                    <li key={tIdx}>{t}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* All Questions — Side-by-Side Written vs Perfect Answers */}
      {questions.length > 0 && (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 20 }}>
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 12, flexWrap: 'wrap', marginBottom: showAllAnswers ? 16 : 0,
          }}>
            <div>
              <h3 style={{
                fontSize: 15, fontWeight: 800, color: 'var(--text-primary)',
                margin: 0, fontFamily: 'var(--font-heading)',
              }}>
                All {questions.length} Questions — Answer Comparison
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                Compare your written answer side-by-side against the ideal answer for every question (including skipped ones).
              </p>
            </div>
            <Btn
              size="sm"
              variant={showAllAnswers ? 'secondary' : 'primary'}
              onClick={() => setShowAllAnswers((v) => !v)}
            >
              {showAllAnswers ? <EyeOff size={14} /> : <Eye size={14} />}
              {showAllAnswers ? 'Hide All Answers' : 'Show All Answers'}
            </Btn>
          </div>

          {showAllAnswers && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {questions.map((q, idx) => {
                const ans = answerByQId.get(q.id);
                const isAnsSkipped = Boolean(ans?.skipped);
                const isEvaluated = Boolean(ans && !ans.skipped && typeof ans.score === 'number');
                const isViewed = viewedQuestionIds.has(q.id) || Boolean(ans?.answer_viewed);
                const questionIdealAnswer = typeof q.ideal_answer === 'string' && q.ideal_answer.trim()
                  ? q.ideal_answer.trim()
                  : null;

                return (
                  <div key={q.id} style={{
                    padding: '16px 18px',
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--r-md)',
                  }}>
                    <div style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      gap: 10, flexWrap: 'wrap', marginBottom: 8,
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <Badge color="orange">Q{idx + 1}</Badge>
                        <Badge color="purple">{CATEGORY_LABELS[q.category] || q.category}</Badge>
                        {isViewed && <Badge color="yellow">Answer Viewed (Excluded from Avg)</Badge>}
                      </div>
                      {isEvaluated ? (
                        <Badge color={scoreColor(ans.score)}>Score: {ans.score} / 10</Badge>
                      ) : isAnsSkipped ? (
                        <Badge color="yellow">Skipped</Badge>
                      ) : isViewed ? (
                        <Badge color="purple">Answer Viewed</Badge>
                      ) : (
                        <Badge color="gray">Not Attempted</Badge>
                      )}
                    </div>

                    <div style={{
                      fontSize: 15, fontWeight: 700, color: 'var(--text-primary)',
                      marginBottom: 12, lineHeight: 1.45, fontFamily: 'var(--font-heading)',
                    }}>
                      {q.question}
                    </div>

                    <AnswerComparisonGrid
                      userAnswerText={ans?.answer_text || ''}
                      isSkipped={isAnsSkipped}
                      idealAnswerText={questionIdealAnswer}
                      emptyLabel={isViewed ? 'No answer submitted (answer viewed).' : 'Not attempted.'}
                    />

                    {isEvaluated && ans?.feedback?.improved_answer && (
                      <div style={{
                        marginTop: 12,
                        padding: '12px 14px',
                        background: 'var(--surface-alt)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--r-sm)',
                      }}>
                        <div style={{
                          fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)',
                          marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.03em',
                        }}>
                          Your answer, improved
                        </div>
                        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-primary)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                          {ans.feedback.improved_answer}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

// ── Side-by-Side Answer Comparison Box ─────────────────────────────────────
function AnswerComparisonGrid({ userAnswerText, isSkipped, idealAnswerText, emptyLabel = 'Not answered.' }) {
  const hasIdeal = typeof idealAnswerText === 'string' && idealAnswerText.trim().length > 0;

  return (
    <div className="resp-grid-2">
      <div style={{
        padding: '14px 16px',
        background: 'var(--cream)',
        border: '1px solid var(--border-strong)',
        borderRadius: 'var(--r-sm)',
      }}>
        <div style={{
          fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)',
          textTransform: 'uppercase', marginBottom: 6, letterSpacing: '0.03em',
        }}>
          Your Written Answer
        </div>
        {isSkipped ? (
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
            You skipped this question.
          </p>
        ) : userAnswerText && userAnswerText.trim() ? (
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-primary)', lineHeight: 1.65, whiteSpace: 'pre-wrap' }}>
            {userAnswerText}
          </p>
        ) : (
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
            {emptyLabel}
          </p>
        )}
      </div>

      <div style={{
        padding: '14px 16px',
        background: 'var(--surface-alt)',
        border: '1px solid var(--peach-200)',
        borderLeft: '3px solid var(--orange-500)',
        borderRadius: 'var(--r-sm)',
      }}>
        <div style={{
          fontSize: 12, fontWeight: 700, color: 'var(--orange-600)',
          textTransform: 'uppercase', marginBottom: 6, letterSpacing: '0.03em',
        }}>
          Ideal Answer
        </div>
        {hasIdeal ? (
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-primary)', lineHeight: 1.65, whiteSpace: 'pre-wrap' }}>
            {idealAnswerText}
          </p>
        ) : (
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
            Ideal answer is not available for this session.
          </p>
        )}
      </div>
    </div>
  );
}

// ── Evaluated Feedback Panel ─────────────────────────────────────────────────
function QuestionFeedbackPanel({ answer, idealAnswerText }) {
  if (!answer || answer.skipped || !answer.feedback) return null;
  const fb = answer.feedback;
  const hasIdeal = typeof idealAnswerText === 'string' && idealAnswerText.trim().length > 0;

  return (
    <Card accent padding="22px" style={{ marginTop: 18 }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 12, flexWrap: 'wrap', marginBottom: 14,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h3 style={{
            margin: 0, fontSize: 17, fontWeight: 700,
            color: 'var(--text-primary)', fontFamily: 'var(--font-heading)',
          }}>
            AI Coach Evaluation
          </h3>
          {answer.answer_viewed && (
            <Badge color="yellow">Answer Viewed · Excluded from Avg</Badge>
          )}
        </div>
        <Badge color={scoreColor(answer.score)}>
          Score: {answer.score} / 10
        </Badge>
      </div>

      <div className="resp-grid-2" style={{ marginBottom: 16 }}>
        <div style={{
          padding: '14px 16px',
          background: 'var(--green-bg)',
          border: '1px solid var(--green-border)',
          borderRadius: 'var(--r-sm)',
        }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--green)', marginBottom: 6, textTransform: 'uppercase' }}>
            Strengths
          </div>
          {fb.strengths?.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: 'var(--text-primary)', lineHeight: 1.55 }}>
              {fb.strengths.map((s, i) => <li key={i}>{s}</li>)}
            </ul>
          ) : (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>No key strengths highlighted for this attempt.</p>
          )}
        </div>

        <div style={{
          padding: '14px 16px',
          background: 'var(--yellow-bg)',
          border: '1px solid var(--yellow-border)',
          borderRadius: 'var(--r-sm)',
        }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--yellow)', marginBottom: 6, textTransform: 'uppercase' }}>
            Gaps to Address
          </div>
          {fb.gaps?.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: 'var(--text-primary)', lineHeight: 1.55 }}>
              {fb.gaps.map((g, i) => <li key={i}>{g}</li>)}
            </ul>
          ) : (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>No major gaps noted.</p>
          )}
        </div>
      </div>

      <div style={{ marginBottom: fb.improved_answer || fb.follow_up_question ? 14 : 0 }}>
        <AnswerComparisonGrid
          userAnswerText={answer.answer_text}
          isSkipped={false}
          idealAnswerText={hasIdeal ? idealAnswerText : null}
        />
      </div>

      {fb.improved_answer && (
        <div style={{
          padding: '14px 16px',
          background: 'var(--surface-alt)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--r-sm)',
          marginBottom: fb.follow_up_question ? 12 : 0,
        }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6, textTransform: 'uppercase' }}>
            Your answer, improved
          </div>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-primary)', lineHeight: 1.65, whiteSpace: 'pre-wrap' }}>
            {fb.improved_answer}
          </p>
        </div>
      )}

      {fb.follow_up_question && (
        <div style={{
          padding: '12px 16px',
          background: 'var(--info-bg)',
          border: '1px solid var(--info-border)',
          borderRadius: 'var(--r-sm)',
          fontSize: 13.5,
          color: 'var(--text-primary)',
        }}>
          <strong style={{ color: 'var(--info)' }}>Likely Follow-Up Question: </strong>
          {fb.follow_up_question}
        </div>
      )}
    </Card>
  );
}

// ── Main Page Component ──────────────────────────────────────────────────────
export default function InterviewCoach() {
  const { user } = useAuthStore();
  const userId = user?.id || 'anon';
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const sessionParamId = searchParams.get('session');

  // Landing mode & setup state
  const [tab, setTab] = useState('setup'); // 'setup' | 'history'
  const [role, setRole] = useState('');
  const [level, setLevel] = useState('fresher');
  const [focus, setFocus] = useState(['technical', 'hr', 'behavioral', 'project']);
  const [jobDescription, setJobDescription] = useState('');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');

  // History list state
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState('');
  const [openingSessionId, setOpeningSessionId] = useState('');

  // Active session state
  const [activeSession, setActiveSession] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionLoadError, setSessionLoadError] = useState('');
  const [sessionWarnings, setSessionWarnings] = useState([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [showGoodHint, setShowGoodHint] = useState(false);
  const [showIdealAnswer, setShowIdealAnswer] = useState(false);

  // Answer / action state
  const [draftText, setDraftText] = useState('');
  const [actionError, setActionError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [viewingAnswer, setViewingAnswer] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);

  const anyActionBusy = submitting || skipping || finishing || viewingAnswer;

  const fetchSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsError('');
    try {
      const res = await api.get(ENDPOINTS.interview.sessions);
      setSessions(res.data?.sessions || []);
    } catch (err) {
      setSessionsError(formatInterviewError(err, 'general'));
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  const loadSessionById = useCallback(async (id) => {
    if (!id) return;
    setSessionLoading(true);
    setSessionLoadError('');
    setActionError('');
    setOpeningSessionId(id);
    try {
      const res = await api.get(buildUrl(ENDPOINTS.interview.get, { id }));
      const sess = res.data?.session;
      if (!sess) {
        setSessionLoadError('Interview session was not found.');
        setActiveSession(null);
        return;
      }

      setActiveSession(sess);
      const nextIdx = sess.status === 'completed'
        ? 0
        : findFirstUnansweredIndex(sess.questions, sess.answers);
      setCurrentIdx(nextIdx);
      setShowGoodHint(false);

      // Restore any /start warnings saved for this session during the browser session
      try {
        const storedWarnings = sessionStorage.getItem(getWarningsKey(sess.id));
        setSessionWarnings(storedWarnings ? JSON.parse(storedWarnings) : []);
      } catch {
        setSessionWarnings([]);
      }
    } catch (err) {
      setSessionLoadError(formatInterviewError(err, 'general'));
      setActiveSession(null);
    } finally {
      setSessionLoading(false);
      setOpeningSessionId('');
    }
  }, []);

  // Load session when URL has ?session=<id> (including browser refresh)
  useEffect(() => {
    if (sessionParamId) {
      if (activeSession?.id !== sessionParamId) {
        loadSessionById(sessionParamId);
      }
    } else {
      setActiveSession(null);
      setSessionLoadError('');
      setSessionWarnings([]);
      setActionError('');
    }
  }, [sessionParamId, activeSession?.id, loadSessionById]);

  const questions = activeSession?.questions || [];
  const currentQuestion = questions[currentIdx] || null;
  const answerMap = useMemo(() => {
    const map = new Map();
    for (const a of activeSession?.answers || []) {
      map.set(a.question_id, a);
    }
    return map;
  }, [activeSession?.answers]);

  const currentAnswer = currentQuestion ? answerMap.get(currentQuestion.id) || null : null;
  const isCompleted = activeSession?.status === 'completed';

  const viewedQuestionIds = useMemo(() => {
    const ids = new Set(activeSession?.viewed_question_ids || []);
    for (const a of activeSession?.answers || []) {
      if (a.answer_viewed) ids.add(a.question_id);
    }
    return ids;
  }, [activeSession?.viewed_question_ids, activeSession?.answers]);

  // Restore draft from localStorage on session load, refresh, or question switch
  useEffect(() => {
    if (!activeSession?.id || !currentQuestion?.id) {
      setDraftText('');
      return;
    }
    if (activeSession.status === 'completed') {
      setDraftText(currentAnswer?.answer_text || '');
      return;
    }
    const saved = readDraft(userId, activeSession.id, currentQuestion.id);
    if (saved !== null) {
      setDraftText(saved);
    } else {
      setDraftText(currentAnswer?.answer_text || '');
    }
    setActionError('');
    setShowGoodHint(false);
    setShowIdealAnswer(false);
  }, [userId, activeSession?.id, activeSession?.status, currentQuestion?.id, currentAnswer?.answer_text]);

  const liveStats = useMemo(() => {
    const byCat = computeLiveCategoryCounts(questions, activeSession?.answers || [], viewedQuestionIds);
    const answeredCount = byCat.reduce((sum, c) => sum + c.answered, 0);
    const skippedCount = byCat.reduce((sum, c) => sum + c.skipped, 0);
    const viewedCount = byCat.reduce((sum, c) => sum + c.viewed, 0);
    return { byCat, answeredCount, skippedCount, viewedCount };
  }, [questions, activeSession?.answers, viewedQuestionIds]);

  const handleToggleShowAnswer = async () => {
    if (!activeSession || !currentQuestion || anyActionBusy) return;
    if (showIdealAnswer) {
      setShowIdealAnswer(false);
      return;
    }

    const alreadyEvaluated = Boolean(
      currentAnswer && !currentAnswer.skipped && typeof currentAnswer.score === 'number'
    );

    if (!isCompleted && !alreadyEvaluated && !viewedQuestionIds.has(currentQuestion.id)) {
      setViewingAnswer(true);
      setActionError('');
      try {
        const res = await api.post(
          buildUrl(ENDPOINTS.interview.viewAnswer, { sessionId: activeSession.id }),
          { question_id: currentQuestion.id }
        );
        if (res.data?.answer_viewed) {
          setActiveSession((prev) => {
            if (!prev) return prev;
            const existing = new Set(prev.viewed_question_ids || []);
            existing.add(currentQuestion.id);
            return { ...prev, viewed_question_ids: [...existing] };
          });
          fetchSessions();
        }
      } catch (err) {
        setActionError(formatInterviewError(err, 'general'));
        setViewingAnswer(false);
        return;
      } finally {
        setViewingAnswer(false);
      }
    }

    setShowIdealAnswer(true);
  };

  const handleToggleFocus = (id) => {
    setFocus((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev; // Keep at least 1 focus selected
        return prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  };

  const handleStartSubmit = async (e) => {
    e.preventDefault();
    if (starting) return;
    const trimmedRole = role.trim();
    if (!trimmedRole) {
      setStartError('Please enter a target role before starting.');
      return;
    }

    setStarting(true);
    setStartError('');
    try {
      const res = await api.post(ENDPOINTS.interview.start, {
        role: trimmedRole,
        level,
        focus,
        job_description: jobDescription.trim() || undefined,
      });

      const created = res.data?.session;
      const warnings = Array.isArray(res.data?.warnings) ? res.data.warnings : [];
      if (!created?.id) {
        setStartError('Unexpected response while starting your interview. Please try again.');
        return;
      }

      try {
        if (warnings.length > 0) {
          sessionStorage.setItem(getWarningsKey(created.id), JSON.stringify(warnings));
        } else {
          sessionStorage.removeItem(getWarningsKey(created.id));
        }
      } catch {
        // Ignore sessionStorage errors
      }

      setActiveSession(created);
      setSessionWarnings(warnings);
      setCurrentIdx(0);
      setDraftText('');
      setActionError('');
      setSearchParams({ session: created.id });
      fetchSessions();
      toast.success('Mock interview ready!');
    } catch (err) {
      setStartError(formatInterviewError(err, 'start'));
    } finally {
      setStarting(false);
    }
  };

  const handleDraftChange = (e) => {
    if (isCompleted || anyActionBusy) return;
    const nextVal = e.target.value;
    setDraftText(nextVal);
    if (activeSession?.id && currentQuestion?.id) {
      saveDraft(userId, activeSession.id, currentQuestion.id, nextVal);
    }
  };

  const handleAnswerSubmit = async () => {
    if (!activeSession || !currentQuestion || isCompleted || anyActionBusy) return;
    const trimmed = draftText.trim();
    if (!trimmed) {
      setActionError('Please write an answer before submitting, or choose Skip Question.');
      return;
    }

    setSubmitting(true);
    setActionError('');
    try {
      const res = await api.post(
        buildUrl(ENDPOINTS.interview.answer, { sessionId: activeSession.id }),
        {
          question_id: currentQuestion.id,
          answer: trimmed,
        }
      );
      const savedAnswer = res.data?.answer;
      if (savedAnswer) {
        setActiveSession((prev) => {
          if (!prev) return prev;
          const others = (prev.answers || []).filter((a) => a.question_id !== savedAnswer.question_id);
          return { ...prev, answers: [...others, savedAnswer] };
        });
      }
      clearDraft(userId, activeSession.id, currentQuestion.id);
      fetchSessions();
      toast.success(`Answer scored: ${savedAnswer?.score ?? 0}/10`);
    } catch (err) {
      // Keep draftText & localStorage draft intact on ANY failure (429, 500, 502, network)
      setActionError(formatInterviewError(err, 'answer'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkipQuestion = async () => {
    if (!activeSession || !currentQuestion || isCompleted || anyActionBusy) return;

    setSkipping(true);
    setActionError('');
    try {
      await api.post(
        buildUrl(ENDPOINTS.interview.skip, { sessionId: activeSession.id }),
        { question_id: currentQuestion.id }
      );

      const skippedRecord = {
        question_id: currentQuestion.id,
        category: currentQuestion.category,
        answer_text: null,
        skipped: true,
        score: null,
        feedback: null,
        updated_at: new Date().toISOString(),
      };

      const updatedAnswers = [
        ...(activeSession.answers || []).filter((a) => a.question_id !== currentQuestion.id),
        skippedRecord,
      ];

      setActiveSession((prev) => (prev ? { ...prev, answers: updatedAnswers } : prev));
      fetchSessions();
      toast.info('Question skipped. You can return to answer it later.');

      // Move to the next unanswered question if one exists
      const nextIdx = findFirstUnansweredIndex(questions, updatedAnswers);
      if (nextIdx !== currentIdx) {
        setCurrentIdx(nextIdx);
      } else if (currentIdx < questions.length - 1) {
        setCurrentIdx(currentIdx + 1);
      }
    } catch (err) {
      setActionError(formatInterviewError(err, 'general'));
    } finally {
      setSkipping(false);
    }
  };

  const handleFinishSession = async () => {
    if (!activeSession || isCompleted || anyActionBusy) return;

    if (liveStats.answeredCount === 0 && liveStats.skippedCount === 0 && liveStats.viewedCount === 0) {
      setActionError('Answer, skip, or view at least one question before finishing the session.');
      return;
    }

    setFinishing(true);
    setActionError('');
    try {
      const res = await api.post(
        buildUrl(ENDPOINTS.interview.finish, { sessionId: activeSession.id }),
        {}
      );
      const summary = res.data?.summary;
      setActiveSession((prev) =>
        prev
          ? {
              ...prev,
              status: 'completed',
              summary: summary || prev.summary,
              completed_at: new Date().toISOString(),
            }
          : prev
      );
      fetchSessions();
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      toast.success('Interview completed! All answers & your 7-day prep plan are ready.');
    } catch (err) {
      setActionError(formatInterviewError(err, 'finish'));
    } finally {
      setFinishing(false);
    }
  };

  const handleRateQuestion = async (useful) => {
    if (!activeSession || !currentQuestion || isCompleted || ratingBusy) return;
    const nextValue = useful ? 'accepted' : 'rejected';
    const eventType = useful ? 'suggestion_accepted' : 'suggestion_rejected';

    setRatingBusy(true);
    try {
      await api.post(ENDPOINTS.events.log, {
        feature: 'interview',
        event_type: eventType,
        entity_id: currentQuestion.id,
        payload: {
          session_id: activeSession.id,
          category: currentQuestion.category,
        },
      });
      setActiveSession((prev) =>
        prev
          ? {
              ...prev,
              ratings: { ...(prev.ratings || {}), [currentQuestion.id]: nextValue },
            }
          : prev
      );
      toast.success(useful ? 'Marked question as useful.' : 'Feedback recorded.');
    } catch (err) {
      toast.error(formatInterviewError(err, 'general'));
    } finally {
      setRatingBusy(false);
    }
  };

  const handleBackToLanding = () => {
    setSearchParams({});
    setTab('history');
    fetchSessions();
  };

  const openSessionFromHistory = (id) => {
    setSearchParams({ session: id });
  };

  // ── Session Loading / Error View (e.g., direct ?session= refresh) ──────────
  if (sessionParamId && sessionLoading && !activeSession) {
    return (
      <div style={{ maxWidth: 980, margin: '0 auto' }}>
        <Card padding="48px">
          <Loader label="Loading your interview session…" />
        </Card>
      </div>
    );
  }

  if (sessionParamId && sessionLoadError && !activeSession) {
    return (
      <div style={{ maxWidth: 980, margin: '0 auto' }}>
        <SectionTitle
          title="Interview Prep Coach"
          sub="Could not load the requested session."
          action={
            <Btn variant="secondary" size="sm" onClick={() => setSearchParams({})}>
              <ArrowLeft size={15} /> Back to Setup
            </Btn>
          }
        >
          Interview Prep Coach
        </SectionTitle>
        <Alert type="error">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <span>{sessionLoadError}</span>
            <Btn size="xs" variant="secondary" onClick={() => loadSessionById(sessionParamId)}>
              <RefreshCw size={13} /> Retry
            </Btn>
          </div>
        </Alert>
      </div>
    );
  }

  // ── Active / Completed Session View ────────────────────────────────────────
  if (activeSession) {
    const currentRating = currentQuestion ? activeSession.ratings?.[currentQuestion.id] : null;
    const progressPct = questions.length > 0
      ? Math.round((liveStats.answeredCount / questions.length) * 100)
      : 0;

    return (
      <div style={{ maxWidth: 1020, margin: '0 auto' }}>
        {/* Header Bar */}
        <div className="warm-page-header" style={{ marginBottom: 16 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
              <Btn variant="ghost" size="xs" disabled={anyActionBusy} onClick={handleBackToLanding}>
                <ArrowLeft size={14} /> Sessions
              </Btn>
              <Badge color={isCompleted ? 'green' : 'orange'}>
                {isCompleted ? 'Completed · Read-Only' : 'In Progress'}
              </Badge>
              <Badge color="gray">{activeSession.level}</Badge>
            </div>
            <h1 style={{
              margin: 0, fontSize: 'clamp(1.35rem, 2.2vw, 1.85rem)',
              fontWeight: 800, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)',
            }}>
              {activeSession.role}
            </h1>
          </div>

          <div className="warm-header-actions">
            {!isCompleted && (
              <Btn
                variant="secondary"
                loading={finishing}
                disabled={anyActionBusy}
                onClick={handleFinishSession}
              >
                <Flag size={15} />
                Finish Session
              </Btn>
            )}
          </div>
        </div>

        {/* /start Warnings */}
        {sessionWarnings.length > 0 && (
          <Alert
            type="warning"
            onClose={() => setSessionWarnings([])}
            style={{ marginBottom: 16 }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {sessionWarnings.map((w, idx) => (
                <div key={idx}>{w}</div>
              ))}
            </div>
          </Alert>
        )}

        {/* Completed Read-Only Notice + Summary */}
        {isCompleted && (
          <>
            <Alert type="info" style={{ marginBottom: 16 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Lock size={15} />
                This interview session is completed and read-only. Browse any question below to review your answers and AI feedback.
              </span>
            </Alert>
            <SessionSummaryReport
              summary={activeSession.summary}
              questions={questions}
              answers={activeSession.answers || []}
              viewedQuestionIds={viewedQuestionIds}
            />
          </>
        )}

        {/* Session Progress & Live Category Pills */}
        <Card padding="16px 20px" style={{ marginBottom: 16 }}>
          <ProgressBar
            label={`Progress: ${liveStats.answeredCount} of ${questions.length} answered${liveStats.skippedCount > 0 ? ` (${liveStats.skippedCount} skipped)` : ''}`}
            value={progressPct}
            showValue
            style={{ marginBottom: 12 }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {liveStats.byCat.map((c) => (
              <span key={c.category} style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '4px 11px', borderRadius: 'var(--r-pill)',
                background: 'var(--surface-alt)', border: '1px solid var(--border)',
                fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600,
              }}>
                <span style={{ color: 'var(--text-primary)' }}>
                  {CATEGORY_LABELS[c.category] || c.category}:
                </span>
                <span>
                  {c.answered === 0 || c.average_score === null ? 'not attempted' : `${c.average_score}/10`}
                </span>
              </span>
            ))}
          </div>
        </Card>

        {/* Question Navigator Pills */}
        <div style={{
          display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 18,
        }}>
          {questions.map((q, idx) => {
            const ans = answerMap.get(q.id);
            const isActive = idx === currentIdx;
            const isAnswered = Boolean(ans && !ans.skipped && typeof ans.score === 'number');
            const isSkipped = Boolean(ans?.skipped);
            const isViewed = viewedQuestionIds.has(q.id) || Boolean(ans?.answer_viewed);

            let bg = 'var(--surface)';
            let border = 'var(--border-strong)';
            let color = 'var(--text-secondary)';
            if (isViewed && !isAnswered) {
              bg = 'var(--purple-bg)';
              border = 'var(--purple-border)';
              color = 'var(--purple)';
            } else if (isAnswered) {
              bg = 'var(--green-bg)';
              border = 'var(--green-border)';
              color = 'var(--green)';
            } else if (isSkipped) {
              bg = 'var(--yellow-bg)';
              border = 'var(--yellow-border)';
              color = 'var(--yellow)';
            }
            if (isActive) {
              border = 'var(--orange-500)';
              color = isAnswered ? 'var(--green)' : 'var(--orange-600)';
            }

            return (
              <button
                key={q.id}
                type="button"
                disabled={anyActionBusy}
                onClick={() => setCurrentIdx(idx)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 'var(--r-pill)',
                  border: `${isActive ? '2px' : '1px'} solid ${border}`,
                  background: bg,
                  color,
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: anyActionBusy ? 'not-allowed' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  boxShadow: isActive ? 'var(--shadow-xs)' : 'none',
                }}
              >
                <span>Q{idx + 1}</span>
                {isAnswered && <span>· {ans.score}/10</span>}
                {isViewed && <span>· Answer Viewed</span>}
                {isSkipped && !isViewed && <span>· Skipped</span>}
              </button>
            );
          })}
        </div>

        {/* Current Question & Answer Card */}
        {currentQuestion && (
          <Card corners padding="24px">
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              gap: 12, flexWrap: 'wrap', marginBottom: 14,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Badge color="orange">
                  Question {currentIdx + 1} of {questions.length}
                </Badge>
                <Badge color="purple">
                  {CATEGORY_LABELS[currentQuestion.category] || currentQuestion.category}
                </Badge>
                {currentAnswer?.skipped && <Badge color="yellow">Skipped</Badge>}
                {(viewedQuestionIds.has(currentQuestion.id) || currentAnswer?.answer_viewed) && (
                  <Badge color="purple">Answer Viewed</Badge>
                )}
                {currentRating === 'accepted' && <Badge color="green">Marked Useful</Badge>}
                {currentRating === 'rejected' && <Badge color="gray">Marked Not Useful</Badge>}
              </div>

              {/* Useful / Not Useful ratings */}
              {!isCompleted && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Btn
                    size="xs"
                    variant={currentRating === 'accepted' ? 'success' : 'secondary'}
                    disabled={ratingBusy || anyActionBusy}
                    onClick={() => handleRateQuestion(true)}
                    title="Mark this question as useful"
                  >
                    <ThumbsUp size={13} /> Useful
                  </Btn>
                  <Btn
                    size="xs"
                    variant={currentRating === 'rejected' ? 'danger' : 'secondary'}
                    disabled={ratingBusy || anyActionBusy}
                    onClick={() => handleRateQuestion(false)}
                    title="Mark this question as not useful"
                  >
                    <ThumbsDown size={13} /> Not Useful
                  </Btn>
                </div>
              )}
            </div>

            <h2 style={{
              margin: '0 0 12px', fontSize: 19, fontWeight: 700,
              color: 'var(--text-primary)', fontFamily: 'var(--font-heading)', lineHeight: 1.4,
            }}>
              {currentQuestion.question}
            </h2>

            {currentQuestion.why_asked && (
              <div style={{
                padding: '10px 14px',
                background: 'var(--surface-alt)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--r-sm)',
                fontSize: 13.5,
                color: 'var(--text-secondary)',
                marginBottom: 14,
                lineHeight: 1.5,
              }}>
                <strong style={{ color: 'var(--text-primary)' }}>Why interviewers ask this: </strong>
                {currentQuestion.why_asked}
              </div>
            )}

            <div style={{ marginBottom: 18 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {currentQuestion.what_good_looks_like && (
                  <Btn
                    size="xs"
                    variant="ghost"
                    disabled={anyActionBusy}
                    onClick={() => setShowGoodHint((v) => !v)}
                  >
                    {showGoodHint ? <EyeOff size={13} /> : <Eye size={13} />}
                    {showGoodHint ? 'Hide Evaluation Criteria' : 'Show What a Good Answer Covers'}
                  </Btn>
                )}
                <Btn
                  size="xs"
                  variant={showIdealAnswer ? 'primary' : 'secondary'}
                  loading={viewingAnswer}
                  disabled={anyActionBusy}
                  onClick={handleToggleShowAnswer}
                >
                  {showIdealAnswer ? <EyeOff size={13} /> : <Eye size={13} />}
                  {showIdealAnswer ? 'Hide Answer' : 'Show Answer'}
                </Btn>
              </div>
              {showGoodHint && currentQuestion.what_good_looks_like && (
                <div style={{
                  marginTop: 8,
                  padding: '10px 14px',
                  background: 'var(--info-bg)',
                  border: '1px solid var(--info-border)',
                  borderRadius: 'var(--r-sm)',
                  fontSize: 13,
                  color: 'var(--text-primary)',
                  lineHeight: 1.55,
                }}>
                  {currentQuestion.what_good_looks_like}
                </div>
              )}
              {showIdealAnswer && (
                <div style={{ marginTop: 10 }}>
                  <AnswerComparisonGrid
                    userAnswerText={isCompleted ? (currentAnswer?.answer_text || '') : draftText}
                    isSkipped={Boolean(currentAnswer?.skipped && !(isCompleted ? false : draftText.trim()))}
                    idealAnswerText={currentQuestion.ideal_answer}
                    emptyLabel={isCompleted ? 'Not attempted.' : 'Not written yet.'}
                  />
                </div>
              )}
            </div>

            {actionError && (
              <Alert type="error" onClose={() => setActionError('')} style={{ marginBottom: 16 }}>
                {actionError}
              </Alert>
            )}

            {/* Answer Box or Read-Only View */}
            {isCompleted ? (
              <div style={{
                padding: '14px 16px',
                background: 'var(--cream)',
                border: '1px solid var(--border-strong)',
                borderRadius: 'var(--r-sm)',
              }}>
                <div style={{
                  fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)',
                  textTransform: 'uppercase', marginBottom: 6,
                }}>
                  Your Answer
                </div>
                {currentAnswer?.skipped ? (
                  <p style={{ margin: 0, fontSize: 14, color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
                    You skipped this question.
                  </p>
                ) : currentAnswer?.answer_text ? (
                  <p style={{ margin: 0, fontSize: 14, color: 'var(--text-primary)', lineHeight: 1.65, whiteSpace: 'pre-wrap' }}>
                    {currentAnswer.answer_text}
                  </p>
                ) : (
                  <p style={{ margin: 0, fontSize: 14, color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
                    Not attempted.
                  </p>
                )}
              </div>
            ) : (
              <div>
                <Textarea
                  label={currentAnswer && !currentAnswer.skipped ? 'Revise Your Answer (Optional Re-Submit)' : 'Your Answer'}
                  placeholder="Structure your thoughts clearly (context, steps taken, trade-offs, and specific examples from your experience)…"
                  value={draftText}
                  onChange={handleDraftChange}
                  disabled={anyActionBusy}
                  maxLength={MAX_ANSWER_CHARS}
                  style={{ minHeight: 155, fontFamily: 'var(--font-body)', fontSize: 14 }}
                />
                <div style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  gap: 10, marginTop: 6, marginBottom: 14, flexWrap: 'wrap',
                  fontSize: 12, color: 'var(--text-tertiary)',
                }}>
                  <span>Draft auto-saved locally per question</span>
                  <span style={{ fontFamily: 'var(--font-mono)' }}>
                    {draftText.length} / {MAX_ANSWER_CHARS}
                  </span>
                </div>

                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  gap: 12, flexWrap: 'wrap',
                }}>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Btn
                      size="sm"
                      variant="ghost"
                      disabled={anyActionBusy || currentIdx === 0}
                      onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    >
                      <ChevronLeft size={15} /> Previous
                    </Btn>
                    <Btn
                      size="sm"
                      variant="ghost"
                      disabled={anyActionBusy || currentIdx >= questions.length - 1}
                      onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                    >
                      Next <ChevronRight size={15} />
                    </Btn>
                  </div>

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <Btn
                      size="sm"
                      variant="secondary"
                      loading={skipping}
                      disabled={anyActionBusy}
                      onClick={handleSkipQuestion}
                    >
                      <SkipForward size={15} />
                      Skip Question
                    </Btn>
                    <Btn
                      size="sm"
                      loading={submitting}
                      disabled={anyActionBusy}
                      onClick={handleAnswerSubmit}
                    >
                      <Send size={15} />
                      {currentAnswer && !currentAnswer.skipped ? 'Re-Submit Answer' : 'Submit Answer'}
                    </Btn>
                  </div>
                </div>
              </div>
            )}

            {/* Read-only Prev/Next footer */}
            {isCompleted && (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 16 }}>
                <Btn
                  size="sm"
                  variant="ghost"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                >
                  <ChevronLeft size={15} /> Previous Question
                </Btn>
                <Btn
                  size="sm"
                  variant="ghost"
                  disabled={currentIdx >= questions.length - 1}
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                >
                  Next Question <ChevronRight size={15} />
                </Btn>
              </div>
            )}

            {/* Evaluated AI Feedback */}
            <QuestionFeedbackPanel
              answer={currentAnswer}
              idealAnswerText={currentQuestion.ideal_answer}
            />
          </Card>
        )}
      </div>
    );
  }

  // ── Setup & History Landing View ───────────────────────────────────────────
  return (
    <div style={{ maxWidth: 980, margin: '0 auto' }}>
      <div className="warm-page-header">
        <SectionTitle
          sub="Practice realistic role & profile-grounded interview questions with calibrated feedback and a 7-day plan."
        >
          Interview Prep Coach
        </SectionTitle>

        <div className="warm-header-actions">
          <Btn
            size="sm"
            variant={tab === 'setup' ? 'primary' : 'secondary'}
            disabled={starting}
            onClick={() => setTab('setup')}
          >
            <FileText size={15} /> New Session
          </Btn>
          <Btn
            size="sm"
            variant={tab === 'history' ? 'primary' : 'secondary'}
            disabled={starting}
            onClick={() => {
              setTab('history');
              fetchSessions();
            }}
          >
            <History size={15} /> History ({sessions.length})
          </Btn>
        </div>
      </div>

      {tab === 'setup' ? (
        <SessionSetupView
          role={role}
          setRole={setRole}
          level={level}
          setLevel={setLevel}
          focus={focus}
          onToggleFocus={handleToggleFocus}
          jobDescription={jobDescription}
          setJobDescription={setJobDescription}
          starting={starting}
          startError={startError}
          onDismissError={() => setStartError('')}
          onSubmit={handleStartSubmit}
        />
      ) : (
        <SessionHistoryList
          sessions={sessions}
          loading={sessionsLoading}
          error={sessionsError}
          openingSessionId={openingSessionId}
          onRetry={fetchSessions}
          onOpenSession={openSessionFromHistory}
          onStartNew={() => setTab('setup')}
        />
      )}
    </div>
  );
}
