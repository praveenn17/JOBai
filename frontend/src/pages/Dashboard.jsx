import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Crosshair, SendHorizonal, Mail, TrendingUp, Clock, Brain, Sparkles, Compass, ArrowRight } from 'lucide-react';
import api from '../services/api';
import { ENDPOINTS } from '../services/endpoints';
import useAuthStore from '../store/authStore';
import { Card, StatCard, Badge, Btn, Skeleton } from '../components/UI';

export default function Dashboard() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get(ENDPOINTS.applications.stats),
      api.get(ENDPOINTS.applications.logs),
      api.get(ENDPOINTS.feedback.pending),
    ]).then(([s, l, fp]) => {
      setStats({ ...s.data, feedback_pending: fp.data.count || 0 });
      setLogs(l.data.logs?.slice(0, 8) || []);
    }).catch(err => {
      console.error('Dashboard load error:', err.message);
    }).finally(() => setLoading(false));
  }, []);

  const logColor = (status) => ({ success: 'green', error: 'red', info: 'info', warning: 'yellow' }[status] || 'gray');

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <Skeleton height={168} radius="var(--r-xl)" />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(190px,1fr))', gap: 16 }}>
          {[1, 2, 3, 4].map(n => <Skeleton key={n} height={96} radius="var(--r-lg)" />)}
        </div>
        <Skeleton height={180} radius="var(--r-lg)" />
      </div>
    );
  }

  const quickActions = [
    { label: 'Upload Resume',      icon: FileText,      path: '/resume',      color: '#F2630F' },
    { label: 'Discover Jobs',      icon: Compass,       path: '/discover',    color: '#D44F05' },
    { label: 'Match Jobs',         icon: Crosshair,     path: '/match',       color: '#B14A0A' },
    { label: 'Track Applications', icon: SendHorizonal, path: '/applications', color: '#1E6B2E' },
    { label: 'Email Apply',        icon: Mail,          path: '/email',       color: '#8A5A00' },
    { label: 'Feedback & AI',      icon: Brain,         path: '/feedback',    color: '#9C4221' },
  ];

  const firstName = user?.name?.split(' ')[0] || 'there';

  return (
    <div>
      {/* Dark Espresso-Brown Welcome Banner with Rising Orange Glow */}
      <div
        className="warm-grid-dark"
        style={{
          position     : 'relative',
          overflow     : 'hidden',
          borderRadius : 'var(--r-xl)',
          padding      : '34px 32px',
          marginBottom : 26,
          background   : 'linear-gradient(180deg, #1C0C05 0%, #2D1307 58%, #3A1A0A 100%)',
          border       : '1px solid rgba(255, 211, 179, 0.2)',
          boxShadow    : 'var(--shadow-lg)',
          color        : '#FAF6F1',
        }}
      >
        <div
          aria-hidden="true"
          style={{
            position     : 'absolute',
            left         : '50%',
            bottom       : '-130px',
            width        : '110%',
            height       : '260px',
            background   : 'radial-gradient(ellipse at 50% 60%, rgba(255, 122, 31, 0.78) 0%, rgba(242, 99, 15, 0.38) 40%, rgba(58, 26, 10, 0) 75%)',
            filter       : 'blur(30px)',
            pointerEvents: 'none',
            animation    : 'warmBreathe 8s ease-in-out infinite',
          }}
        />
        <span aria-hidden="true" style={{ position: 'absolute', top: 12, left: 16, color: 'rgba(255,233,216,0.35)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>+</span>
        <span aria-hidden="true" style={{ position: 'absolute', top: 12, right: 16, color: 'rgba(255,233,216,0.35)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>+</span>
        <span aria-hidden="true" style={{ position: 'absolute', bottom: 12, left: 16, color: 'rgba(255,233,216,0.45)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>+</span>
        <span aria-hidden="true" style={{ position: 'absolute', bottom: 12, right: 16, color: 'rgba(255,233,216,0.45)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>+</span>

        <div style={{ position: 'relative', zIndex: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 20 }}>
          <div style={{ maxWidth: 600 }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              padding: '4px 12px', borderRadius: 'var(--r-pill)',
              background: 'rgba(255, 233, 216, 0.14)', border: '1px solid rgba(255, 211, 179, 0.28)',
              color: '#FFD3B3', fontSize: 12, fontWeight: 700, marginBottom: 12,
            }}>
              <Sparkles size={13} color="#FF7A1F" /> Career Command Center
            </div>
            <h1 style={{
              fontFamily   : 'var(--font-heading)',
              fontWeight   : 800,
              fontSize     : 'clamp(1.65rem, 3vw, 2.35rem)',
              color        : '#FAF6F1',
              letterSpacing: '-0.03em',
              lineHeight   : 1.1,
              margin       : '0 0 8px',
            }}>
              Welcome back, {firstName}.
            </h1>
            <p style={{ color: 'rgba(255, 233, 216, 0.85)', fontSize: 14.5, margin: 0, lineHeight: 1.55 }}>
              Discover verified jobs, optimize your resume for ATS, and track every outreach effort from one warm workspace.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Btn onClick={() => navigate('/discover')}>
              <Compass size={15} /> Discover Jobs <ArrowRight size={14} />
            </Btn>
            <Btn
              variant="secondary"
              style={{ background: 'rgba(250, 246, 241, 0.94)', color: '#2A1408', borderColor: 'rgba(255,211,179,0.5)' }}
              onClick={() => navigate('/match')}
            >
              <Crosshair size={15} /> Match Resume
            </Btn>
          </div>
        </div>
      </div>

      {/* Stats Grid (Warm gradient StatCards with count-up) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 16, marginBottom: 26 }}>
        <StatCard label="Jobs Analyzed"   value={stats?.jobs_analyzed || 0}          icon={Crosshair}     color="#F2630F" />
        <StatCard label="Applications"    value={stats?.total || 0}                   icon={SendHorizonal} color="#B14A0A" />
        <StatCard label="Applied"         value={stats?.applied || 0}                 icon={TrendingUp}    color="#1E6B2E" />
        <StatCard label="Avg Match Score" value={`${stats?.avg_match_score || 0}%`}   icon={TrendingUp}    color="#D44F05" />
        <StatCard label="Email Sent"      value={stats?.email_apps || 0}              icon={Mail}          color="#9C4221" />
        <StatCard label="Resumes"         value={stats?.resumes_count || 0}           icon={FileText}      color="#8A5A00" />
        <StatCard
          label="Feedback Due"
          value={stats?.feedback_pending || 0}
          icon={Brain}
          color={stats?.feedback_pending > 0 ? '#F2630F' : '#7A5C49'}
          sub={stats?.feedback_pending > 0 ? 'Click to submit' : 'All up to date'}
        />
      </div>

      {/* Quick Actions */}
      <Card glow corners style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 16, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
          Quick Actions
        </h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          {quickActions.map(({ label, icon: Icon, path, color }) => (
            <button
              key={path}
              onClick={() => navigate(path)}
              style={{
                background  : 'var(--surface)',
                border      : '1px solid var(--border)',
                borderRadius: 'var(--r-md)',
                padding     : '18px 14px',
                display     : 'flex',
                flexDirection: 'column',
                alignItems  : 'center',
                gap         : 10,
                cursor      : 'pointer',
                color       : 'var(--text-primary)',
                fontFamily  : 'var(--font-body)',
                fontWeight  : 700,
                fontSize    : 13.5,
                boxShadow   : 'var(--shadow-xs)',
                transition  : 'transform var(--t-fast) var(--ease-out), box-shadow var(--t-fast), border-color var(--t-fast), background var(--t-fast)',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.transform = 'translateY(-3px)';
                e.currentTarget.style.background = 'var(--peach-100)';
                e.currentTarget.style.borderColor = 'var(--orange-400)';
                e.currentTarget.style.boxShadow = 'var(--shadow-sm)';
              }}
              onMouseLeave={e => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.background = 'var(--surface)';
                e.currentTarget.style.borderColor = 'var(--border)';
                e.currentTarget.style.boxShadow = 'var(--shadow-xs)';
              }}
            >
              <div style={{
                width: 42, height: 42, borderRadius: 'var(--r-sm)',
                background: `color-mix(in srgb, ${color} 14%, #FAF6F1)`,
                border: `1px solid color-mix(in srgb, ${color} 26%, transparent)`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <Icon size={20} color={color} />
              </div>
              {label}
            </button>
          ))}
        </div>
      </Card>

      {/* Activity Log */}
      <Card>
        <h2 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 16, textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Clock size={15} color="var(--orange-500)" /> Recent Activity
        </h2>
        {logs.length === 0 ? (
          <p style={{ color: 'var(--text-tertiary)', fontSize: 13.5, padding: '18px 0' }}>
            No activity yet. Start by uploading your resume.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {logs.map(log => (
              <div key={log.id} style={{
                display     : 'flex',
                alignItems  : 'center',
                gap         : 12,
                padding     : '12px 16px',
                background  : 'var(--cream)',
                borderRadius: 'var(--r-sm)',
                border      : '1px solid var(--border)',
                flexWrap    : 'wrap',
              }}>
                <Badge color={logColor(log.status)}>{log.type}</Badge>
                <span style={{ flex: 1, fontSize: 13.5, color: 'var(--text-primary)', fontWeight: 500, minWidth: 160 }}>
                  {log.details}
                </span>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
                  {new Date(log.created_at).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
