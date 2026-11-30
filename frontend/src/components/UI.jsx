/**
 * UI.jsx — JOBai Design System Primitives
 * Light-theme, premium SaaS aesthetic.
 * All colours reference CSS variables from theme.css.
 */
import React from 'react';

// ── Card ─────────────────────────────────────────────────────
export function Card({ children, style, hover, accent, padding }) {
  const base = {
    background   : 'var(--surface)',
    border       : '1px solid var(--border)',
    borderRadius : 'var(--r-md)',
    padding      : padding ?? 'var(--sp-5)',
    boxShadow    : 'var(--shadow-sm)',
    transition   : 'box-shadow var(--t-base) var(--ease-out), border-color var(--t-base) var(--ease-out)',
    position     : 'relative',
    overflow     : 'hidden',
    ...style,
  };
  if (accent) {
    base.borderTop = '2px solid var(--accent)';
  }
  return (
    <div
      style={base}
      onMouseEnter={hover ? e => {
        e.currentTarget.style.boxShadow = 'var(--shadow-md)';
        e.currentTarget.style.borderColor = 'var(--border-strong)';
      } : undefined}
      onMouseLeave={hover ? e => {
        e.currentTarget.style.boxShadow = 'var(--shadow-sm)';
        e.currentTarget.style.borderColor = 'var(--border)';
      } : undefined}
    >
      {children}
    </div>
  );
}

// ── Button ─────────────────────────────────────────────────
export function Btn({
  children, onClick, variant = 'primary', disabled, loading,
  style, size = 'md', type = 'button', fullWidth,
}) {
  const sizes = {
    xs: { fontSize: 12, padding: '4px 10px',  borderRadius: 'var(--r-sm)',  gap: 5  },
    sm: { fontSize: 13, padding: '6px 14px',  borderRadius: 'var(--r-sm)',  gap: 6  },
    md: { fontSize: 14, padding: '9px 20px',  borderRadius: 'var(--r-sm)',  gap: 8  },
    lg: { fontSize: 15, padding: '12px 28px', borderRadius: 'var(--r-md)', gap: 8  },
  };
  const sz = sizes[size] || sizes.md;

  const variants = {
    primary  : { background: 'var(--accent)',   color: 'var(--accent-fg)', border: '1px solid var(--accent)',       boxShadow: 'var(--shadow-accent)' },
    secondary: { background: 'var(--surface)',  color: 'var(--text-secondary)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-xs)' },
    danger   : { background: 'var(--red-bg)',   color: 'var(--red)',   border: '1px solid var(--red-border)',    boxShadow: 'none' },
    success  : { background: 'var(--green-bg)', color: 'var(--green)', border: '1px solid var(--green-border)',  boxShadow: 'none' },
    ghost    : { background: 'transparent',     color: 'var(--accent)', border: '1px solid var(--accent-mid)',   boxShadow: 'none' },
    link     : { background: 'transparent',     color: 'var(--accent)', border: 'none',                          boxShadow: 'none', padding: 0 },
  };
  const v = variants[variant] || variants.primary;

  return (
    <button
      type={type}
      disabled={disabled || loading}
      onClick={onClick}
      style={{
        display        : 'inline-flex',
        alignItems     : 'center',
        justifyContent : 'center',
        gap            : sz.gap,
        fontSize       : sz.fontSize,
        padding        : sz.padding,
        borderRadius   : sz.borderRadius,
        fontFamily     : 'var(--font-body)',
        fontWeight     : 600,
        cursor         : disabled || loading ? 'not-allowed' : 'pointer',
        transition     : 'all var(--t-fast) var(--ease-out)',
        outline        : 'none',
        opacity        : disabled || loading ? 0.55 : 1,
        width          : fullWidth ? '100%' : undefined,
        whiteSpace     : 'nowrap',
        letterSpacing  : '0.01em',
        ...v,
        ...style,
      }}
      onMouseEnter={(!disabled && !loading) ? e => {
        e.currentTarget.style.filter = 'brightness(0.93)';
        e.currentTarget.style.transform = 'translateY(-1px)';
      } : undefined}
      onMouseLeave={(!disabled && !loading) ? e => {
        e.currentTarget.style.filter = '';
        e.currentTarget.style.transform = '';
      } : undefined}
      onMouseDown={(!disabled && !loading) ? e => {
        e.currentTarget.style.transform = 'translateY(0)';
      } : undefined}
    >
      {loading && (
        <svg width={13} height={13} viewBox="0 0 50 50"
          style={{ animation: 'spin 0.75s linear infinite', flexShrink: 0 }}>
          <circle cx="25" cy="25" r="20" fill="none"
            stroke="currentColor" strokeWidth="5" strokeDasharray="80 20" strokeLinecap="round" />
        </svg>
      )}
      {children}
    </button>
  );
}

