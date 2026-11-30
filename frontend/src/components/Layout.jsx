/**
 * Layout.jsx — Application shell
 * Light-theme sidebar navigation with responsive collapse.
 */
import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard, FileText, Crosshair, SendHorizonal, Mail, Compass,
  LogOut, Menu, X, Zap, Settings, Brain, WifiOff, Shield, BarChart2,
  Scissors, CheckCircle, FileOutput, ScanSearch, ChevronLeft,
} from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import { useToast } from './Toast';
import api from '../services/api';
import { ENDPOINTS } from '../services/endpoints';
import NotificationBell from './NotificationBell';

const NAV_GROUPS = [
  {
    label: 'Overview',
    items: [
      { to: '/',                icon: LayoutDashboard, label: 'Dashboard', exact: true },
    ],
  },
  {
    label: 'Resume',
    items: [
      { to: '/resume',          icon: FileText,    label: 'My Resume' },
      { to: '/resume-builder',  icon: FileOutput,  label: 'Builder' },
      { to: '/resume-analyzer', icon: ScanSearch,  label: 'Analyzer' },
      { to: '/resume-tailor',   icon: Scissors,    label: 'Tailor' },
    ],
  },
  {
    label: 'Jobs',
    items: [
      { to: '/match',           icon: Crosshair,   label: 'Job Matcher' },
      { to: '/discover',        icon: Compass,     label: 'Discover Jobs' },
      { to: '/eligibility',     icon: CheckCircle, label: 'Eligibility' },
    ],
  },
  {
    label: 'Applications',
    items: [
      { to: '/applications',    icon: SendHorizonal, label: 'Applications' },
      { to: '/email',           icon: Mail,          label: 'Email Apply' },
      { to: '/email-analytics', icon: BarChart2,     label: 'Email AI' },
    ],
  },
  {
    label: 'AI Tools',
    items: [
      { to: '/feedback',        icon: Brain,       label: 'AI Feedback' },
      { to: '/limits',          icon: Shield,      label: 'Rate Limits' },
    ],
  },
  {
    label: 'Account',
    items: [
      { to: '/settings',        icon: Settings,    label: 'Settings' },
    ],
  },
];

