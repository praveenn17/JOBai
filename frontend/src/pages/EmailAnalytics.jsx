import React, { useEffect, useState } from 'react';
import { TrendingUp, Mail, CheckCircle, XCircle, Clock, Brain, RefreshCw, ChevronRight, Zap, MessageSquare } from 'lucide-react';
import api from '../services/api';
import { ENDPOINTS, buildUrl } from '../services/endpoints';
import { Card, Btn, SectionTitle, Badge, StatCard, Alert } from '../components/UI';
import { useToast } from '../components/Toast';
import { AIThinking } from '../components/Progress';
import Loader from '../components/Loader';

const OUTCOME_BUTTONS = [
  { value: 'interview',   label: '✓ Got Interview',  color: '#dcfce7', border: '#86efac', text: '#15803d' },
  { value: 'rejected',    label: '✗ Rejected',       color: '#fee2e2', border: '#fca5a5', text: '#b91c1c' },
  { value: 'no_response', label: '— No Response',    color: '#fef3c7', border: '#fde68a', text: '#b45309' },
];

export default function EmailAnalytics() {
  const [metrics, setMetrics]   = useState(null);
  const [pending, setPending]   = useState([]);
  const [loading, setLoading]   = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSub]    = useState({});
  const toast = useToast();

  const load = async () => {
    setLoading(true);
    try {
      const [m, p] = await Promise.all([
        api.get(ENDPOINTS.email.analytics),
        api.get(ENDPOINTS.email.pendingOutcomes),
      ]);
      setMetrics(m.data);
      setPending(p.data.pending || []);
    } catch {}
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const submitOutcome = async (emailPerfId, outcome) => {
    if (!outcome) { toast.error('Select an outcome first.'); return; }
    setSub(s => ({ ...s, [emailPerfId]: true }));
    // Immediately remove that card from the pending list without a page reload (update local state)
    setPending(ps => ps.filter(p => p.id !== emailPerfId));
    try {
      await api.post(buildUrl(ENDPOINTS.email.setOutcome, { id: emailPerfId }), { outcome });
      toast.success('Outcome saved! AI will learn from this.');
      api.get(ENDPOINTS.email.analytics).then(m => setMetrics(m.data)).catch(() => {});
    } catch (err) {
      toast.error(err.message || 'Failed to save.');
      await load();
    } finally { setSub(s => ({ ...s, [emailPerfId]: false })); }
  };

  const analyzeNow = async () => {
    setAnalyzing(true);
    try {
      const r = await api.post(ENDPOINTS.email.analyzeNow);
      toast.success('Analysis complete! Strategy updated.');
      await load();
    } catch (err) {
      toast.error(err.message || 'Need at least 5 emails with outcomes.');
    } finally { setAnalyzing(false); }
  };

  const rateColor = (pct) => pct >= 30 ? '#22c55e' : pct >= 15 ? '#f59e0b' : '#ef4444';

  if (loading) return <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 60 }}><Loader /></div>;

  const s = metrics?.strategy;

  return (
    <div>
      <div className="warm-page-header">
        <SectionTitle sub="Mark email outcomes. AI learns and improves every 10 emails automatically.">
          Email Intelligence
        </SectionTitle>
        <div className="warm-header-actions">
          <Btn
            variant="ghost"
            size="sm"
            onClick={load}
            title="Refresh"
            style={{ width: 44, height: 44, padding: 0, borderRadius: 999, alignSelf: 'center', flexShrink: 0 }}
          >
            <RefreshCw size={16} />
          </Btn>
          <Btn
            variant="ghost"
            size="sm"
            loading={analyzing}
            onClick={analyzeNow}
            style={{ height: 44, padding: '0 20px', borderRadius: 999, alignSelf: 'center', flexShrink: 0 }}
          >
            <Brain size={15} /> Analyze Now
          </Btn>
        </div>
      </div>

      {pending.length > 0 && (
        <Alert type="warning" style={{ marginBottom: 20 }}>
          You have {pending.length} email(s) waiting for outcome — recording them improves your AI strategy.
        </Alert>
      )}

      {/* Metrics row */}
      {metrics?.rates && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14, marginBottom: 24 }}>
          <StatCard label="Emails Sent"      value={metrics.totals?.sent || 0}            icon={Mail}          color="#F2630F" />
          <StatCard label="Acceptance Rate"  value={`${metrics.rates.acceptance_rate}%`}  icon={CheckCircle}   color="#1E6B2E" />
          <StatCard label="Response Rate"    value={`${metrics.rates.response_rate}%`}    icon={MessageSquare} color="#D44F05" />
          <StatCard label="Ignore Rate"      value={`${metrics.rates.ignore_rate}%`}      icon={Clock}         color="#8A5A00" />
          <StatCard label="Pending Feedback" value={metrics.totals?.pending || 0}         icon={RefreshCw}     color="#3A1A0A" />
        </div>
      )}

      {/* Pending outcomes */}
      {pending.length > 0 && (
        <Card style={{ marginBottom: 24, border: '1px solid rgba(245,158,11,0.35)', background: '#fffbeb' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
            <Clock size={15} color="#d97706" />
            <h2 style={{ fontSize: 15, fontWeight: 700, color: '#b45309', margin: 0 }}>
              {pending.length} email{pending.length > 1 ? 's' : ''} awaiting outcome
            </h2>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {pending.map(ep => (
              <div key={ep.id} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                  <div style={{ minWidth: 240, flex: 1 }}>
                    <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: 14 }}>{ep.role} at {ep.company_name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                      To: {ep.recipient_email} · Sent: {new Date(ep.sent_at).toLocaleDateString()} · Template #{(ep.template_id || 0) + 1}
                    </div>
                    {ep.subject && (
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2, fontStyle: 'italic' }}>
                        "{ep.subject}"
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {OUTCOME_BUTTONS.map(btn => (
                      <button
                        key={btn.value}
                        type="button"
                        disabled={submitting[ep.id]}
                        onClick={() => submitOutcome(ep.id, btn.value)}
                        style={{
                          minHeight: 40,
                          padding: '8px 16px',
                          borderRadius: 8,
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: submitting[ep.id] ? 'not-allowed' : 'pointer',
                          border: `1px solid ${btn.border}`,
                          fontFamily: 'var(--font-sans)',
                          background: btn.color,
                          color: btn.text,
                          transition: 'all 0.15s ease',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          opacity: submitting[ep.id] ? 0.6 : 1,
                        }}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {analyzing && <div style={{ marginBottom: 24 }}><AIThinking active messages={['Analyzing accepted emails…','Finding weak patterns…','Comparing subject lines…','Updating template weights…','Generating strategy…']} /></div>}

      {/* Current AI Strategy */}
      <Card style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: 1, display: 'flex', alignItems: 'center', gap: 8, margin: 0 }}>
            <Brain size={14} color="var(--accent)" /> AI-Learned Strategy
          </h2>
          {s?.last_analyzed && <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>Updated {new Date(s.last_analyzed).toLocaleDateString()}</span>}
        </div>

        {!s ? (
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            No strategy yet. Mark outcomes on at least 5 emails, then click "Analyze Now".
            {metrics?.next_analysis_at && <span style={{ color: 'var(--text-primary)' }}> {metrics.next_analysis_at}.</span>}
          </p>
        ) : (
          <div className="resp-grid-2">
            <div style={{ background: '#f0fdf4', borderRadius: 8, padding: 14, border: '1px solid rgba(34,197,94,0.25)' }}>
              <p style={{ fontSize: 11, color: '#16a34a', fontWeight: 700, textTransform: 'uppercase', marginBottom: 10 }}>What Works ✓</p>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 6 }}>Tone: <strong style={{ color: 'var(--text-primary)' }}>{s.best_tone?.replace(/_/g, ' ')}</strong></div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 6 }}>Personalization: <strong style={{ color: 'var(--text-primary)' }}>{s.best_personalization?.replace(/_/g, ' ')}</strong></div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 8 }}>Length: <strong style={{ color: 'var(--text-primary)' }}>{s.best_length_range} words</strong></div>
              {(s.promote_patterns || []).map((p, i) => (
                <div key={i} style={{ fontSize: 12, color: '#15803d', padding: '3px 8px', background: 'rgba(34,197,94,0.15)', borderRadius: 4, marginBottom: 4 }}>+ {p}</div>
              ))}
            </div>
            <div style={{ background: '#fef2f2', borderRadius: 8, padding: 14, border: '1px solid rgba(239,68,68,0.25)' }}>
              <p style={{ fontSize: 11, color: '#dc2626', fontWeight: 700, textTransform: 'uppercase', marginBottom: 10 }}>What to Avoid ✗</p>
              {(s.avoid_patterns || []).map((p, i) => (
                <div key={i} style={{ fontSize: 12, color: '#b91c1c', padding: '3px 8px', background: 'rgba(239,68,68,0.12)', borderRadius: 4, marginBottom: 4 }}>- {p}</div>
              ))}
              {s.best_opening_style && <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 8 }}>Best opening: {s.best_opening_style}</div>}
            </div>
          </div>
        )}
      </Card>

      {/* Template scores */}
      {(metrics?.template_scores || []).length > 0 && (
        <Card style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 14 }}>Template Performance</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {metrics.template_scores.map(t => {
              const pct = Math.round(t.performance_score || 0);
              return (
                <div key={t.template_id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary)', width: 100, flexShrink: 0 }}>Template #{t.template_id + 1}</span>
                  <div style={{ flex: 1, height: 8, background: 'var(--border)', borderRadius: 99, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${pct}%`, background: pct >= 50 ? 'var(--success)' : pct >= 30 ? 'var(--warning)' : 'var(--danger)', borderRadius: 99, transition: 'width 0.5s' }} />
                  </div>
                  <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)', width: 80, textAlign: 'right' }}>
                    {t.sent_count} sent · {t.accepted_count}✓
                  </span>
                  <Badge color={pct >= 50 ? 'green' : pct >= 30 ? 'yellow' : 'red'}>{pct}%</Badge>
                  <Badge color={t.weight >= 1.3 ? 'green' : t.weight >= 0.8 ? 'blue' : 'red'}>w={t.weight?.toFixed(1)}</Badge>
                </div>
              );
            })}
          </div>
          <p style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 10 }}>Weight determines how often each template is selected. High performers are used more frequently.</p>
        </Card>
      )}

      {/* Top subject lines */}
      {(metrics?.top_subjects || []).length > 0 && (
        <Card>
          <h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12 }}>Best Subject Lines</h2>
          {metrics.top_subjects.map((s, i) => (
            <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
              <span style={{ fontSize: 12, color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)', width: 20 }}>#{i + 1}</span>
              <span style={{ flex: 1, fontSize: 13, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.subject}</span>
              <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{s.response_count}/{s.sent_count} replies</span>
              <Badge color={s.performance_score >= 50 ? 'green' : 'gray'}>{s.performance_score}%</Badge>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