// ── Input ──────────────────────────────────────────────────
export function Input({ label, error, hint, style, containerStyle, icon: Icon, ...props }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, ...containerStyle }}>
      {label && (
        <label style={{
          fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)',
          fontFamily: 'var(--font-body)',
        }}>
          {label}
        </label>
      )}
      <div style={{ position: 'relative' }}>
        {Icon && (
          <span style={{
            position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)',
            color: 'var(--text-tertiary)', pointerEvents: 'none', display: 'flex',
          }}>
            <Icon size={15} />
          </span>
        )}
        <input
          style={{
            width          : '100%',
            background     : 'var(--surface)',
            border         : `1px solid ${error ? 'var(--red)' : 'var(--border)'}`,
            borderRadius   : 'var(--r-sm)',
            padding        : Icon ? '10px 14px 10px 34px' : '10px 14px',
            color          : 'var(--text-primary)',
            fontSize       : 14,
            fontFamily     : 'var(--font-body)',
            outline        : 'none',
            transition     : 'border-color var(--t-fast), box-shadow var(--t-fast)',
            boxShadow      : 'var(--shadow-xs)',
            ...style,
          }}
          onFocus={e => {
            e.target.style.borderColor = error ? 'var(--red)' : 'var(--accent)';
            e.target.style.boxShadow   = error ? '0 0 0 3px rgba(220,38,38,0.1)' : '0 0 0 3px rgba(37,99,235,0.1)';
          }}
          onBlur={e => {
            e.target.style.borderColor = error ? 'var(--red)' : 'var(--border)';
            e.target.style.boxShadow   = 'var(--shadow-xs)';
          }}
          {...props}
        />
      </div>
      {error && <span style={{ fontSize: 12, color: 'var(--red)', fontWeight: 500 }}>{error}</span>}
      {hint && !error && <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{hint}</span>}
    </div>
  );
}

// ── Textarea ───────────────────────────────────────────────
export function Textarea({ label, error, hint, style, ...props }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      {label && (
        <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
          {label}
        </label>
      )}
      <textarea
        style={{
          background   : 'var(--surface)',
          border       : `1px solid ${error ? 'var(--red)' : 'var(--border)'}`,
          borderRadius : 'var(--r-sm)',
          padding      : '10px 14px',
          color        : 'var(--text-primary)',
          fontSize     : 13,
          fontFamily   : 'var(--font-mono)',
          outline      : 'none',
          resize       : 'vertical',
          minHeight    : 120,
          lineHeight   : 1.6,
          transition   : 'border-color var(--t-fast), box-shadow var(--t-fast)',
          boxShadow    : 'var(--shadow-xs)',
          ...style,
        }}
        onFocus={e => {
          e.target.style.borderColor = error ? 'var(--red)' : 'var(--accent)';
          e.target.style.boxShadow   = error ? '0 0 0 3px rgba(220,38,38,0.1)' : '0 0 0 3px rgba(37,99,235,0.1)';
        }}
        onBlur={e => {
          e.target.style.borderColor = error ? 'var(--red)' : 'var(--border)';
          e.target.style.boxShadow   = 'var(--shadow-xs)';
        }}
        {...props}
      />
      {error && <span style={{ fontSize: 12, color: 'var(--red)', fontWeight: 500 }}>{error}</span>}
      {hint && !error && <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{hint}</span>}
    </div>
  );
}

