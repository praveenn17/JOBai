/**
 * Layout.jsx — Application shell
 * Warm cream sidebar with orange gradient active-item pill + floating blurred top bar pill.
 */
import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard, FileText, Crosshair, SendHorizonal, Mail, Compass,
  LogOut, Menu, X, Zap, Settings, Brain, WifiOff, Shield, BarChart2,
  Scissors, CheckCircle, FileOutput, ScanSearch, ChevronLeft, Linkedin, GraduationCap,
  MessageSquare,
} from 'lucide-react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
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
      { to: '/placements',      icon: GraduationCap, label: 'Placements' },
      { to: '/email',           icon: Mail,          label: 'Email Apply' },
      { to: '/email-analytics', icon: BarChart2,     label: 'Email AI' },
    ],
  },
  {
    label: 'AI Tools',
    items: [
      { to: '/linkedin',        icon: Linkedin,      label: 'LinkedIn' },
      { to: '/interview',       icon: MessageSquare, label: 'Interview Coach' },
      { to: '/feedback',        icon: Brain,         label: 'AI Feedback' },
      { to: '/limits',          icon: Shield,        label: 'Rate Limits' },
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
  const [open, setOpen]       = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));
  const [isMobile, setIsMobile] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 1024 : false));
  const [serverOk, setServerOk] = useState(true);
  const { user, logout }      = useAuthStore();
  const navigate              = useNavigate();
  const location              = useLocation();
  const toast                 = useToast();

  // Responsive sidebar state
  useEffect(() => {
    const handle = () => {
      const mobile = window.innerWidth < 1024;
      setIsMobile(mobile);
      setOpen(!mobile);
    };
    window.addEventListener('resize', handle);
    return () => window.removeEventListener('resize', handle);
  }, []);

  // Close mobile drawer when navigating
  useEffect(() => {
    if (isMobile) setOpen(false);
  }, [location.pathname, isMobile]);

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

  const currentNav = NAV_GROUPS.flatMap(g => g.items).find(item =>
    item.exact ? location.pathname === item.to : location.pathname.startsWith(item.to)
  );

  const sidebarWidth = isMobile ? (open ? 256 : 0) : (open ? 248 : 74);

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--cream)' }}>

      {/* Mobile drawer backdrop */}
      {isMobile && open && (
        <div
          className="warm-sidebar-mobile-backdrop is-open"
          onClick={() => setOpen(false)}
        />
      )}

      {/* ── Cream Sidebar ── */}
      <aside
        className="warm-sidebar-desktop"
        style={{
          width        : sidebarWidth,
          transition   : 'width 0.25s var(--ease-out), transform 0.25s var(--ease-out)',
          background   : 'var(--surface)',
          borderRight  : open || !isMobile ? '1px solid var(--border)' : 'none',
          display      : 'flex',
          flexDirection: 'column',
          flexShrink   : 0,
          position     : isMobile ? 'fixed' : 'sticky',
          top          : 0,
          height       : '100vh',
          overflow     : 'hidden',
          zIndex       : isMobile ? 450 : 'var(--z-sticky)',
          boxShadow    : isMobile && open ? 'var(--shadow-xl)' : 'var(--shadow-sm)',
        }}
      >
        {/* Logo */}
        <div style={{
          padding       : '18px 16px',
          display       : 'flex',
          alignItems    : 'center',
          justifyContent: open ? 'space-between' : 'center',
          borderBottom  : '1px solid var(--border)',
          gap           : 10,
          minHeight     : 68,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, overflow: 'hidden' }}>
            <div style={{
              width         : 36,
              height        : 36,
              borderRadius  : 'var(--r-sm)',
              background    : 'var(--grad-orange)',
              display       : 'flex',
              alignItems    : 'center',
              justifyContent: 'center',
              flexShrink    : 0,
              boxShadow     : 'var(--shadow-accent)',
            }}>
              <Zap size={17} color="#fff" fill="#fff" />
            </div>
            {open && (
              <span style={{
                fontFamily   : 'var(--font-heading)',
                fontWeight   : 800,
                fontSize     : 18,
                color        : 'var(--text-primary)',
                whiteSpace   : 'nowrap',
                letterSpacing: '-0.03em',
              }}>
                JobAI
              </span>
            )}
          </div>
          {open && (
            <button
              onClick={() => setOpen(false)}
              aria-label="Collapse sidebar"
              style={{
                background: 'var(--cream)', border: '1px solid var(--border)', cursor: 'pointer',
                color: 'var(--text-secondary)', padding: 5, borderRadius: 'var(--r-pill)', display: 'flex',
              }}
            >
              <ChevronLeft size={15} />
            </button>
          )}
        </div>

        {/* Nav groups */}
        <nav style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '14px 10px' }}>
          {NAV_GROUPS.map(group => (
            <div key={group.label} style={{ marginBottom: 10 }}>
              {open && (
                <div style={{
                  fontSize     : 10,
                  fontWeight   : 700,
                  letterSpacing: '0.09em',
                  textTransform: 'uppercase',
                  color        : 'var(--text-tertiary)',
                  padding      : '8px 12px 4px',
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
                    padding       : open ? '9px 14px' : '10px',
                    justifyContent: open ? 'flex-start' : 'center',
                    borderRadius  : 'var(--r-pill)',
                    textDecoration: 'none',
                    cursor        : 'pointer',
                    transition    : 'all var(--t-fast) var(--ease-out)',
                    background    : isActive ? 'var(--grad-orange)' : 'transparent',
                    color         : isActive ? '#FFFFFF' : 'var(--text-secondary)',
                    fontWeight    : isActive ? 700 : 500,
                    marginBottom  : 3,
                    boxShadow     : isActive ? '0 6px 16px rgba(242, 99, 15, 0.25)' : 'none',
                  })}
                >
                  <Icon size={16} style={{ flexShrink: 0 }} />
                  {open && (
                    <span style={{
                      fontFamily  : 'var(--font-body)',
                      fontSize    : 13.5,
                      whiteSpace  : 'nowrap',
                      overflow    : 'hidden',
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
        <div style={{ padding: '12px 10px', borderTop: '1px solid var(--border)' }}>
          <button
            onClick={handleLogout}
            title="Logout"
            style={{
              display       : 'flex',
              alignItems    : 'center',
              gap           : 10,
              padding       : open ? '8px 12px' : '10px',
              justifyContent: open ? 'flex-start' : 'center',
              borderRadius  : 'var(--r-pill)',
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
            <div style={{
              width         : 32,
              height        : 32,
              borderRadius  : '50%',
              background    : 'var(--grad-orange)',
              display       : 'flex',
              alignItems    : 'center',
              justifyContent: 'center',
              flexShrink    : 0,
              fontSize      : 12,
              fontWeight    : 700,
              color         : '#fff',
              boxShadow     : '0 3px 10px rgba(242, 99, 15, 0.24)',
            }}>
              {initials}
            </div>
            {open && (
              <>
                <div style={{ flex: 1, textAlign: 'left', overflow: 'hidden' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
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
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>

        {/* Floating centered pill navbar */}
        <header style={{
          position: 'sticky',
          top     : 0,
          zIndex  : 'var(--z-sticky)',
          padding : '14px 20px 4px',
          pointerEvents: 'none',
        }}>
          <div
            className="warm-floating-nav"
            style={{
              maxWidth      : 1120,
              margin        : '0 auto',
              minHeight     : 52,
              background    : 'rgba(255, 253, 249, 0.84)',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              border        : '1px solid rgba(58, 26, 10, 0.12)',
              borderRadius  : 'var(--r-pill)',
              display       : 'flex',
              alignItems    : 'center',
              justifyContent: 'space-between',
              padding       : '6px 14px 6px 10px',
              boxShadow     : 'var(--shadow-md)',
              gap           : 10,
              pointerEvents : 'auto',
            }}
          >
            {/* Left: Menu toggle + current section pill */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <button
                onClick={() => setOpen(o => !o)}
                aria-label="Toggle navigation"
                style={{
                  background  : 'var(--cream)',
                  border      : '1px solid var(--border)',
                  cursor      : 'pointer',
                  color       : 'var(--text-primary)',
                  display     : 'flex',
                  alignItems  : 'center',
                  justifyContent: 'center',
                  width       : 34,
                  height      : 34,
                  borderRadius: 'var(--r-pill)',
                  transition  : 'all var(--t-fast)',
                  flexShrink  : 0,
                }}
                onMouseEnter={e => { e.currentTarget.style.background = 'var(--peach-100)'; e.currentTarget.style.borderColor = 'var(--orange-400)'; }}
                onMouseLeave={e => { e.currentTarget.style.background = 'var(--cream)'; e.currentTarget.style.borderColor = 'var(--border)'; }}
              >
                {open ? <X size={15} /> : <Menu size={15} />}
              </button>

              {currentNav && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  <span style={{
                    fontSize     : 13.5,
                    fontWeight   : 700,
                    color        : 'var(--text-primary)',
                    letterSpacing: '-0.02em',
                    whiteSpace   : 'nowrap',
                    overflow     : 'hidden',
                    textOverflow : 'ellipsis',
                  }}>
                    {currentNav.label}
                  </span>
                </div>
              )}
            </div>

            {/* Right: verification + notification + status pill */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
              {user?.email_verified === 0 && (
                <div style={{
                  display     : 'flex',
                  alignItems  : 'center',
                  gap         : 8,
                  background  : 'var(--yellow-bg)',
                  border      : '1px solid var(--yellow-border)',
                  borderRadius: 'var(--r-pill)',
                  padding     : '4px 12px',
                }}>
                  <span style={{ fontSize: 12, color: 'var(--yellow)', fontWeight: 600 }}>Email unverified</span>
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
                      color         : 'var(--orange-500)',
                      fontSize      : 12,
                      cursor        : 'pointer',
                      textDecoration: 'underline',
                      padding       : 0,
                      fontWeight    : 700,
                    }}
                  >
                    Resend
                  </button>
                </div>
              )}

              <NotificationBell />

              <div style={{
                display     : 'flex',
                alignItems  : 'center',
                gap         : 6,
                background  : serverOk ? 'var(--green-bg)' : 'var(--red-bg)',
                border      : `1px solid ${serverOk ? 'var(--green-border)' : 'var(--red-border)'}`,
                borderRadius: 'var(--r-pill)',
                padding     : '5px 12px',
              }}>
                {serverOk ? (
                  <>
                    <div style={{
                      width: 7, height: 7, borderRadius: '50%', background: 'var(--green)',
                      animation: 'pulseRing 2s ease infinite',
                    }} />
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--green)', fontFamily: 'var(--font-mono)' }}>AI Online</span>
                  </>
                ) : (
                  <>
                    <WifiOff size={12} color="var(--red)" />
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--red)', fontFamily: 'var(--font-mono)' }}>Offline</span>
                  </>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Page content with soft route fade */}
        <div
          key={location.pathname}
          className="route-stage warm-main-pad"
          style={{
            flex     : 1,
            padding  : '22px 28px 40px',
            maxWidth : 1220,
            width    : '100%',
            margin   : '0 auto',
          }}
        >
          <Outlet />
        </div>
      </main>
    </div>
  );
}
