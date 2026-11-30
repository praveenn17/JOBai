import React, { useEffect, useState } from 'react';
import { Mail, Send, CheckCircle, Edit3, TrendingUp, Download, Eye, FileText } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { ENDPOINTS, buildUrl } from '../services/endpoints';
import { Card, Btn, Input, SectionTitle, Badge, Empty } from '../components/UI';
import { useToast } from '../components/Toast';
import { AIThinking } from '../components/Progress';
import Loader from '../components/Loader';

const OUTCOMES = [
  { value: 'accepted', label: '✅ Accepted', color: '#166534' },
  { value: 'rejected', label: '❌ Rejected',  color: '#7f1d1d' },
  { value: 'ignored',  label: '⏳ Ignored',   color: '#78350f' },
];

export default function EmailApply() {
  const [form, setForm] = useState({
    company_name: '',
    role: '',
    recipient_email: '',
    recipient_name: '',
    outreach_context: 'direct_application',
    company_info: '',
    personality: 'formal_confident'
  });
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [emailApps, setEmailApps] = useState([]);
  const [emailPagination, setEmailPagination] = useState({ total: 0, page: 1, pages: 1 });
  const [emailPage, setEmailPage] = useState(1);
  const [pendingOutcomes, setPendingOutcomes] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [sending, setSending] = useState({});
  const [editing, setEditing] = useState(false);
  const [outcomes, setOutcomes] = useState({});
  const [submittingOutcome, setSubmittingOutcome] = useState({});
  // Cover-letter confirm/edit state
  const [attachCoverLetter, setAttachCoverLetter] = useState(true);
  const [coverLetterText, setCoverLetterText] = useState('');
  const [coverLetterTab, setCoverLetterTab] = useState('preview'); // 'preview' | 'edit'
  const toast = useToast();
  const navigate = useNavigate();

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  // Load user profile for real name and links
  useEffect(() => {
    api.get(ENDPOINTS.profile.get).then(r => {
      setUserProfile(r.data);
    }).catch(() => {});
  }, []);

  const loadList = (p = emailPage) => {
    api.get(ENDPOINTS.email.list, { params: { page: p, limit: 10 } })
      .then(r => {
        setEmailApps(r.data.applications || []);
        setEmailPagination(r.data.pagination || { total: 0, page: 1, pages: 1 });
      })
      .finally(() => setLoadingList(false));
    api.get(ENDPOINTS.email.pendingOutcomes).then(r => setPendingOutcomes(r.data.pending || [])).catch(() => {});
  };
  useEffect(() => { loadList(emailPage); }, [emailPage]);

  const candidateName = (
    userProfile?.profile?.first_name
      ? [userProfile.profile.first_name, userProfile.profile.middle_name, userProfile.profile.last_name].filter(Boolean).join(' ')
      : (userProfile?.user?.name || 'Candidate')
  ).trim();

  const candidatePhone = userProfile?.profile?.phone || userProfile?.user?.phone || '';
  const candidateEmail = userProfile?.profile?.email || userProfile?.user?.email || '';
  const candidateLocation = [userProfile?.profile?.city, userProfile?.profile?.state].filter(Boolean).join(', ');
  const candidateLinkedIn = userProfile?.profile?.linkedin_url || '';
  const candidateGitHub = userProfile?.profile?.github_url || '';
  const candidatePortfolio = userProfile?.profile?.portfolio_url || userProfile?.profile?.personal_website || '';

  const generate = async (e) => {
    e.preventDefault();
    setGenerating(true); setGenerated(null);
    try {
      const r = await api.post(ENDPOINTS.email.generate, form);
      setGenerated(r.data);
      // Seed editable cover letter text and reset panel state
      setCoverLetterText(r.data.cover_letter || '');
      setAttachCoverLetter(true);
      setCoverLetterTab('preview');
      toast.success(`Email generated (Template #${(r.data.template_used ?? 0) + 1}, Resume Variant #${(r.data.resume_variant ?? 0) + 1}). Review and send below.`);
    } catch (err) {
      if (err.response?.status === 429) {
        const d = err.response.data;
        const resetAt = d.rate_limit?.next_reset_at
          ? new Date(d.rate_limit.next_reset_at).toLocaleTimeString()
          : 'next window';
        toast.warning(
          d.queued_id
            ? `Email limit reached (5 emails/12h). Queued — will send automatically at ${resetAt}.`
            : `Email limit reached (5 emails/12h). Next slot opens at ${resetAt}.`
        );
      } else {
        toast.error(err.message || 'Generation failed. Make sure you have an active resume.');
      }
    } finally { setGenerating(false); }
  };

  const downloadCoverLetter = async () => {
    if (!generated?.cover_letter_pdf_url) {
      toast.warning('Cover letter PDF is not ready yet.');
      return;
    }
    try {
      const response = await api.get(generated.cover_letter_pdf_url, { responseType: 'blob' });
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Cover_Letter_${(form.company_name || 'Application').replace(/[^a-z0-9]/gi, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Cover letter PDF downloaded!');
    } catch (e) {
      toast.error('Download failed.');
    }
  };

  const send = async (id) => {
    setSending(s => ({ ...s, [id]: true }));
    try {
      const isGeneratedEmail = generated && generated.email_app_id === id;
      const body = isGeneratedEmail
        ? {
            attach_cover_letter: attachCoverLetter,
            cover_letter_text: attachCoverLetter ? coverLetterText : undefined,
          }
        : {};
      const r = await api.post(buildUrl(ENDPOINTS.email.send, { id }), body);
      if (r.data.queued) {
        const resetTime = new Date(r.data.resetAt).toLocaleTimeString(
          [], { hour: '2-digit', minute: '2-digit' }
        );
        toast.info(`Email queued. Rate limit resets at ${resetTime}.`);
      } else {
        toast.success('Email application sent successfully! 🎉');
      }
      loadList();
      setGenerated(null);
    } catch (err) {
      toast.error(err.message || 'Send failed. Check EMAIL_USER and EMAIL_PASS in backend .env');
    } finally { setSending(s => ({ ...s, [id]: false })); }
  };

  const saveEdit = async () => {
    if (!generated?.email_app_id) return;
    try {
      await api.put(buildUrl(ENDPOINTS.email.update, { id: generated.email_app_id }), {
        subject: generated.subject, body: generated.email_body, cover_letter: coverLetterText || generated.cover_letter
      });
      toast.success('Draft saved.');
      setEditing(false);
    } catch (err) {
      toast.error(err.message || 'Failed to save draft.');
    }
  };

  const submitOutcome = async (emailPerfId) => {
    const outcome = outcomes[emailPerfId];
    if (!outcome) { toast.error('Select an outcome first.'); return; }
    setSubmittingOutcome(s => ({ ...s, [emailPerfId]: true }));
    try {
      await api.post(buildUrl(ENDPOINTS.email.setOutcome, { id: emailPerfId }), { outcome });
      toast.success('Outcome saved! AI will learn from this.');
      setPendingOutcomes(ps => ps.filter(p => p.id !== emailPerfId));
    } catch (err) {
      toast.error(err.message || 'Failed.');
    } finally { setSubmittingOutcome(s => ({ ...s, [emailPerfId]: false })); }
  };

  return (
    <div>
      <SectionTitle sub="AI writes a personalized, 9/10+ professional email, black-and-white cover letter, and attaches your resume.">
        Email Application System
      </SectionTitle>

      {/* Generator Form */}
      <Card glow style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 16, textTransform: 'uppercase', letterSpacing: 1 }}>Generate Email Application</h2>
        <form onSubmit={generate} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <Input label="Company Name *" placeholder="Google" value={form.company_name} onChange={set('company_name')} required />
          <Input label="Role Applying For *" placeholder="Software Engineer Intern" value={form.role} onChange={set('role')} required />
          <Input label="Recipient Email *" type="email" placeholder="hr@google.com" value={form.recipient_email} onChange={set('recipient_email')} required />
          <Input label="Recipient Name (optional)" placeholder="e.g. Priya Sharma (auto-detected if blank)" value={form.recipient_name} onChange={set('recipient_name')} />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 }}>Outreach Context</label>
            <select value={form.outreach_context} onChange={set('outreach_context')}
              style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px', color: 'var(--text-primary)', fontSize: 14, fontFamily: 'var(--font-sans)', outline: 'none', cursor: 'pointer' }}>
              <option value="direct_application">Direct Job Application</option>
              <option value="recruiter_outreach">Recruiter / Talent Partner Outreach</option>
              <option value="referral_request">Employee Referral Request</option>
              <option value="internship_inquiry">Internship / Student Inquiry</option>
              <option value="hiring_manager_intro">Hiring Manager Technical Introduction</option>
              <option value="application_followup">Application Follow-up</option>
            </select>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 }}>Tone / Personality</label>
            <select value={form.personality} onChange={set('personality')}
              style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px', color: 'var(--text-primary)', fontSize: 14, fontFamily: 'var(--font-sans)', outline: 'none', cursor: 'pointer' }}>
              <option value="formal_confident">Formal + Confident (Default)</option>
              <option value="friendly_professional">Friendly + Professional</option>
              <option value="concise_direct">Concise + Direct</option>
              <option value="formal">Formal</option>
              <option value="confident">Confident</option>
            </select>
          </div>

          <div style={{ gridColumn: '1/-1' }}>
            <Input label="Company Info (optional)" placeholder="Any context about the company, team projects, or job listing" value={form.company_info} onChange={set('company_info')} />
          </div>

          <div style={{ gridColumn: '1/-1' }}>
            <Btn type="submit" loading={generating} size="lg">
              <Mail size={16} /> {generating ? 'AI is crafting your application...' : 'Generate Application'}
            </Btn>
          </div>
        </form>
      </Card>

      {/* Generated Preview */}
      {generating && (
        <div style={{ marginBottom: 24 }}>
          <AIThinking active messages={[
            'Reviewing candidate projects & verified skills…',
            'Selecting context-aligned outreach angle…',
            'Drafting mandatory personalized greeting…',
            'Crafting 9/10+ natural email copy (no AI clichés)…',
            'Formatting monochrome black & white cover letter…',
            'Preparing document attachments…',
          ]} />
        </div>
      )}

      {generated && (
        <Card style={{ marginBottom: 28 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <h3 style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: 16 }}>Generated Application</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <Btn variant="ghost" size="sm" onClick={() => setEditing(e => !e)}><Edit3 size={13} /> {editing ? 'Cancel' : 'Edit'}</Btn>
              {editing && <Btn variant="success" size="sm" onClick={saveEdit}>Save Draft</Btn>}
              <Btn variant="primary" size="sm" loading={sending[generated.email_app_id]} onClick={() => send(generated.email_app_id)}>
                <Send size={13} /> Send Email
              </Btn>
            </div>
          </div>

          {/* Suggested roles — selectable to regenerate with different role */}
          {generated.suggested_roles?.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <p style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 8 }}>
                AI also suggests these roles — click to regenerate:
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {generated.suggested_roles.map(r => (
                  <button key={r} onClick={() => {
                    setForm(f => ({ ...f, role: r }));
                    setGenerated(null);
                  }} style={{
                    padding: '5px 14px', borderRadius: 20, fontSize: 12, fontWeight: 600,
                    cursor: 'pointer', border: '1px solid rgba(37,99,235,0.3)',
                    background: 'var(--accent-subtle)', color: 'var(--accent)',
                    fontFamily: 'var(--font-sans)', transition: 'all 0.15s'
                  }}>
                    {r} ↻
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Subject */}
          <div style={{ marginBottom: 14 }}>
            <p style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 4 }}>Subject</p>
            {editing
              ? <input value={generated.subject} onChange={e => setGenerated(g => ({ ...g, subject: e.target.value }))}
                  style={{ width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', color: 'var(--text-primary)', fontSize: 14, fontFamily: 'var(--font-sans)', outline: 'none' }} />
              : <p style={{ fontSize: 14, color: 'var(--text-primary)', fontWeight: 600 }}>{generated.subject}</p>
            }
          </div>

          {/* Email Body */}
          <div style={{ marginBottom: 14 }}>
            <p style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase', marginBottom: 8 }}>Email Body</p>
            {editing
              ? <textarea value={generated.email_body} onChange={e => setGenerated(g => ({ ...g, email_body: e.target.value }))}
                  style={{ width: '100%', minHeight: 200, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', color: 'var(--text-primary)', fontSize: 13, fontFamily: 'var(--font-mono)', outline: 'none', resize: 'vertical' }} />
              : <div style={{ background: 'var(--bg-alt)', border: '1px solid var(--border)', borderRadius: 8, padding: '14px 16px', color: 'var(--text-primary)' }}>
                  {/* Safe HTML render */}
                  <div dangerouslySetInnerHTML={{
                    __html: (generated.email_body || '')
                      .replace(/<script[\s\S]*?<\/script>/gi, '')
                      .replace(/on\w+="[^"]*"/gi, '')
                      .replace(/javascript:/gi, '')
                  }} />
                </div>
            }
          </div>

          {/* Cover Letter Section — Monochrome Standard */}
          <div style={{ marginTop: 24, border: '1px solid var(--border)', borderRadius: 10, padding: 18, background: 'var(--bg-alt)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: 15 }}>📄 Cover Letter</span>
                <div style={{ display: 'inline-flex', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 6, padding: 2 }}>
                  <button
                    type="button"
                    onClick={() => setCoverLetterTab('preview')}
                    style={{
                      padding: '4px 10px', fontSize: 12, borderRadius: 4, border: 'none', cursor: 'pointer',
                      background: coverLetterTab === 'preview' ? 'var(--accent)' : 'transparent',
                      color: coverLetterTab === 'preview' ? '#fff' : 'var(--text-secondary)',
                      display: 'flex', alignItems: 'center', gap: 4, fontFamily: 'inherit'
                    }}>
                    <Eye size={12} /> Document Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setCoverLetterTab('edit')}
                    style={{
                      padding: '4px 10px', fontSize: 12, borderRadius: 4, border: 'none', cursor: 'pointer',
                      background: coverLetterTab === 'edit' ? 'var(--accent)' : 'transparent',
                      color: coverLetterTab === 'edit' ? '#fff' : 'var(--text-secondary)',
                      display: 'flex', alignItems: 'center', gap: 4, fontFamily: 'inherit'
                    }}>
                    <FileText size={12} /> Edit Text
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {generated.cover_letter_pdf_url && (
                  <button
                    type="button"
                    onClick={downloadCoverLetter}
                    style={{
                      padding: '6px 12px', borderRadius: 6, fontSize: 12,
                      border: '1px solid var(--border)', cursor: 'pointer',
                      background: 'var(--surface)', color: 'var(--text-primary)',
                      display: 'flex', alignItems: 'center', gap: 6,
                      fontFamily: 'inherit', fontWeight: 600
                    }}>
                    <Download size={13} /> Download PDF
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setAttachCoverLetter(true)}
                  style={{
                    padding: '6px 12px', borderRadius: 6, fontSize: 12,
                    cursor: 'pointer',
                    background: attachCoverLetter ? 'var(--accent)' : 'var(--surface)',
                    color: attachCoverLetter ? '#fff' : 'var(--text-secondary)',
                    border: '1px solid var(--border)',
                    fontWeight: attachCoverLetter ? 700 : 400,
                    fontFamily: 'inherit',
                  }}>
                  ✓ Attach as PDF
                </button>
                <button
                  type="button"
                  onClick={() => setAttachCoverLetter(false)}
                  style={{
                    padding: '6px 12px', borderRadius: 6, fontSize: 12,
                    cursor: 'pointer',
                    background: !attachCoverLetter ? 'var(--danger)' : 'var(--surface)',
                    color: !attachCoverLetter ? '#fff' : 'var(--text-secondary)',
                    border: '1px solid var(--border)',
                    fontWeight: !attachCoverLetter ? 700 : 400,
                    fontFamily: 'inherit',
                  }}>
                  ✗ Don't Attach
                </button>
              </div>
            </div>

            {/* TAB 1: Real-time Document Preview (Strict Monochrome Black & White) */}
            {coverLetterTab === 'preview' && (
              <div style={{
                background: '#FFFFFF',
                color: '#000000',
                padding: '36px 42px',
                borderRadius: '6px',
                border: '1px solid #000000',
                boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
                fontFamily: 'Helvetica, Arial, sans-serif',
                boxSizing: 'border-box'
              }}>
                {/* 1. Header: Full Name */}
                <div style={{ fontSize: '24px', fontWeight: '800', color: '#000000', marginBottom: '4px' }}>
                  {candidateName}
                </div>

                {/* 2. Contact details line */}
                <div style={{ fontSize: '12px', color: '#000000', marginBottom: '14px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {[candidateEmail, candidatePhone, candidateLocation, candidateLinkedIn && 'LinkedIn', candidateGitHub && 'GitHub', candidatePortfolio && 'Portfolio'].filter(Boolean).map((item, i, arr) => (
                    <span key={i} style={{ display: 'inline-flex', alignItems: 'center' }}>
                      <span>{item}</span>
                      {i < arr.length - 1 && <span style={{ marginLeft: 8, color: '#000000' }}>|</span>}
                    </span>
                  ))}
                </div>

                {/* 3. Solid black divider line */}
                <div style={{ borderBottom: '1px solid #000000', marginBottom: '18px' }} />

                {/* 4. Date & Target line */}
                <div style={{ fontSize: '13px', color: '#000000', marginBottom: '14px' }}>
                  <div>{new Date().toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
                  {(form.role || form.company_name) && (
                    <div style={{ fontWeight: '700', marginTop: '2px' }}>
                      Application for: {form.role} {form.company_name ? `at ${form.company_name}` : ''}
                    </div>
                  )}
                </div>

                {/* 5. Salutation: strictly "Dear Sir" */}
                <div style={{ fontSize: '14px', fontWeight: '700', color: '#000000', marginBottom: '14px' }}>
                  Dear Sir
                </div>

                {/* 6. Body Paragraphs */}
                {(() => {
                  let cleaned = (coverLetterText || '')
                    .replace(/^(dear\s+(sir\s*,\s*madam|sir\s*\/\s*madam|sir|madam|hiring\s+manager)[,:\s]*)/i, '')
                    .trim();
                  cleaned = cleaned.replace(/\n\s*(sincerely|best\s+regards)[\s\S]*$/i, '').trim();
                  const paras = cleaned.split(/\n\n+/).map(p => p.trim()).filter(Boolean);

                  return paras.map((p, idx) => (
                    <p key={idx} style={{ fontSize: '13px', lineHeight: '1.75', color: '#000000', marginBottom: '12px', margin: '0 0 12px 0' }}>
                      {p}
                    </p>
                  ));
                })()}

                {/* 7. Closing */}
                <div style={{ marginTop: '20px', color: '#000000', fontSize: '13.5px' }}>
                  <div>Sincerely,</div>
                  <div style={{ fontWeight: '700', fontSize: '14.5px', marginTop: '14px' }}>
                    {candidateName}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: Textarea Editor */}
            {coverLetterTab === 'edit' && (
              <textarea
                value={coverLetterText}
                onChange={e => setCoverLetterText(e.target.value)}
                rows={12}
                style={{
                  width: '100%', background: 'var(--surface)', color: 'var(--text-primary)',
                  border: '1px solid var(--border)', borderRadius: 8,
                  padding: '12px 14px', fontSize: 13, lineHeight: 1.7,
                  fontFamily: 'var(--font-sans)', resize: 'vertical', boxSizing: 'border-box',
                  outline: 'none',
                }}
              />
            )}

            {attachCoverLetter && (
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 10 }}>
                ✓ Cover letter will be attached as a monochrome black & white PDF alongside your resume.
              </p>
            )}
            {!attachCoverLetter && (
              <p style={{ fontSize: 12, color: 'var(--danger)', marginTop: 10 }}>
                ✗ Cover letter will NOT be attached to this application.
              </p>
            )}
          </div>
        </Card>
      )}

      {/* Pending outcome notifications */}
      {pendingOutcomes.length > 0 && (
        <Card style={{ marginBottom: 24, border: '1px solid rgba(245,158,11,0.35)', background: '#fffbeb' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, color: '#b45309', margin: 0 }}>
              ⚠️ {pendingOutcomes.length} email{pendingOutcomes.length > 1 ? 's' : ''} awaiting outcome — mark to improve AI
            </h3>
            <Btn variant="ghost" size="sm" onClick={() => navigate('/email-analytics')}><TrendingUp size={13} /> Full Analytics</Btn>
          </div>
          {pendingOutcomes.slice(0, 3).map(ep => (
            <div key={ep.id} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px', marginBottom: 8 }}>
              <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 600, marginBottom: 6 }}>{ep.role} at {ep.company_name}</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 8, fontStyle: 'italic' }}>"{ep.subject}"</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {OUTCOMES.map(o => (
                  <button key={o.value} onClick={() => setOutcomes(prev => ({ ...prev, [ep.id]: o.value }))}
                    style={{ padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 600, cursor: 'pointer', border: '1px solid var(--border)', fontFamily: 'var(--font-sans)', transition: 'all 0.15s', background: outcomes[ep.id] === o.value ? o.color : 'var(--surface)', color: outcomes[ep.id] === o.value ? '#fff' : 'var(--text-secondary)' }}>
                    {o.label}
                  </button>
                ))}
                <Btn size="sm" loading={submittingOutcome[ep.id]} onClick={() => submitOutcome(ep.id)}>Save</Btn>
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* Email History */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <h2 style={{ fontFamily: 'var(--font-sans)', fontWeight: 700, fontSize: 16, color: 'var(--text-primary)', margin: 0 }}>
          Email History <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 400 }}>({emailPagination.total})</span>
        </h2>
      </div>
      {loadingList ? <Loader /> : emailApps.length === 0 ? (
        <Empty icon={Mail} title="No email applications yet" sub="Generate and send your first email application above." />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {emailApps.map(app => (
            <Card key={app.id} style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
              <div style={{ width: 40, height: 40, borderRadius: 10, background: app.status === 'sent' ? 'rgba(34,197,94,0.15)' : 'var(--accent-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                {app.status === 'sent' ? <CheckCircle size={18} color="#16a34a" /> : <Mail size={18} color="var(--accent)" />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: 14 }}>{app.role} at {app.company_name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>To: {app.recipient_email}</div>
              </div>
              <Badge color={app.status === 'sent' ? 'green' : 'blue'}>{app.status?.toUpperCase()}</Badge>
              {app.status !== 'sent' && (
                <Btn variant="primary" size="sm" loading={sending[app.id]} onClick={() => send(app.id)}>
                  <Send size={13} /> Send
                </Btn>
              )}
              {app.sent_at && (
                <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>
                  {new Date(app.sent_at).toLocaleDateString()}
                </span>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* Email History Pagination */}
      {emailPagination.pages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 16 }}>
          <Btn variant="ghost" size="sm" disabled={emailPage <= 1} onClick={() => setEmailPage(p => p - 1)}>← Prev</Btn>
          <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>{emailPage} / {emailPagination.pages}</span>
          <Btn variant="ghost" size="sm" disabled={emailPage >= emailPagination.pages} onClick={() => setEmailPage(p => p + 1)}>Next →</Btn>
        </div>
      )}
    </div>
  );
}