// ── Select ──────────────────────────────────────────────────
export function Select({ label, error, hint, style, children, ...props }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      {label && (
        <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
          {label}
        </label>
      )}
      <select
        style={{
          width        : '100%',
          background   : 'var(--surface)',
          border       : `1px solid ${error ? 'var(--red)' : 'var(--border)'}`,
          borderRadius : 'var(--r-sm)',
          padding      : '10px 14px',
          color        : 'var(--text-primary)',
          fontSize     : 14,
          fontFamily   : 'var(--font-body)',
          outline      : 'none',
          cursor       : 'pointer',
          transition   : 'border-color var(--t-fast)',
          boxShadow    : 'var(--shadow-xs)',
          appearance   : 'auto',
          ...style,
        }}
        onFocus={e => { e.target.style.borderColor = 'var(--accent)'; }}
        onBlur={e => { e.target.style.borderColor = error ? 'var(--red)' : 'var(--border)'; }}
        {...props}
      >
        {children}
      </select>
      {error && <span style={{ fontSize: 12, color: 'var(--red)', fontWeight: 500 }}>{error}</span>}
      {hint && !error && <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{hint}</span>}
    </div>
  );
}

// ── Badge ──────────────────────────────────────────────────
export function Badge({ children, color = 'blue', size = 'sm' }) {
  const palette = {
    blue  : { bg: 'var(--accent-light)', color: 'var(--accent)',  border: 'var(--accent-mid)' },
    green : { bg: 'var(--green-bg)',     color: 'var(--green)',   border: 'var(--green-border)' },
    red   : { bg: 'var(--red-bg)',       color: 'var(--red)',     border: 'var(--red-border)' },
    yellow: { bg: 'var(--yellow-bg)',    color: 'var(--yellow)',  border: 'var(--yellow-border)' },
    purple: { bg: 'var(--purple-bg)',    color: 'var(--purple)',  border: 'var(--purple-border)' },
    gray  : { bg: 'var(--bg-alt)',       color: 'var(--text-secondary)', border: 'var(--border)' },
  };
  const p = palette[color] || palette.blue;
  return (
    <span style={{
      display      : 'inline-flex',
      alignItems   : 'center',
      gap          : 4,
      padding      : size === 'xs' ? '2px 7px' : '3px 10px',
      borderRadius : 'var(--r-pill)',
      fontSize     : size === 'xs' ? 10 : 11,
      fontWeight   : 600,
      fontFamily   : 'var(--font-body)',
      letterSpacing: '0.03em',
      background   : p.bg,
      color        : p.color,
      border       : `1px solid ${p.border}`,
      textTransform: 'uppercase',
      whiteSpace   : 'nowrap',
    }}>
      {children}
    </span>
  );
}

// ── ScoreRing ──────────────────────────────────────────────
export function ScoreRing({ score, size = 72, label }) {
  const r    = (size - 10) / 2;
  const circ = 2 * Math.PI * r;
  const pct  = Math.min(100, Math.max(0, score));
  const dash = circ * (pct / 100);
  const color = pct >= 80 ? 'var(--green)' : pct >= 60 ? 'var(--yellow)' : 'var(--red)';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0 }}>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="var(--border)" strokeWidth={6} />
        <circle
          cx={size/2} cy={size/2} r={r} fill="none"
          stroke={color} strokeWidth={6}
          strokeDasharray={`${dash} ${circ - dash}`}
          strokeLinecap="round"
          transform={`rotate(-90 ${size/2} ${size/2})`}
          style={{ transition: 'stroke-dasharray 0.6s var(--ease-out)' }}
        />
        <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central"
          style={{ fill: color, fontSize: size * 0.21, fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
          {pct}%
        </text>
      </svg>
      {label && <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontWeight: 500 }}>{label}</span>}
    </div>
  );
}

