import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Compass, ExternalLink, Search, RefreshCw, Bell, CheckCircle, Clock,
  BarChart2, Trash2, RotateCcw, MapPin, Building, AlertCircle, Zap
} from 'lucide-react';
import api from '../services/api';
import { ENDPOINTS, buildUrl } from '../services/endpoints';
import { Card, Btn, Input, SectionTitle, Badge, ScoreRing, Empty, Alert } from '../components/UI';
import { AIThinking } from '../components/Progress';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/Confirm';
import Loader from '../components/Loader';

export default function Discover() {
  const [prefs, setPrefs] = useState({
    preferred_roles: '', preferred_locations: 'Remote',
    job_types: 'Internship, Full-time', skills: '', min_salary: 0,
    daily_discovery_enabled: false
  });
  const [discovering, setDiscovering]   = useState(false);
  const [aiResult, setAiResult]         = useState(null);
  const [disclaimer, setDisclaimer]     = useState('');
  const [pendingJobs, setPendingJobs]   = useState([]);
  const [rejectedJobs, setRejectedJobs] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [providerCounts, setProviderCounts] = useState({});
  const [providerFilter, setProviderFilter] = useState('all');
  const [searchQuery, setSearchQuery]   = useState('');
  const [searchLocation, setSearchLocation] = useState('');
  const [loadingFeed, setLoadingFeed]   = useState(true);
  const [loadingRej, setLoadingRej]     = useState(false);
  const [saving, setSaving]             = useState(false);
  const [actioning, setActioning]       = useState({});
  const [restoring, setRestoring]       = useState({});
  const [tab, setTab]                   = useState('feed');

  const toast    = useToast();
  const confirm  = useConfirm();
  const navigate = useNavigate();

  // ── Load active feed ─────────────────────────────────────────────────────
  const loadFeed = useCallback(async (prov = providerFilter) => {
    setLoadingFeed(true);
    try {
      const params = { status: 'pending', limit: 50 };
      if (prov && prov !== 'all') params.provider = prov;
      const r = await api.get(ENDPOINTS.jobs.discoveredList, { params });
      setPendingJobs(r.data.jobs || []);
      setPendingCount(r.data.pending_count || 0);
      setProviderCounts(r.data.provider_counts || {});
    } catch {}
    finally { setLoadingFeed(false); }
  }, [providerFilter]);

  // ── Load rejected feed ───────────────────────────────────────────────────
  const loadRejected = useCallback(async () => {
    setLoadingRej(true);
    try {
      const r = await api.get(ENDPOINTS.jobs.discoveredRejected);
      setRejectedJobs(r.data.jobs || []);
    } catch {}
    finally { setLoadingRej(false); }
  }, []);

  useEffect(() => {
    loadFeed(providerFilter);
  }, [providerFilter, loadFeed]);

  useEffect(() => {
    api.get(ENDPOINTS.auth.me).then(r => {
      if (r.data.preferences) {
        const p = r.data.preferences;
        setPrefs({
          preferred_roles: p.preferred_roles || '',
          preferred_locations: p.preferred_locations || 'Remote',
          job_types: p.job_types || 'Internship, Full-time',
          skills: p.skills || '',
          min_salary: p.min_salary || 0,
          daily_discovery_enabled: !!p.daily_discovery_enabled
        });
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (tab === 'rejected') loadRejected();
  }, [tab, loadRejected]);

  const set = k => e => setPrefs(p => ({
    ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value
  }));

  const savePrefs = async () => {
    setSaving(true);
    try { await api.put(ENDPOINTS.auth.preferences, prefs); toast.success('Preferences saved.'); }
    catch { toast.error('Failed to save.'); }
    finally { setSaving(false); }
  };

  const discover = async (customQuery, customLocation) => {
    setDiscovering(true); setAiResult(null);
    try {
      const payload = {};
      const q = (typeof customQuery === 'string' ? customQuery : searchQuery).trim();
      const loc = (typeof customLocation === 'string' ? customLocation : searchLocation).trim();
      if (q) payload.query = q;
      if (loc) payload.location = loc;
      const r = await api.post(ENDPOINTS.jobs.discover, payload);
      setAiResult(r.data);
      if (r.data.disclaimer) setDisclaimer(r.data.disclaimer);
      const adzCount = r.data.sources?.adzuna?.count ?? 0;
      const remCount = r.data.sources?.remotive?.fetched ?? 0;
      toast.success(
        `Synced ${r.data.stored_count || 0} jobs (Remotive: ${remCount}, Adzuna: ${adzCount}).`
      );
      setProviderFilter('all');
      await loadFeed('all');
      setTab('feed');
    } catch (err) {
      toast.error(err.message || 'Discovery failed. Upload your resume first.');
    } finally { setDiscovering(false); }
  };

  // ── Analyze: pre-load job into Job Matcher ───────────────────────────────
  const analyzeJob = async (job) => {
    setActioning(a => ({ ...a, [job.id]: 'analyze' }));
    try {
      // Send job to Job Matcher for analysis and create jobs-table record
      const r = await api.post(buildUrl(ENDPOINTS.jobs.discoveredAct, { id: job.id }), { action: 'apply' });
      const jobId = r.data.job_id;
      setPendingJobs(js => js.filter(j => j.id !== job.id));
      setPendingCount(c => Math.max(0, c - 1));
      toast.success('Opening Job Matcher…');
      setTimeout(() => navigate(`/match?job_id=${jobId}`), 400);
    } catch (err) {
      toast.error(err.message || 'Action failed.');
    } finally { setActioning(a => ({ ...a, [job.id]: null })); }
  };

  // ── Apply: open external application URL directly ────────────────────────
  const openApply = (job) => {
    if (job.apply_url && job.apply_url.startsWith('http')) {
      window.open(job.apply_url, '_blank', 'noopener,noreferrer');
    } else {
      // No verified URL — open LinkedIn search as fallback
      const query = encodeURIComponent(`${job.title} ${job.company || ''}`);
      window.open(`https://www.linkedin.com/jobs/search/?keywords=${query}`, '_blank', 'noopener,noreferrer');
      toast.info('No direct application link. Opened a LinkedIn search instead.');
    }
  };

  // ── Reject ───────────────────────────────────────────────────────────────
  const rejectJob = async (id) => {
    setActioning(a => ({ ...a, [id]: 'reject' }));
    try {
      const r = await api.post(buildUrl(ENDPOINTS.jobs.discoveredAct, { id }), { action: 'reject' });
      toast.success(r.data.message);
      setPendingJobs(js => js.filter(j => j.id !== id));
      setPendingCount(c => Math.max(0, c - 1));
    } catch (err) {
      toast.error(err.message || 'Action failed.');
    } finally { setActioning(a => ({ ...a, [id]: null })); }
  };

  // ── Restore rejected job ─────────────────────────────────────────────────
  const restoreJob = async (id) => {
    setRestoring(r => ({ ...r, [id]: true }));
    try {
      const r = await api.post(buildUrl(ENDPOINTS.jobs.discoveredRestore, { id }));
      toast.success(r.data.message);
      setRejectedJobs(js => js.filter(j => j.id !== id));
      await loadFeed();
    } catch (err) {
      toast.error(err.message || 'Restore failed.');
    } finally { setRestoring(r => ({ ...r, [id]: false })); }
  };

  // ── Tab button ───────────────────────────────────────────────────────────
  const TabBtn = ({ val, label, count }) => (
    <button onClick={() => setTab(val)} style={{
      padding: '8px 20px', borderRadius: 8, fontFamily: 'var(--font-body)', fontWeight: 600,
      fontSize: 14, cursor: 'pointer', border: 'none', position: 'relative', transition: 'all 0.15s',
      background: tab === val ? 'var(--surface)' : 'transparent',
      color: tab === val ? 'var(--text-primary)' : 'var(--text-secondary)',
      boxShadow: tab === val ? 'var(--shadow-xs)' : 'none'
    }}>
      {label}
      {count > 0 && (
        <span style={{
          position: 'absolute', top: 3, right: 3, minWidth: 18, height: 18,
          borderRadius: 99, background: 'var(--red)', color: '#fff', fontSize: 10, fontWeight: 700,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px',
          fontFamily: 'var(--font-mono)'
        }}>{count > 9 ? '9+' : count}</span>
      )}
    </button>
  );

  // ── Job card for active feed ─────────────────────────────────────────────
  const stripTags = (html) => (html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const JobCard = ({ job }) => {
    const hasApplyUrl = job.apply_url && job.apply_url.startsWith('http');
    const isActioning = !!actioning[job.id];
    const cleanDesc = stripTags(job.description);
    const sourceLabel = job.source_attribution || (job.provider === 'adzuna' ? 'Adzuna' : 'Remotive');
    const isAdzuna = job.provider === 'adzuna';

    return (
      <Card style={{ border: '1px solid var(--border)', opacity: isActioning ? 0.6 : 1, transition: 'opacity 0.3s' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
          <ScoreRing score={job.match_estimate || 75} size={60} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-primary)', marginBottom: 4 }}>{job.title}</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 4, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {job.company && (
                <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Building size={11} /> {job.company}
                </span>
              )}
              {job.location && (
                <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <MapPin size={11} /> {job.location}
                </span>
              )}
            </div>
            {job.reason && (
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', fontStyle: 'italic', marginBottom: 8, lineHeight: 1.5 }}>
                {job.reason}
              </p>
            )}
            {cleanDesc.length > 20 && (
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8, lineHeight: 1.6 }}>
                {cleanDesc.length > 220 ? cleanDesc.slice(0, 220) + '…' : cleanDesc}
              </p>
            )}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <Badge color={isAdzuna ? 'purple' : 'blue'}>{sourceLabel}</Badge>
              {job.is_remote && <Badge color="green">Remote</Badge>}
              {job.salary_raw && <Badge color="gray">{job.salary_raw}</Badge>}
              <Badge color="yellow"><Clock size={10} style={{ display: 'inline', marginRight: 3 }} />Pending</Badge>
              {hasApplyUrl
                ? <Badge color="green">✓ Apply Link Available</Badge>
                : <Badge color="gray">No direct apply link</Badge>}
              <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>
                {new Date(job.publication_date || job.discovered_at).toLocaleDateString()}
              </span>
            </div>
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0, minWidth: 130 }}>
            {/* Analyze: sends to Job Matcher */}
            <Btn
              variant="primary" size="sm"
              loading={actioning[job.id] === 'analyze'}
              onClick={() => analyzeJob(job)}
              title="Open in Job Matcher to see resume analysis"
            >
              <BarChart2 size={13} /> Analyze
            </Btn>

            {/* Apply: open external URL */}
            <Btn
              variant="success" size="sm"
              onClick={() => openApply(job)}
              title={hasApplyUrl ? 'Open the job application page' : 'Search for this job on LinkedIn'}
            >
              <ExternalLink size={13} /> {hasApplyUrl ? 'Apply' : 'Find Job'}
            </Btn>

            {/* Reject */}
            <Btn
              variant="danger" size="sm"
              loading={actioning[job.id] === 'reject'}
              onClick={() => rejectJob(job.id)}
            >
              <Trash2 size={13} /> Reject
            </Btn>
          </div>
        </div>

        {/* Source attribution */}
        <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <AlertCircle size={11} color="var(--text-tertiary)" />
          <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
            Live listing via {sourceLabel}{job.description_is_snippet ? ' (preview snippet — open source link for full JD)' : ''}.
            {hasApplyUrl && (
              <a href={job.apply_url} target="_blank" rel="noreferrer"
                style={{ color: 'var(--accent)', marginLeft: 6, textDecoration: 'none' }}>
                View source ↗
              </a>
            )}
          </span>
        </div>
      </Card>
    );
  };

  return (
    <div>
      <div className="warm-page-header" style={{ marginBottom: 20 }}>
        <SectionTitle sub="Live job discovery across Remotive and Adzuna — synced to your feed for analysis and applying.">
          Job Discovery
        </SectionTitle>
        <div className="warm-header-actions">
          <Btn
            variant="ghost"
            size="sm"
            onClick={() => loadFeed(providerFilter)}
            title="Refresh feed"
            style={{ width: 44, height: 44, padding: 0, borderRadius: 999, alignSelf: 'center', flexShrink: 0 }}
          >
            <RefreshCw size={16} />
          </Btn>
        </div>
      </div>

      {/* Live Search Bar */}
      <Card style={{ marginBottom: 20, padding: 16 }}>
        <form
          onSubmit={(e) => { e.preventDefault(); discover(searchQuery, searchLocation); }}
          style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}
        >
          <div style={{ flex: '2 1 220px' }}>
            <Input
              label="Role / Keywords"
              placeholder="e.g. Full Stack Developer, React, ML Engineer"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div style={{ flex: '1 1 160px' }}>
            <Input
              label="Location (optional)"
              placeholder="e.g. Bangalore, Delhi, or leave blank"
              value={searchLocation}
              onChange={(e) => setSearchLocation(e.target.value)}
            />
          </div>
          <Btn type="submit" loading={discovering} size="md">
            <Search size={15} /> {discovering ? 'Searching…' : 'Search Jobs'}
          </Btn>
        </form>
      </Card>

      {/* Tabs */}
      <div style={{
        display: 'flex', gap: 4, background: 'var(--bg-alt)', borderRadius: 'var(--r-pill)', padding: 4,
        width: 'fit-content', maxWidth: '100%', overflowX: 'auto', marginBottom: 24, border: '1px solid var(--border)'
      }}>
        <TabBtn val="feed"     label="Job Feed"     count={pendingCount} />
        <TabBtn val="discover" label="Run Discovery" />
        <TabBtn val="rejected" label="Rejected Jobs" />
        <TabBtn val="settings" label="Preferences" />
      </div>

      {/* ── FEED TAB ───────────────────────────────────────────────────── */}
      {tab === 'feed' && (
        <div>
          {/* Provider Filter Pills */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
            {[
              { id: 'all',      label: `All Sources (${pendingCount})` },
              { id: 'remotive', label: `Remotive (${providerCounts.remotive || 0})` },
              { id: 'adzuna',   label: `Adzuna (${providerCounts.adzuna || 0})` },
            ].map(p => (
              <button
                key={p.id}
                onClick={() => setProviderFilter(p.id)}
                style={{
                  padding: '6px 14px',
                  borderRadius: 20,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'var(--font-body)',
                  border: '1px solid var(--border)',
                  background: providerFilter === p.id ? 'var(--accent)' : 'var(--surface)',
                  color: providerFilter === p.id ? '#fff' : 'var(--text-secondary)',
                  transition: 'all 0.15s',
                }}
              >
                {p.label}
              </button>
            ))}
          </div>

          {loadingFeed ? <Loader text="Loading feed…" /> :
          pendingJobs.length === 0 ? (
            <Empty icon={Bell} title="No pending jobs"
              sub="Search above or run Discovery to populate your feed from Remotive and Adzuna."
              action={
                <Btn onClick={() => discover()} loading={discovering}>
                  <Compass size={15} /> {discovering ? 'Discovering…' : 'Run Discovery'}
                </Btn>
              } />
          ) : (
            <div>
              {disclaimer && (
                <Alert type="warning" style={{ marginBottom: 16 }}>{disclaimer}</Alert>
              )}

              {/* Legend */}
              <Card style={{ marginBottom: 16, background: 'var(--accent-light)', border: '1px solid var(--peach-200)' }}>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, lineHeight: 1.7 }}>
                  <strong style={{ color: 'var(--text-primary)' }}>How to use your feed:</strong><br />
                  • <strong style={{ color: 'var(--accent)' }}>Analyze</strong> → Opens Job Matcher to compare the job against your resume, see match score, and tailor your resume.<br />
                  • <strong style={{ color: 'var(--green)' }}>Apply / Find Job</strong> → Opens the external application page directly in a new tab.<br />
                  • <strong style={{ color: 'var(--red)' }}>Reject</strong> → Removes from feed and prevents this job from reappearing. Viewable under "Rejected Jobs".<br />
                  • Listings are fetched live from <strong>Remotive</strong> (remote jobs) and <strong>Adzuna</strong> (regional &amp; local jobs).
                </p>
              </Card>

              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 }}>
                Showing {pendingJobs.length} job{pendingJobs.length !== 1 ? 's' : ''} — analyze or apply to each one.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {pendingJobs.map(job => <JobCard key={job.id} job={job} />)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── DISCOVER TAB ─────────────────────────────────────────────── */}
      {tab === 'discover' && (
        <div>
          <Card style={{ marginBottom: 24 }}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <p style={{ fontSize: 14, color: 'var(--text-primary)', marginBottom: 4, fontWeight: 600 }}>Live Job Discovery (Remotive &amp; Adzuna)</p>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  Fetches matching remote jobs from Remotive and regional listings from Adzuna using your preferences and profile.
                </p>
              </div>
              <Btn onClick={() => discover()} loading={discovering} size="lg">
                <Compass size={16} /> {discovering ? 'Discovering…' : 'Discover Jobs Now'}
              </Btn>
            </div>
          </Card>

          {discovering && (
            <div style={{ marginBottom: 24 }}>
              <AIThinking active messages={[
                'Reading your resume…',
                'Matching skills to market demand…',
                'Identifying best-fit roles…',
                'Generating job leads…',
                'Storing in your feed…'
              ]} />
            </div>
          )}

          {aiResult && !discovering && (
            <div>
              {disclaimer && <Alert type="warning" style={{ marginBottom: 16 }}>{disclaimer}</Alert>}

              {aiResult.search_queries?.length > 0 && (
                <Card style={{ marginBottom: 16 }}>
                  <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: 1, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Search size={13} /> Search These on Job Boards
                  </h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {aiResult.search_queries.map((q, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: 13, background: 'var(--bg-alt)', border: '1px solid var(--border)', borderRadius: 6, padding: '7px 14px', flex: 1, color: 'var(--accent)' }}>"{q}"</div>
                        <a href={`https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(q)}`} target="_blank" rel="noreferrer">
                          <Btn variant="ghost" size="sm"><ExternalLink size={12} /> LinkedIn</Btn>
                        </a>
                        <a href={`https://internshala.com/internships/keywords-${encodeURIComponent(q)}`} target="_blank" rel="noreferrer">
                          <Btn variant="ghost" size="sm"><ExternalLink size={12} /> Internshala</Btn>
                        </a>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              {aiResult.tips && (
                <Card style={{ borderColor: 'rgba(245,158,11,0.35)', background: '#fffbeb' }}>
                  <p style={{ fontSize: 13, color: '#b45309', fontStyle: 'italic', lineHeight: 1.7, margin: 0 }}>
                    💡 <strong>AI Tip:</strong> {aiResult.tips}
                  </p>
                </Card>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── REJECTED TAB ─────────────────────────────────────────────── */}
      {tab === 'rejected' && (
        loadingRej ? <Loader text="Loading rejected jobs…" /> :
        rejectedJobs.length === 0 ? (
          <Empty icon={Trash2} title="No rejected jobs"
            sub="Jobs you reject from the Job Feed will appear here. You can restore them at any time." />
        ) : (
          <div>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 }}>
              {rejectedJobs.length} rejected job{rejectedJobs.length !== 1 ? 's' : ''} — restore any to move back to your feed.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {rejectedJobs.map(job => (
                <Card key={job.id} style={{ border: '1px solid var(--border)', opacity: 0.85 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-secondary)', marginBottom: 4 }}>{job.title}</div>
                      <div style={{ fontSize: 13, color: 'var(--text-tertiary)', marginBottom: 6, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                        {job.company && <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Building size={11} /> {job.company}</span>}
                        {job.location && <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><MapPin size={11} /> {job.location}</span>}
                      </div>
                      {job.reason && (
                        <p style={{ fontSize: 12, color: 'var(--text-secondary)', fontStyle: 'italic', marginBottom: 8, lineHeight: 1.5 }}>{job.reason}</p>
                      )}
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <Badge color="red">Rejected</Badge>
                        <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)', alignSelf: 'center' }}>
                          {job.actioned_at ? new Date(job.actioned_at).toLocaleDateString() : ''}
                        </span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
                      <Btn variant="ghost" size="sm" loading={restoring[job.id]} onClick={() => restoreJob(job.id)}>
                        <RotateCcw size={13} /> Restore
                      </Btn>
                      {job.apply_url && job.apply_url.startsWith('http') && (
                        <a href={job.apply_url} target="_blank" rel="noreferrer">
                          <Btn variant="ghost" size="sm"><ExternalLink size={12} /> View Job</Btn>
                        </a>
                      )}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )
      )}

      {/* ── PREFERENCES TAB ──────────────────────────────────────────── */}
      {tab === 'settings' && (
        <Card>
          <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 18, textTransform: 'uppercase', letterSpacing: 1 }}>
            Job Preferences
          </h2>
          <div className="resp-grid-2" style={{ marginBottom: 14 }}>
            <Input label="Preferred Roles" placeholder="Full Stack Developer, ML Engineer" value={prefs.preferred_roles} onChange={set('preferred_roles')} />
            <Input label="Locations" placeholder="Kota, Bangalore, Remote" value={prefs.preferred_locations} onChange={set('preferred_locations')} />
            <Input label="Job Types" placeholder="Internship, Full-time" value={prefs.job_types} onChange={set('job_types')} />
            <Input label="Key Skills" placeholder="React, Python, Node.js" value={prefs.skills} onChange={set('skills')} />
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', marginBottom: 16, fontSize: 14, color: 'var(--text-primary)' }}>
            <input type="checkbox" checked={prefs.daily_discovery_enabled} onChange={set('daily_discovery_enabled')}
              style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} />
            Enable automatic daily discovery at 4:00 PM IST
          </label>
          <Btn loading={saving} onClick={savePrefs}><CheckCircle size={14} /> Save Preferences</Btn>
        </Card>
      )}
    </div>
  );
}
