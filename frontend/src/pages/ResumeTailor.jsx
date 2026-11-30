import React, { useState } from 'react';
import api from '../services/api';
import { ENDPOINTS, buildUrl } from '../services/endpoints';
import { useToast } from '../components/Toast';
import {
  Scissors, FileText, Loader, Download, RotateCcw,
  ChevronRight, CheckCircle, Sparkles
} from 'lucide-react';

// ── Styles ─────────────────────────────────────────────────────────────────────
const S = {
  page: {
    maxWidth: 900,
    margin: '0 auto',
    padding: '8px 0 40px',
    fontFamily: 'var(--font-sans)',
  },
  header: {
    marginBottom: 32,
  },
  badge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    background: 'var(--accent-subtle)',
    border: '1px solid rgba(37,99,235,0.2)',
    borderRadius: 20,
    padding: '4px 14px',
    fontSize: 12,
    color: 'var(--accent)',
    fontWeight: 600,
    marginBottom: 14,
  },
  title: {
    fontSize: 28,
    fontWeight: 800,
    color: 'var(--text-primary)',
    margin: 0,
    lineHeight: 1.25,
  },
  subtitle: {
    color: 'var(--text-secondary)',
    fontSize: 14,
    marginTop: 8,
  },
  stepper: {
    display: 'flex',
    gap: 0,
    marginBottom: 32,
  },
  stepItem: (active, done) => ({
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    opacity: active || done ? 1 : 0.5,
  }),
  stepCircle: (active, done) => ({
    width: 32,
    height: 32,
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: done
      ? 'var(--success)'
      : active
      ? 'var(--accent)'
      : 'var(--bg-alt)',
    color: active || done ? '#fff' : 'var(--text-tertiary)',
    fontSize: 13,
    fontWeight: 700,
    flexShrink: 0,
    border: active ? '2px solid var(--accent)' : '1px solid var(--border)',
  }),
  stepLabel: (active) => ({
    fontSize: 13,
    fontWeight: active ? 700 : 500,
    color: active ? 'var(--accent)' : 'var(--text-secondary)',
    whiteSpace: 'nowrap',
  }),
  stepDivider: {
    flex: 1,
    height: 1,
    background: 'var(--border)',
    margin: '0 12px',
    alignSelf: 'center',
  },
  card: {
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 14,
    padding: 28,
    boxShadow: 'var(--shadow-sm)',
  },
  label: {
    display: 'block',
    fontSize: 13,
    fontWeight: 600,
    color: 'var(--text-secondary)',
    marginBottom: 8,
    letterSpacing: '0.04em',
    textTransform: 'uppercase',
  },
  input: {
    width: '100%',
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 8,
    color: 'var(--text-primary)',
    fontSize: 14,
    padding: '12px 14px',
    outline: 'none',
    boxSizing: 'border-box',
    transition: 'border-color 0.15s',
    fontFamily: 'var(--font-sans)',
  },
  textarea: {
    width: '100%',
    minHeight: 200,
    resize: 'vertical',
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 8,
    color: 'var(--text-primary)',
    fontSize: 13,
    padding: '12px 14px',
    outline: 'none',
    boxSizing: 'border-box',
    fontFamily: 'var(--font-mono)',
    lineHeight: 1.6,
  },
  btn: (variant = 'primary') => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    padding: '12px 24px',
    borderRadius: 8,
    border: 'none',
    cursor: 'pointer',
    fontSize: 14,
    fontWeight: 700,
    fontFamily: 'var(--font-sans)',
    transition: 'all 0.2s',
    ...(variant === 'primary'
      ? {
          background: 'var(--accent)',
          color: '#fff',
          boxShadow: 'var(--shadow-sm)',
        }
      : variant === 'ghost'
      ? {
          background: 'var(--surface)',
          color: 'var(--text-secondary)',
          border: '1px solid var(--border)',
          boxShadow: 'var(--shadow-xs)',
        }
      : {
          background: 'var(--success)',
          color: '#fff',
          boxShadow: 'var(--shadow-sm)',
        }),
  }),
  tailoredBox: {
    background: 'var(--bg-alt)',
    border: '1px solid var(--border)',
    borderRadius: 10,
    padding: '16px 18px',
    maxHeight: 420,
    overflowY: 'auto',
    whiteSpace: 'pre-wrap',
    fontFamily: 'var(--font-mono)',
    fontSize: 12.5,
    color: 'var(--text-primary)',
    lineHeight: 1.7,
  },
  downloadRow: {
    display: 'flex',
    gap: 12,
    flexWrap: 'wrap',
    marginTop: 20,
  },
  verdictBadge: (verdict) => {
    const map = {
      'Eligible':       { bg: 'rgba(34,197,94,0.12)',  border: 'rgba(34,197,94,0.3)',  color: '#15803d' },
      'Likely Eligible':{ bg: 'rgba(34,197,94,0.08)',  border: 'rgba(34,197,94,0.2)',  color: '#16a34a' },
      'Borderline':     { bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.3)', color: '#b45309' },
      'Not Eligible':   { bg: 'rgba(239,68,68,0.12)',  border: 'rgba(239,68,68,0.3)',  color: '#b91c1c' },
    };
    const style = map[verdict] || map['Borderline'];
    return {
      display: 'inline-block',
      padding: '4px 14px',
      borderRadius: 20,
      fontSize: 13,
      fontWeight: 700,
      background: style.bg,
      border: `1px solid ${style.border}`,
      color: style.color,
    };
  },
};