// ── Alert ──────────────────────────────────────────────────
export function Alert({ type = 'info', children, onClose, style }) {
  const map = {
    info   : { bg: 'var(--accent-light)', border: 'var(--accent-mid)',    color: 'var(--accent)',  icon: 'ℹ' },
    success: { bg: 'var(--green-bg)',     border: 'var(--green-border)',  color: 'var(--green)',   icon: '✓' },
    error  : { bg: 'var(--red-bg)',       border: 'var(--red-border)',    color: 'var(--red)',     icon: '✕' },
    warning: { bg: 'var(--yellow-bg)',    border: 'var(--yellow-border)', color: 'var(--yellow)',  icon: '!' },
  };
  const s = map[type] || map.info;
  return (
    <div style={{
      background  : s.bg,
      border      : `1px solid ${s.border}`,
      borderLeft  : `3px solid ${s.color}`,
      borderRadius: 'var(--r-sm)',
      padding     : '12px 16px',
      color       : s.color,
      fontSize    : 14,
      lineHeight  : 1.5,
      display     : 'flex',
      alignItems  : 'flex-start',
      gap         : 10,
      animation   : 'fadeIn var(--t-base) var(--ease-out)',
      ...style,
    }}>
      <span style={{
        width: 20, height: 20, borderRadius: '50%', background: s.color,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 11, fontWeight: 700, color: '#fff', flexShrink: 0,
      }}>{s.icon}</span>
      <span style={{ flex: 1, color: 'var(--text-primary)' }}>{children}</span>
      {onClose && (
        <button onClick={onClose} style={{
          background: 'none', border: 'none', color: 'var(--text-tertiary)',
          cursor: 'pointer', fontSize: 18, lineHeight: 1, padding: 0, flexShrink: 0,
        }}>×</button>
      )}
    </div>
  );
}

// ── SectionTitle ───────────────────────────────────────────
export function SectionTitle({ children, sub, action, style }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 'var(--sp-5)', flexWrap: 'wrap', ...style }}>
      <div>
        <h1 style={{
          fontFamily : 'var(--font-heading)',
          fontWeight : 800,
          fontSize   : 22,
          color      : 'var(--text-primary)',
          margin     : 0,
          lineHeight : 1.2,
        }}>
          {children}
        </h1>
        {sub && (
          <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginTop: 4, lineHeight: 1.5 }}>
            {sub}
          </p>
        )}
      </div>
      {action && <div style={{ flexShrink: 0 }}>{action}</div>}
    </div>
  );
}

// ── StatCard ───────────────────────────────────────────────
export function StatCard({ label, value, icon: Icon, color, sub, trend }) {
  const c = color || 'var(--accent)';
  return (
    <Card hover style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--sp-4)', padding: 'var(--sp-5)' }}>
      {Icon && (
        <div style={{
          width      : 44,
          height     : 44,
          borderRadius: 'var(--r-md)',
          background : `color-mix(in srgb, ${c} 12%, transparent)`,
          border     : `1px solid color-mix(in srgb, ${c} 20%, transparent)`,
          display    : 'flex',
          alignItems : 'center',
          justifyContent: 'center',
          flexShrink : 0,
        }}>
          <Icon size={20} color={c} />
        </div>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          fontSize   : 28,
          fontWeight : 800,
          color      : 'var(--text-primary)',
          fontFamily : 'var(--font-mono)',
          lineHeight : 1,
          marginBottom: 4,
        }}>
          {value}
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 }}>{label}</div>
        {sub && (
          <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 2 }}>{sub}</div>
        )}
        {trend !== undefined && (
          <div style={{
            fontSize: 12, fontWeight: 600, marginTop: 4,
            color: trend > 0 ? 'var(--green)' : trend < 0 ? 'var(--red)' : 'var(--text-tertiary)',
          }}>
            {trend > 0 ? '▲' : trend < 0 ? '▼' : '—'} {Math.abs(trend)}%
          </div>
        )}
      </div>
    </Card>
  );
}