export default function Layout() {
  const [open, setOpen]       = useState(true);
  const [serverOk, setServerOk] = useState(true);
  const { user, logout }      = useAuthStore();
  const navigate              = useNavigate();
  const toast                 = useToast();

  // Collapse on mobile
  useEffect(() => {
    const handle = () => setOpen(window.innerWidth >= 1024);
    handle();
    window.addEventListener('resize', handle);
    return () => window.removeEventListener('resize', handle);
  }, []);

  // Health check
  useEffect(() => {
    const check = () =>
      fetch('/api/health').then(r => setServerOk(r.ok)).catch(() => setServerOk(false));
    check();
    const id = setInterval(check, 30000);
    return () => clearInterval(id);
  }, []);

  const handleLogout = () => {
    logout();
    toast.info('Logged out. See you soon!');
    navigate('/auth');
  };

  const initials = user?.name ? user.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() : 'U';

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg)' }}>

      {/* ── Mobile overlay ── */}
      {!open && window.innerWidth < 1024 ? null : null}

      {/* ── Sidebar ── */}
      <aside style={{
        width           : open ? 240 : 68,
        transition      : 'width 0.25s var(--ease-out)',
        background      : 'var(--surface)',
        borderRight     : '1px solid var(--border)',
        display         : 'flex',
        flexDirection   : 'column',
        flexShrink      : 0,
        position        : 'sticky',
        top             : 0,
        height          : '100vh',
        overflow        : 'hidden',
        zIndex          : 'var(--z-sticky)',
        boxShadow       : 'var(--shadow-sm)',
      }}>

        {/* Logo */}
        <div style={{
          padding        : '18px 14px',
          display        : 'flex',
          alignItems     : 'center',
          justifyContent : open ? 'space-between' : 'center',
          borderBottom   : '1px solid var(--border)',
          gap            : 10,
          minHeight      : 64,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, overflow: 'hidden' }}>
            <div style={{
              width         : 34,
              height        : 34,
              borderRadius  : 'var(--r-sm)',
              background    : 'linear-gradient(135deg, var(--accent) 0%, #7c3aed 100%)',
              display       : 'flex',
              alignItems    : 'center',
              justifyContent: 'center',
              flexShrink    : 0,
              boxShadow     : 'var(--shadow-accent)',
            }}>
              <Zap size={16} color="#fff" fill="#fff" />
            </div>
            {open && (
              <span style={{
                fontFamily  : 'var(--font-heading)',
                fontWeight  : 800,
                fontSize    : 17,
                color       : 'var(--text-primary)',
                whiteSpace  : 'nowrap',
                letterSpacing: '-0.02em',
              }}>
                JobAI
              </span>
            )}
          </div>
          {open && (
            <button
              onClick={() => setOpen(false)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-tertiary)', padding: 4, borderRadius: 'var(--r-xs)', display: 'flex' }}
            >
              <ChevronLeft size={16} />
            </button>
          )}
        </div>

        {/* Nav groups */}
        <nav style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '12px 8px' }}>
          {NAV_GROUPS.map(group => (
            <div key={group.label} style={{ marginBottom: 8 }}>
              {open && (
                <div style={{
                  fontSize    : 10,
                  fontWeight  : 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color       : 'var(--text-tertiary)',
                  padding     : '8px 10px 4px',
                }}>
                  {group.label}
                </div>
              )}
              {group.items.map(({ to, icon: Icon, label, exact }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={exact}
                  title={!open ? label : undefined}
                  style={({ isActive }) => ({
                    display       : 'flex',
                    alignItems    : 'center',
                    gap           : 10,
                    padding       : open ? '8px 10px' : '10px',
                    justifyContent: open ? 'flex-start' : 'center',
                    borderRadius  : 'var(--r-sm)',
                    textDecoration: 'none',
                    cursor        : 'pointer',
                    transition    : 'all var(--t-fast) var(--ease-out)',
                    background    : isActive ? 'var(--accent-light)' : 'transparent',
                    color         : isActive ? 'var(--accent)' : 'var(--text-secondary)',
                    fontWeight    : isActive ? 600 : 400,
                    marginBottom  : 1,
                    border        : `1px solid ${isActive ? 'var(--accent-mid)' : 'transparent'}`,
                  })}
                  onMouseEnter={e => {
                    if (!e.currentTarget.style.background.includes('accent-light')) {
                      e.currentTarget.style.background = 'var(--bg-alt)';
                    }
                  }}
                  onMouseLeave={e => {
                    if (!e.currentTarget.style.background.includes('accent-light')) {
                      e.currentTarget.style.background = 'transparent';
                    }
                  }}
                >
                  <Icon size={16} style={{ flexShrink: 0 }} />
                  {open && (
                    <span style={{
                      fontFamily : 'var(--font-body)',
                      fontSize   : 13.5,
                      whiteSpace : 'nowrap',
                      overflow   : 'hidden',
                      textOverflow: 'ellipsis',
                    }}>
                      {label}
                    </span>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        {/* User / logout */}
        <div style={{ padding: '10px 8px', borderTop: '1px solid var(--border)' }}>
          <button
            onClick={handleLogout}
            title="Logout"
            style={{
              display       : 'flex',
              alignItems    : 'center',
              gap           : 10,
              padding       : open ? '9px 10px' : '10px',
              justifyContent: open ? 'flex-start' : 'center',
              borderRadius  : 'var(--r-sm)',
              cursor        : 'pointer',
              border        : '1px solid transparent',
              background    : 'transparent',
              color         : 'var(--text-secondary)',
              width         : '100%',
              transition    : 'all var(--t-fast)',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = 'var(--red-bg)'; e.currentTarget.style.borderColor = 'var(--red-border)'; e.currentTarget.style.color = 'var(--red)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.borderColor = 'transparent'; e.currentTarget.style.color = 'var(--text-secondary)'; }}
          >
            {/* Avatar */}
            <div style={{
              width         : 30,
              height        : 30,
              borderRadius  : '50%',
              background    : 'linear-gradient(135deg, var(--accent) 0%, #7c3aed 100%)',
              display       : 'flex',
              alignItems    : 'center',
              justifyContent: 'center',
              flexShrink    : 0,
              fontSize      : 12,
              fontWeight    : 700,
              color         : '#fff',
            }}>
              {initials}
            </div>
            {open && (
              <>
                <div style={{ flex: 1, textAlign: 'left', overflow: 'hidden' }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {user?.name}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>Logout</div>
                </div>
                <LogOut size={14} style={{ flexShrink: 0 }} />
              </>
            )}
          </button>
        </div>
      </aside>

      {/* ── Main area ── */}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>

        {/* Top bar */}
        <div style={{
          height         : 58,
          background     : 'var(--surface)',
          borderBottom   : '1px solid var(--border)',
          display        : 'flex',
          alignItems     : 'center',
          justifyContent : 'space-between',
          padding        : '0 20px',
          position       : 'sticky',
          top            : 0,
          zIndex         : 'var(--z-sticky)',
          boxShadow      : 'var(--shadow-xs)',
          gap            : 12,
        }}>
          {/* Toggle / menu */}
          <button
            onClick={() => setOpen(o => !o)}
            style={{
              background  : 'none',
              border      : '1px solid var(--border)',
              cursor      : 'pointer',
              color       : 'var(--text-secondary)',
              display     : 'flex',
              padding     : 7,
              borderRadius: 'var(--r-sm)',
              transition  : 'all var(--t-fast)',
              flexShrink  : 0,
            }}
            onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-alt)'; e.currentTarget.style.borderColor = 'var(--border-strong)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'none'; e.currentTarget.style.borderColor = 'var(--border)'; }}
          >
            {open ? <X size={16} /> : <Menu size={16} />}
          </button>

          {/* Right side */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, justifyContent: 'flex-end' }}>
            {/* Email verification banner */}
            {user?.email_verified === 0 && (
              <div style={{
                display    : 'flex',
                alignItems : 'center',
                gap        : 8,
                background : 'var(--yellow-bg)',
                border     : '1px solid var(--yellow-border)',
                borderRadius: 'var(--r-sm)',
                padding    : '4px 12px',
              }}>
                <span style={{ fontSize: 12, color: 'var(--yellow)' }}>Email not verified</span>
                <button
                  onClick={async () => {
                    try {
                      await api.post(ENDPOINTS.auth.resendVerification);
                      toast.success('Verification email sent!');
                    } catch (e) {
                      toast.error(e.response?.data?.error || 'Failed to resend.');
                    }
                  }}
                  style={{
                    background    : 'none',
                    border        : 'none',
                    color         : 'var(--yellow)',
                    fontSize      : 12,
                    cursor        : 'pointer',
                    textDecoration: 'underline',
                    padding       : 0,
                    fontWeight    : 600,
                  }}
                >
                  Resend
                </button>
              </div>
            )}

            {/* Notification bell */}
            <NotificationBell />

            {/* Server status */}
            <div style={{
              display    : 'flex',
              alignItems : 'center',
              gap        : 6,
              background : serverOk ? 'var(--green-bg)' : 'var(--red-bg)',
              border     : `1px solid ${serverOk ? 'var(--green-border)' : 'var(--red-border)'}`,
              borderRadius: 'var(--r-pill)',
              padding    : '4px 10px',
            }}>
              {serverOk ? (
                <>
                  <div style={{
                    width: 7, height: 7, borderRadius: '50%', background: 'var(--green)',
                    boxShadow: '0 0 6px var(--green)',
                    animation: 'pulseRing 2s ease infinite',
                  }} />
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--green)', fontFamily: 'var(--font-mono)' }}>AI Online</span>
                </>
              ) : (
                <>
                  <WifiOff size={12} color="var(--red)" />
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--red)', fontFamily: 'var(--font-mono)' }}>Offline</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Page content */}
        <div style={{
          flex      : 1,
          padding   : 'var(--sp-6)',
          overflowY : 'auto',
          animation : 'fadeIn 0.2s var(--ease-out)',
        }}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