const STEPS = ['Paste Job Details', 'AI Tailoring', 'Download'];

export default function ResumeTailor() {
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [jobTitle, setJobTitle] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null); // { tailored_text, pdf_url, docx_url }

  const handleTailor = async () => {
    if (!jobDescription.trim()) {
      toast.error('Please paste a job description.');
      return;
    }
    setLoading(true);
    setStep(1);
    try {
      const { data } = await api.post(ENDPOINTS.resumeTailor.tailor, {
        job_description: jobDescription,
        job_title: jobTitle,
      });
      setResult(data);
      setStep(2);
    } catch (err) {
      const msg = err.response?.data?.error || 'Failed to tailor resume. Please try again.';
      toast.error(msg);
      setStep(0);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setStep(0);
    setResult(null);
    setJobTitle('');
    setJobDescription('');
  };

  const handleDownload = async (url, label) => {
    try {
      const cleanUrl = typeof url === 'string' && url.startsWith('/api/') ? url.replace(/^\/api/, '') : url;
      const response = await api.get(cleanUrl, { responseType: 'blob' });
      const blob = new Blob([response.data], { type: response.headers['content-type'] || 'application/octet-stream' });
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = label || (typeof cleanUrl === 'string' ? cleanUrl.split('/').pop() : 'resume');
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      toast.error('Download failed. Please try again.');
    }
  };

  return (
    <div style={S.page}>
      {/* Header */}
      <div style={S.header}>
        <div style={S.badge}><Scissors size={12} /> AI-Powered · Google Gemini</div>
        <h1 style={S.title}>Resume Tailor</h1>
        <p style={S.subtitle}>
          Paste a job description and let Gemini rewrite your resume to match it perfectly — keywords, tone, and all.
        </p>
      </div>

      {/* Stepper */}
      <div style={S.stepper}>
        {STEPS.map((label, i) => (
          <React.Fragment key={label}>
            <div style={S.stepItem(step === i, step > i)}>
              <div style={S.stepCircle(step === i, step > i)}>
                {step > i ? <CheckCircle size={15} /> : i + 1}
              </div>
              <span style={S.stepLabel(step === i)}>{label}</span>
            </div>
            {i < STEPS.length - 1 && <div style={S.stepDivider} />}
          </React.Fragment>
        ))}
      </div>

      {/* Step 0 — Input */}
      {step === 0 && (
        <div style={S.card}>
          <div style={{ marginBottom: 20 }}>
            <label style={S.label}>Job Title (optional)</label>
            <input
              style={S.input}
              placeholder="e.g. Senior Frontend Engineer"
              value={jobTitle}
              onChange={e => setJobTitle(e.target.value)}
              onFocus={e => (e.target.style.borderColor = 'var(--accent)')}
              onBlur={e => (e.target.style.borderColor = 'var(--border)')}
            />
          </div>
          <div style={{ marginBottom: 24 }}>
            <label style={S.label}>Job Description *</label>
            <textarea
              style={S.textarea}
              placeholder="Paste the full job description here…"
              value={jobDescription}
              onChange={e => setJobDescription(e.target.value)}
              onFocus={e => (e.target.style.borderColor = 'var(--accent)')}
              onBlur={e => (e.target.style.borderColor = 'var(--border)')}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <button
              style={S.btn('primary')}
              onClick={handleTailor}
              disabled={loading}
            >
              <Sparkles size={16} />
              Tailor My Resume
              <ChevronRight size={16} />
            </button>
            <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
              Uses your currently active resume
            </span>
          </div>
        </div>
      )}

      {/* Step 1 — Loading */}
      {step === 1 && (
        <div style={{ ...S.card, textAlign: 'center', padding: 60 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            width: 64, height: 64, borderRadius: '50%',
            background: 'var(--accent-subtle)',
            marginBottom: 20, animation: 'spin 1.2s linear infinite' }}>
            <Loader size={28} color="var(--accent)" />
          </div>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>
            Tailoring your resume…
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Gemini is reading the job description and rewriting your resume. This takes 10–20 seconds.
          </div>
          <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
        </div>
      )}

      {/* Step 2 — Result */}
      {step === 2 && result && (
        <div style={S.card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>✅ Tailored Resume Ready</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>Review the text below, then download in your preferred format.</div>
            </div>
            <button style={S.btn('ghost')} onClick={handleReset}>
              <RotateCcw size={14} />
              Start Over
            </button>
          </div>

          <label style={S.label}>Tailored Resume Preview</label>
          <div style={S.tailoredBox}>{result.tailored_text}</div>

          <div style={S.downloadRow}>
            {result.pdf_url && (
              <button style={S.btn('success')} onClick={() => handleDownload(result.pdf_url, 'resume.pdf')}>
                <Download size={15} />
                Download PDF
              </button>
            )}
            {result.docx_url && (
              <button style={S.btn('success')} onClick={() => handleDownload(result.docx_url, 'resume.docx')}>
                <FileText size={15} />
                Download DOCX
              </button>
            )}
            {!result.pdf_url && !result.docx_url && (
              <div style={{ fontSize: 13, color: '#f59e0b' }}>
                ⚠ File generation failed — copy the text above manually.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