// ── Empty State ────────────────────────────────────────────
export function Empty({ icon: Icon, title, sub, action, style }) {
  return (
    <div style={{
      textAlign  : 'center',
      padding    : '64px 24px',
      color      : 'var(--text-tertiary)',
      animation  : 'fadeIn var(--t-slow) var(--ease-out)',
      ...style,
    }}>
      {Icon && (
        <div style={{
          width         : 56,
          height        : 56,
          borderRadius  : 'var(--r-xl)',
          background    : 'var(--bg-alt)',
          border        : '1px solid var(--border)',
          display       : 'inline-flex',
          alignItems    : 'center',
          justifyContent: 'center',
          marginBottom  : 'var(--sp-4)',
        }}>
          <Icon size={24} color="var(--text-tertiary)" />
        </div>
      )}
      <p style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-secondary)', marginBottom: 6 }}>
        {title}
      </p>
      {sub && (
        <p style={{ fontSize: 13, color: 'var(--text-tertiary)', maxWidth: 360, margin: '0 auto 20px', lineHeight: 1.6 }}>
          {sub}
        </p>
      )}
      {action && <div>{action}</div>}
    </div>
  );
}

// ── Divider ────────────────────────────────────────────────
export function Divider({ label, style }) {
  if (label) return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '8px 0', ...style }}>
      <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
      <span style={{ fontSize: 12, color: 'var(--text-tertiary)', fontWeight: 500, whiteSpace: 'nowrap' }}>{label}</span>
      <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
    </div>
  );
  return <div style={{ height: 1, background: 'var(--border)', margin: '16px 0', ...style }} />;
}

// ── Chip / Tag ─────────────────────────────────────────────
export function Chip({ children, onRemove, style }) {
  return (
    <span style={{
      display    : 'inline-flex',
      alignItems : 'center',
      gap        : 5,
      padding    : '4px 10px',
      borderRadius: 'var(--r-pill)',
      background : 'var(--accent-light)',
      border     : '1px solid var(--accent-mid)',
      color      : 'var(--accent)',
      fontSize   : 12,
      fontWeight : 600,
      ...style,
    }}>
      {children}
      {onRemove && (
        <button
          onClick={onRemove}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0, lineHeight: 1, fontSize: 14 }}
        >
          ×
        </button>
      )}
    </span>
  );
}

// ── Skeleton ───────────────────────────────────────────────
export function Skeleton({ width, height = 16, radius, style }) {
  return (
    <div style={{
      width           : width || '100%',
      height,
      borderRadius    : radius || 'var(--r-sm)',
      background      : 'linear-gradient(90deg, var(--bg-alt) 25%, var(--border) 50%, var(--bg-alt) 75%)',
      backgroundSize  : '200% 100%',
      animation       : 'shimmer 1.4s ease infinite',
      ...style,
    }}>
      <style>{`@keyframes shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }`}</style>
    </div>
  );
}

// ── Progress Bar ───────────────────────────────────────────
export function ProgressBar({ value, max = 100, color, label, showValue, style }) {
  const pct = Math.min(100, Math.round((value / max) * 100));
  const c   = color || 'var(--accent)';
  return (
    <div style={style}>
      {(label || showValue) && (
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
          {label && <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 }}>{label}</span>}
          {showValue && <span style={{ fontSize: 13, color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>{pct}%</span>}
        </div>
      )}
      <div style={{ background: 'var(--border)', borderRadius: 'var(--r-pill)', height: 7, overflow: 'hidden' }}>
        <div style={{
          height     : '100%',
          width      : `${pct}%`,
          background : c,
          borderRadius: 'var(--r-pill)',
          transition : 'width 0.5s var(--ease-out)',
        }} />
      </div>
    </div>
  );
}

// ── Code Block ─────────────────────────────────────────────
export function Code({ children, style }) {
  return (
    <pre style={{
      background   : 'var(--bg-alt)',
      border       : '1px solid var(--border)',
      borderRadius : 'var(--r-sm)',
      padding      : 'var(--sp-4)',
      fontFamily   : 'var(--font-mono)',
      fontSize     : 13,
      color        : 'var(--text-primary)',
      overflowX    : 'auto',
      lineHeight   : 1.6,
      whiteSpace   : 'pre-wrap',
      wordBreak    : 'break-word',
      ...style,
    }}>
      {children}
    </pre>
  );
}
