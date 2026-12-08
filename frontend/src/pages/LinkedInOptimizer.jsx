import React, { useEffect, useRef, useState } from 'react';
import {
  Linkedin, Sparkles, Copy, Check, X, RotateCcw, History, Clock,
  CheckCircle2, AlertCircle, Briefcase, Target, Wrench, ListChecks,
  Zap, ArrowLeft, ChevronRight, Upload, HelpCircle, Monitor, Smartphone, FileText,
} from 'lucide-react';
import api, { uploadFile } from '../services/api';
import { ENDPOINTS, buildUrl } from '../services/endpoints';
import {
  Card, Btn, Input, Select, Textarea, Badge, Alert, Empty,
  SectionTitle, ScoreRing, ProgressBar,
} from '../components/UI';
import { useToast } from '../components/Toast';
import Loader from '../components/Loader';
import { AIThinking } from '../components/Progress';

const DOMAIN_OPTIONS = [
  'Software / Full Stack',
  'Backend Engineering',
  'Frontend / UI Engineering',
  'Data Science / ML / AI',
  'Cloud & DevOps',
  'Product Management',
  'Cybersecurity',
  'Mobile Development',
  'FinTech / Finance',
  'General Technology',
];

const ANALYZING_MESSAGES = [
  'Loading your JOBai profile & resume context…',
  'Auditing headline keywords & search visibility…',
  'Rewriting first-person About hook (<= 1,500 chars)…',
  'Sharpening experience bullets from verified facts…',
  'Generating skill gaps, checklist, and quick wins…',
];

const INITIAL_FORM = {
  target_role: '',
  target_domain: DOMAIN_OPTIONS[0],
  headline: '',
  about: '',
  experience: '',
  skills: '',
  featured: '',
};

async function copyTextToClipboard(text) {
  if (!text) return false;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    el.remove();
    return ok;
  } catch {
    return false;
  }
}

export default function LinkedInOptimizer() {
  const [phase, setPhase] = useState('input'); // 'input' | 'analyzing' | 'results'
  const [inputTab, setInputTab] = useState('file'); // 'file' (default) | 'manual'
  const [form, setForm] = useState(INITIAL_FORM);
  const [errorMsg, setErrorMsg] = useState('');
  const [pdfNotice, setPdfNotice] = useState('');

  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const [showPdfHelp, setShowPdfHelp] = useState(false);
  const [helpPlatform, setHelpPlatform] = useState('computer');
  const fileInputRef = useRef(null);

  const [review, setReview] = useState(null);
  const [decisions, setDecisions] = useState({});
  const [savingDecision, setSavingDecision] = useState({});
  const [selectedHeadlineIdx, setSelectedHeadlineIdx] = useState(0);

  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [openingId, setOpeningId] = useState(null);

  const toast = useToast();

  const updateField = (key) => (e) => {
    setForm((prev) => ({ ...prev, [key]: e.target.value }));
  };

  const loadHistory = async () => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const res = await api.get(ENDPOINTS.linkedin.history);
      setHistory(res.data?.reviews || []);
    } catch (err) {
      setHistoryError(err.response?.data?.error || 'Could not load past LinkedIn reviews.');
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  useEffect(() => {
    if (!showPdfHelp) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setShowPdfHelp(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showPdfHelp]);

  const handleProfileFile = async (file) => {
    if (!file || uploadingFile) return;
    setErrorMsg('');

    const fileName = (file.name || '').toLowerCase();
    const mime = (file.type || '').toLowerCase();

    if (fileName.endsWith('.doc') || mime === 'application/msword') {
      const msg = 'Legacy .doc files are not supported. Please save as .docx or PDF and upload again.';
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    const isPdf = fileName.endsWith('.pdf') || mime === 'application/pdf' || mime === 'application/x-pdf';
    const isDocx =
      fileName.endsWith('.docx') ||
      mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    if (!isPdf && !isDocx) {
      const msg = 'Only .pdf and .docx files are supported (max 5 MB).';
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    if (file.size === 0) {
      const msg = 'This file is empty. Please choose a valid .pdf or .docx file.';
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      const msg = 'File is too large. Maximum allowed size is 5 MB.';
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    setUploadingFile(true);
    setUploadProgress(0);
    try {
      const res = await uploadFile(
        ENDPOINTS.linkedin.parseFile,
        file,
        'file',
        (loaded, total) => setUploadProgress(total ? Math.round((loaded / total) * 100) : 0)
      );
      const extracted = res.data?.extracted;
      if (!extracted || typeof extracted !== 'object') {
        throw new Error('Could not extract profile sections from this file.');
      }

      setForm((prev) => ({
        ...prev,
        headline: extracted.headline || '',
        about: extracted.about || '',
        experience: extracted.experience || '',
        skills: extracted.skills || '',
        featured: extracted.featured || '',
      }));

      setPdfNotice(
        res.data?.notice ||
        'LinkedIn PDFs often list only "Top Skills", and resumes may leave Headline or About blank. Please review and complete your Skills and other fields before optimizing.'
      );
      // Switch to manual form so user verifies & edits before analyzing (never auto-analyze)
      setInputTab('manual');
      toast.success('File parsed! Review your details and check Skills before optimizing.');
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Failed to parse uploaded file.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setUploadingFile(false);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAnalyze = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    const hasInput =
      form.target_role.trim() ||
      form.headline.trim() ||
      form.about.trim() ||
      form.experience.trim() ||
      form.skills.trim();

    if (!hasInput) {
      const msg = 'Enter at least a target role or paste one LinkedIn section to analyze.';
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    setPhase('analyzing');
    try {
      const res = await api.post(ENDPOINTS.linkedin.analyze, form);
      const savedReview = res.data?.review;
      if (!savedReview || !savedReview.result) {
        throw new Error('Unexpected response from server.');
      }
      setReview(savedReview);
      setDecisions(savedReview.decisions || {});
      setSelectedHeadlineIdx(0);
      setPhase('results');
      toast.success('LinkedIn optimization complete!');
      loadHistory();
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'LinkedIn analysis failed. Please try again.';
      setErrorMsg(msg);
      // Keep form state intact and return to input form
      setPhase('input');
      toast.error(msg);
    }
  };

  const handleOpenHistory = async (id) => {
    if (!id || openingId) return;
    setOpeningId(id);
    setErrorMsg('');
    try {
      const res = await api.get(buildUrl(ENDPOINTS.linkedin.get, { id }));
      const loaded = res.data?.review;
      if (!loaded) throw new Error('Review not found.');

      if (loaded.input && typeof loaded.input === 'object') {
        setForm({
          target_role: loaded.input.target_role || '',
          target_domain: loaded.input.target_domain || DOMAIN_OPTIONS[0],
          headline: loaded.input.headline || '',
          about: loaded.input.about || '',
          experience: loaded.input.experience || '',
          skills: loaded.input.skills || '',
          featured: loaded.input.featured || '',
        });
      }
      setReview(loaded);
      setDecisions(loaded.decisions || {});
      setSelectedHeadlineIdx(0);
      setPhase('results');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to open saved review.');
    } finally {
      setOpeningId(null);
    }
  };

  const handleCopy = async (text, label = 'Text') => {
    const ok = await copyTextToClipboard(text);
    if (ok) toast.success(`${label} copied to clipboard.`);
    else toast.error('Could not copy automatically.');
  };

  const handleDecision = async (suggestionId, suggestionType, nextDecision, copyText = '') => {
    if (!review?.id || !suggestionId || savingDecision[suggestionId]) return;

    const eventType = nextDecision === 'accepted' ? 'suggestion_accepted' : 'suggestion_rejected';
    setSavingDecision((prev) => ({ ...prev, [suggestionId]: true }));

    try {
      await api.post(ENDPOINTS.events.log, {
        feature: 'linkedin',
        event_type: eventType,
        entity_id: suggestionId,
        payload: {
          review_id: review.id,
          suggestion_type: suggestionType,
        },
      });

      // Update UI state only after event is persisted
      setDecisions((prev) => ({ ...prev, [suggestionId]: nextDecision }));

      if (nextDecision === 'accepted') {
        if (copyText && copyText.trim()) {
          const copied = await copyTextToClipboard(copyText);
          toast.success(copied ? 'Accepted & copied to clipboard.' : 'Suggestion accepted.');
        } else {
          toast.success('Suggestion accepted.');
        }
      } else {
        toast.info('Suggestion dismissed.');
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save your decision. Please try again.');
    } finally {
      setSavingDecision((prev) => ({ ...prev, [suggestionId]: false }));
    }
  };

  const renderDecisionControls = (id, suggestionType, copyText = '') => {
    const current = decisions[id];
    const busy = !!savingDecision[id];

    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Btn
          size="xs"
          variant={current === 'accepted' ? 'success' : 'secondary'}
          loading={busy}
          disabled={busy}
          onClick={() => handleDecision(id, suggestionType, 'accepted', copyText)}
        >
          <Check size={12} /> {current === 'accepted' ? 'Accepted' : 'Accept'}
        </Btn>
        <Btn
          size="xs"
          variant={current === 'rejected' ? 'danger' : 'ghost'}
          disabled={busy}
          onClick={() => handleDecision(id, suggestionType, 'rejected')}
        >
          <X size={12} /> {current === 'rejected' ? 'Dismissed' : 'Dismiss'}
        </Btn>
      </div>
    );
  };

  const decisionSummary = (() => {
    const values = Object.values(decisions || {});
    return {
      accepted: values.filter((v) => v === 'accepted').length,
      rejected: values.filter((v) => v === 'rejected').length,
    };
  })();

  const result = review?.result || {};

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', paddingBottom: 40 }}>
      {/* Header */}
      <div className="warm-page-header">
        <SectionTitle sub="Paste your LinkedIn sections and get role-targeted rewrites grounded in your JOBai profile and resume.">
          LinkedIn Optimizer
        </SectionTitle>
        <div className="warm-header-actions">
          {phase === 'results' && (
            <>
              <Btn
                variant="secondary"
                size="sm"
                onClick={() => {
                  setInputTab('manual');
                  setPhase('input');
                }}
                style={{ height: 44, padding: '0 18px', borderRadius: 999 }}
              >
                <ArrowLeft size={14} /> Edit Inputs
              </Btn>
              <Btn
                variant="ghost"
                size="sm"
                onClick={() => {
                  setReview(null);
                  setDecisions({});
                  setErrorMsg('');
                  setPdfNotice('');
                  setInputTab('file');
                  setPhase('input');
                }}
                style={{ height: 44, padding: '0 18px', borderRadius: 999 }}
              >
                <RotateCcw size={14} /> New Review
              </Btn>
            </>
          )}
        </div>
      </div>

      {/* State 1: Input Form */}
      {phase === 'input' && (
        <Card glow style={{ marginBottom: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <div style={{
                width: 38, height: 38, borderRadius: 'var(--r-sm)',
                background: 'var(--peach-100)', border: '1px solid var(--peach-200)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}>
                <Linkedin size={18} color="var(--orange-500)" />
              </div>
              <div>
                <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                  LinkedIn Profile Input
                </h2>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>
                  Upload a LinkedIn PDF or Word (.docx) file, or enter sections manually — no scraping or invented metrics.
                </p>
              </div>
            </div>

            <Btn
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setShowPdfHelp(true)}
            >
              <HelpCircle size={13} /> How to get this PDF?
            </Btn>
          </div>

          {errorMsg && (
            <Alert type="error" onClose={() => setErrorMsg('')} style={{ marginBottom: 16 }}>
              {errorMsg}
            </Alert>
          )}

          {/* Target Role & Domain stay visible across both tabs */}
          <div className="resp-grid-2" style={{ marginBottom: 18 }}>
            <Input
              label="Target Role"
              placeholder="e.g. Full Stack Engineer, Backend Developer"
              value={form.target_role}
              onChange={updateField('target_role')}
            />
            <Select
              label="Target Domain"
              value={form.target_domain}
              onChange={updateField('target_domain')}
            >
              {DOMAIN_OPTIONS.map((dom) => (
                <option key={dom} value={dom}>{dom}</option>
              ))}
            </Select>
          </div>

          {/* Two-tab switcher */}
          <div style={{
            display: 'inline-flex',
            gap: 4,
            background: 'var(--bg-alt)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--r-pill)',
            padding: 4,
            marginBottom: 18,
            flexWrap: 'wrap',
          }}>
            {[
              { id: 'file', label: 'Upload file', icon: Upload },
              { id: 'manual', label: 'Enter manually', icon: FileText },
            ].map(({ id, label, icon: TabIcon }) => {
              const active = inputTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setInputTab(id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 16px',
                    borderRadius: 'var(--r-pill)',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 13,
                    fontWeight: 600,
                    fontFamily: 'var(--font-body)',
                    background: active ? 'var(--orange-500)' : 'transparent',
                    color: active ? '#fff' : 'var(--text-secondary)',
                    transition: 'all 0.15s',
                  }}
                >
                  <TabIcon size={14} /> {label}
                </button>
              );
            })}
          </div>

          {/* Tab 1: Upload file (PDF or DOCX) */}
          {inputTab === 'file' && (
            <div>
              <div
                role="button"
                tabIndex={0}
                onClick={() => !uploadingFile && fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !uploadingFile) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!uploadingFile) setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  if (!uploadingFile && e.dataTransfer?.files?.[0]) {
                    handleProfileFile(e.dataTransfer.files[0]);
                  }
                }}
                style={{
                  border: `2px dashed ${dragActive ? 'var(--orange-500)' : 'var(--peach-200)'}`,
                  borderRadius: 'var(--r-md)',
                  padding: '38px 20px',
                  textAlign: 'center',
                  cursor: uploadingFile ? 'not-allowed' : 'pointer',
                  background: dragActive ? 'var(--peach-100)' : 'var(--surface-alt)',
                  transition: 'all 0.18s',
                }}
              >
                {uploadingFile ? (
                  <div style={{ maxWidth: 360, margin: '0 auto' }}>
                    <Loader text="Reading uploaded document…" />
                    {uploadProgress > 0 && (
                      <div style={{ marginTop: 14 }}>
                        <ProgressBar value={uploadProgress} label="Uploading file" showValue />
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div style={{
                      width: 52, height: 52, borderRadius: 'var(--r-md)',
                      background: 'var(--peach-100)', border: '1px solid var(--peach-200)',
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12,
                    }}>
                      <Upload size={24} color="var(--orange-500)" />
                    </div>
                    <p style={{ fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 6px', fontSize: 15 }}>
                      Drop your LinkedIn PDF or Word (.docx) file here, or click to browse
                    </p>
                    <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 10px' }}>
                      Supports .pdf and .docx — Max 5 MB. Nothing is saved to disk.
                    </p>
                    <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                      After parsing, we pre-fill the manual fields so you can inspect everything before analyzing.
                    </span>
                  </>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleProfileFile(f);
                }}
              />
            </div>
          )}

          {/* Tab 2: Manual Entry Form */}
          {inputTab === 'manual' && (
            <form onSubmit={handleAnalyze} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {pdfNotice && (
                <Alert type="warning" onClose={() => setPdfNotice('')}>
                  {pdfNotice}
                </Alert>
              )}

              <Input
                label="Current Headline"
                placeholder="e.g. Software Developer | React & Node.js | Building scalable web apps"
                value={form.headline}
                onChange={updateField('headline')}
                hint="Paste your existing headline (rewrites stay within 220 characters)."
              />

              <Textarea
                label="About Section"
                placeholder="Paste your LinkedIn About / Summary text..."
                value={form.about}
                onChange={updateField('about')}
                style={{ minHeight: 130, fontFamily: 'var(--font-body)', fontSize: 14 }}
                hint="Rewritten in crisp first-person (<= 1,500 chars) with a strong opening two lines."
              />

              <Textarea
                label="Experience Entries"
                placeholder={'One block per role, e.g.:\nSoftware Intern | Acme Corp | Jun 2025 - Present\nBuilt REST APIs with Node.js and SQLite...'}
                value={form.experience}
                onChange={updateField('experience')}
                style={{ minHeight: 140 }}
              />

              <div className="resp-grid-2">
                <Input
                  label="Current Skills (comma-separated)"
                  placeholder="JavaScript, React, Node.js, SQL, Docker"
                  value={form.skills}
                  onChange={updateField('skills')}
                />
                <Input
                  label="Featured / Projects (optional)"
                  placeholder="Links or short notes on featured posts / pinned projects"
                  value={form.featured}
                  onChange={updateField('featured')}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', paddingTop: 4 }}>
                <span style={{ fontSize: 12.5, color: 'var(--text-tertiary)' }}>
                  Includes context from your active resume & onboarding profile automatically.
                </span>
                <Btn type="submit" size="lg">
                  <Sparkles size={16} /> Optimize LinkedIn Profile
                </Btn>
              </div>
            </form>
          )}
        </Card>
      )}

      {/* State 2: Analyzing */}
      {phase === 'analyzing' && (
        <div style={{ marginBottom: 24 }}>
          <AIThinking active messages={ANALYZING_MESSAGES} />
        </div>
      )}

      {/* State 3: Results */}
      {phase === 'results' && review && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginBottom: 28 }}>
          {/* Score Overview */}
          <Card glow corners>
            <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
              <ScoreRing score={result.score || 0} size={84} label="Profile Score" />
              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                  <Badge color="orange">Target: {review.target_role}</Badge>
                  <Badge color="green">{decisionSummary.accepted} Accepted</Badge>
                  {decisionSummary.rejected > 0 && (
                    <Badge color="red">{decisionSummary.rejected} Dismissed</Badge>
                  )}
                </div>
                <h2 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 8px' }}>
                  LinkedIn Readiness Report
                </h2>
                <ProgressBar value={result.score || 0} label="Role Alignment & Searchability" showValue />
              </div>
            </div>
          </Card>

          {/* Headline Options */}
          <Card>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <Target size={17} color="var(--orange-500)" />
              <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                Headline Options
              </h2>
              <Badge color="gray">Max 220 chars</Badge>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {(result.headline_options || []).map((opt, idx) => {
                const isSelected = selectedHeadlineIdx === idx;
                const status = decisions[opt.id];
                return (
                  <div
                    key={opt.id}
                    onClick={() => setSelectedHeadlineIdx(idx)}
                    style={{
                      background: isSelected ? 'var(--peach-100)' : 'var(--bg-alt)',
                      border: `1px solid ${isSelected ? 'var(--orange-500)' : 'var(--border)'}`,
                      borderRadius: 'var(--r-md)',
                      padding: 16,
                      cursor: 'pointer',
                      transition: 'border-color 0.15s, background 0.15s',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Badge color={isSelected ? 'orange' : 'gray'}>Option {idx + 1}</Badge>
                        <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--text-tertiary)' }}>
                          {opt.text.length}/220 chars
                        </span>
                        {status === 'accepted' && <Badge color="green">Accepted</Badge>}
                        {status === 'rejected' && <Badge color="red">Dismissed</Badge>}
                      </div>
                      <Btn
                        size="xs"
                        variant="ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopy(opt.text, `Headline ${idx + 1}`);
                        }}
                      >
                        <Copy size={12} /> Copy
                      </Btn>
                    </div>
                    <p style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 12px', lineHeight: 1.5 }}>
                      {opt.text}
                    </p>
                    <div onClick={(e) => e.stopPropagation()}>
                      {renderDecisionControls(opt.id, 'headline', opt.text)}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* About Before / After */}
          {result.about_rewrite?.text && (
            <Card>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Sparkles size={17} color="var(--orange-500)" />
                  <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                    About Section Rewrite
                  </h2>
                  <Badge color="gray">{result.about_rewrite.text.length}/1500 chars</Badge>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Btn
                    size="xs"
                    variant="ghost"
                    onClick={() => handleCopy(result.about_rewrite.text, 'About rewrite')}
                  >
                    <Copy size={12} /> Copy Rewrite
                  </Btn>
                  {renderDecisionControls(result.about_rewrite.id, 'about', result.about_rewrite.text)}
                </div>
              </div>

              <div className="resp-grid-2">
                <div style={{
                  background: 'var(--bg-alt)', border: '1px solid var(--border)',
                  borderRadius: 'var(--r-md)', padding: 16,
                }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>
                    Original About
                  </div>
                  <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.65 }}>
                    {review.input?.about?.trim() || 'No About text pasted — generated from your JOBai profile and resume.'}
                  </p>
                </div>
                <div style={{
                  background: 'var(--surface-alt)', border: '1px solid var(--peach-200)',
                  borderRadius: 'var(--r-md)', padding: 16,
                }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--info)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>
                    Improved About (First-Person)
                  </div>
                  <p style={{ fontSize: 13.5, color: 'var(--text-primary)', margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.65 }}>
                    {result.about_rewrite.text}
                  </p>
                </div>
              </div>
            </Card>
          )}

          {/* Experience Rewrites */}
          {(result.experience_rewrites || []).length > 0 && (
            <Card>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
                <Briefcase size={17} color="var(--orange-500)" />
                <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                  Experience Rewrites
                </h2>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {result.experience_rewrites.map((exp, idx) => (
                  <div key={exp.id} style={{
                    background: 'var(--bg-alt)', border: '1px solid var(--border)',
                    borderRadius: 'var(--r-md)', padding: 16,
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                      <Badge color="orange">Entry #{idx + 1}</Badge>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        <Btn size="xs" variant="ghost" onClick={() => handleCopy(exp.improved, `Experience #${idx + 1}`)}>
                          <Copy size={12} /> Copy
                        </Btn>
                        {renderDecisionControls(exp.id, 'experience', exp.improved)}
                      </div>
                    </div>
                    <div className="resp-grid-2" style={{ marginBottom: exp.reason ? 10 : 0 }}>
                      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-sm)', padding: 12 }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase', marginBottom: 6 }}>
                          Original
                        </div>
                        <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>
                          {exp.original || 'Sourced from your JOBai profile'}
                        </p>
                      </div>
                      <div style={{ background: 'var(--surface)', border: '1px solid var(--peach-200)', borderRadius: 'var(--r-sm)', padding: 12 }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--info)', textTransform: 'uppercase', marginBottom: 6 }}>
                          Improved
                        </div>
                        <p style={{ fontSize: 13, color: 'var(--text-primary)', margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>
                          {exp.improved}
                        </p>
                      </div>
                    </div>
                    {exp.reason && (
                      <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', margin: 0 }}>
                        <strong style={{ color: 'var(--text-primary)' }}>Why it works:</strong> {exp.reason}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Keywords & Skills */}
          <Card>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <Wrench size={17} color="var(--orange-500)" />
              <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                Keywords & Skills Alignment
              </h2>
            </div>

            {(result.missing_keywords || []).length > 0 && (
              <div style={{ marginBottom: 18 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: 8 }}>
                  Missing Search Keywords
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {result.missing_keywords.map((kw, i) => (
                    <Badge key={i} color="yellow">{kw}</Badge>
                  ))}
                </div>
              </div>
            )}

            <div className="resp-grid-2">
              <div style={{ background: 'var(--bg-alt)', border: '1px solid var(--border)', borderRadius: 'var(--r-md)', padding: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--green)', textTransform: 'uppercase', marginBottom: 10 }}>
                  Skills to Add
                </div>
                {(result.skills_to_add || []).length === 0 ? (
                  <p style={{ fontSize: 13, color: 'var(--text-tertiary)', margin: 0 }}>No additions needed.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {result.skills_to_add.map((s) => (
                      <div key={s.id} style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                        background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-sm)', padding: '8px 12px',
                      }}>
                        <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>{s.skill}</span>
                        {renderDecisionControls(s.id, 'skill_add', s.skill)}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ background: 'var(--bg-alt)', border: '1px solid var(--border)', borderRadius: 'var(--r-md)', padding: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--red)', textTransform: 'uppercase', marginBottom: 10 }}>
                  Skills to Trim
                </div>
                {(result.skills_to_remove || []).length === 0 ? (
                  <p style={{ fontSize: 13, color: 'var(--text-tertiary)', margin: 0 }}>No removals flagged.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {result.skills_to_remove.map((s) => (
                      <div key={s.id} style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                        background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-sm)', padding: '8px 12px',
                      }}>
                        <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>{s.skill}</span>
                        {renderDecisionControls(s.id, 'skill_remove', '')}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>

          {/* Checklist & Quick Wins */}
          <div className="resp-grid-2">
            <Card>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
                <ListChecks size={17} color="var(--orange-500)" />
                <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                  Profile Checklist
                </h2>
              </div>
              {(result.profile_checklist || []).length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--text-tertiary)', margin: 0 }}>No checklist items generated.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {result.profile_checklist.map((item) => (
                    <div key={item.id} style={{
                      display: 'flex', gap: 10, alignItems: 'flex-start',
                      background: 'var(--bg-alt)', border: '1px solid var(--border)', borderRadius: 'var(--r-sm)', padding: 12,
                    }}>
                      {item.done
                        ? <CheckCircle2 size={17} color="var(--green)" style={{ flexShrink: 0, marginTop: 2 }} />
                        : <AlertCircle size={17} color="var(--yellow)" style={{ flexShrink: 0, marginTop: 2 }} />
                      }
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>{item.item}</div>
                        {item.tip && <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>{item.tip}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
                <Zap size={17} color="var(--orange-500)" />
                <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                  Quick Wins
                </h2>
              </div>
              {(result.quick_wins || []).length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--text-tertiary)', margin: 0 }}>No quick wins suggested.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {result.quick_wins.map((qw) => (
                    <div key={qw.id} style={{
                      background: 'var(--bg-alt)', border: '1px solid var(--border)',
                      borderRadius: 'var(--r-sm)', padding: 12,
                    }}>
                      <p style={{ fontSize: 13.5, color: 'var(--text-primary)', margin: '0 0 10px', lineHeight: 1.5 }}>
                        {qw.text}
                      </p>
                      {renderDecisionControls(qw.id, 'quick_win', qw.text)}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* Past Reviews History */}
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={17} color="var(--orange-500)" />
            <h2 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              Past Reviews
            </h2>
          </div>
          <Btn size="xs" variant="ghost" onClick={loadHistory} disabled={historyLoading}>
            Refresh
          </Btn>
        </div>

        {historyLoading ? (
          <div style={{ padding: '16px 0' }}><Loader text="Loading past reviews..." /></div>
        ) : historyError ? (
          <Alert type="error">{historyError}</Alert>
        ) : history.length === 0 ? (
          <Empty
            icon={Linkedin}
            title="No LinkedIn reviews yet"
            sub="Run your first optimization above to save results and track accepted suggestions."
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {history.map((item) => {
              const isCurrent = review?.id === item.id && phase === 'results';
              return (
                <div
                  key={item.id}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
                    padding: '12px 14px',
                    background: isCurrent ? 'var(--peach-100)' : 'var(--bg-alt)',
                    border: `1px solid ${isCurrent ? 'var(--orange-500)' : 'var(--border)'}`,
                    borderRadius: 'var(--r-md)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 220px' }}>
                    <Badge color={item.score >= 80 ? 'green' : item.score >= 50 ? 'orange' : 'red'}>
                      {item.score}%
                    </Badge>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.target_role}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-tertiary)', display: 'flex', alignItems: 'center', gap: 5 }}>
                        <Clock size={11} /> {new Date(item.created_at).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <Btn
                    size="xs"
                    variant={isCurrent ? 'primary' : 'secondary'}
                    loading={openingId === item.id}
                    onClick={() => handleOpenHistory(item.id)}
                  >
                    {isCurrent ? 'Viewing' : 'Open Review'} <ChevronRight size={13} />
                  </Btn>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Help Modal: How to get this PDF? */}
      {showPdfHelp && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="linkedin-pdf-help-title"
          onClick={() => setShowPdfHelp(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(28, 12, 5, 0.48)',
            backdropFilter: 'blur(4px)',
            zIndex: 'var(--z-modal)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--r-xl)',
              boxShadow: 'var(--shadow-xl)',
              maxWidth: 520,
              width: '100%',
              padding: 24,
              maxHeight: '85vh',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 }}>
              <h3 id="linkedin-pdf-help-title" style={{ margin: 0, fontSize: 18, fontWeight: 800, color: 'var(--text-primary)' }}>
                How to get your LinkedIn PDF
              </h3>
              <button
                type="button"
                aria-label="Close help modal"
                onClick={() => setShowPdfHelp(false)}
                style={{
                  width: 34, height: 34, borderRadius: 'var(--r-pill)',
                  border: '1px solid var(--border)', background: 'var(--bg-alt)',
                  color: 'var(--text-secondary)', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{
              display: 'inline-flex',
              gap: 4,
              background: 'var(--bg-alt)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--r-pill)',
              padding: 4,
              marginBottom: 16,
            }}>
              {[
                { id: 'computer', label: 'Computer', icon: Monitor },
                { id: 'mobile', label: 'Mobile', icon: Smartphone },
              ].map(({ id, label, icon: PlatIcon }) => {
                const active = helpPlatform === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setHelpPlatform(id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 14px',
                      borderRadius: 'var(--r-pill)',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: 13,
                      fontWeight: 600,
                      fontFamily: 'var(--font-body)',
                      background: active ? 'var(--orange-500)' : 'transparent',
                      color: active ? '#fff' : 'var(--text-secondary)',
                    }}
                  >
                    <PlatIcon size={14} /> {label}
                  </button>
                );
              })}
            </div>

            {helpPlatform === 'computer' ? (
              <ol style={{ margin: '0 0 16px', paddingLeft: 20, color: 'var(--text-primary)', fontSize: 14, lineHeight: 1.75 }}>
                <li>Open <strong>linkedin.com</strong> and sign in</li>
                <li>Click <strong>Me &gt; View profile</strong></li>
                <li>Click <strong>Resources</strong> or <strong>More</strong> below your name</li>
                <li>Click <strong>Save to PDF</strong></li>
              </ol>
            ) : (
              <ol style={{ margin: '0 0 16px', paddingLeft: 20, color: 'var(--text-primary)', fontSize: 14, lineHeight: 1.75 }}>
                <li>The LinkedIn app can&apos;t do this. Open <strong>linkedin.com</strong> in Chrome or Safari</li>
                <li>Turn on Desktop site (Chrome: three-dot menu. Safari: page settings button &gt; <strong>Request Desktop Website</strong>)</li>
                <li>Open your profile &gt; <strong>Resources</strong> or <strong>More</strong> &gt; <strong>Save to PDF</strong></li>
                <li>Find the file in Downloads, then upload it here</li>
              </ol>
            )}

            <Alert type="info" style={{ marginBottom: 16 }}>
              Save to PDF supports only English characters.
            </Alert>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Btn size="sm" onClick={() => setShowPdfHelp(false)}>
                Got it
              </Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
