/**
 * UI.jsx — JOBai Warm Cream / Orange / Espresso-Brown Design Primitives
 * Light-only theme with warm gradients, pill controls, and 60fps reveal/hover motion.
 */
import React, { useEffect, useRef, useState } from 'react';

// ── Scroll / Mount Reveal Hook (IntersectionObserver) ────────
export function useReveal(ref) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setVisible(true);
      return;
    }
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            io.disconnect();
            break;
          }
        }
      },
      { threshold: 0.05, rootMargin: '40px 0px' }
    );
    io.observe(el);
    // Fallback so elements mounted inside scrollable containers always reveal promptly
    const fallback = setTimeout(() => setVisible(true), 220);
    return () => {
      clearTimeout(fallback);
      io.disconnect();
    };
  }, [ref]);

  return visible;
}

// ── Count-up hook for numeric stats ──────────────────────────
export function useCountUp(targetValue, duration = 650) {
  const [display, setDisplay] = useState(targetValue);

  useEffect(() => {
    const raw = String(targetValue ?? 0);
    const match = raw.match(/^([^0-9.-]*)(-?\d+(?:\.\d+)?)(.*)$/);
    if (!match) {
      setDisplay(targetValue);
      return;
    }
    const [, prefix, numStr, suffix] = match;
    const end = parseFloat(numStr);
    if (!Number.isFinite(end) || end === 0) {
      setDisplay(targetValue);
      return;
    }
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(targetValue);
      return;
    }
    const isFloat = numStr.includes('.');
    const startTs = performance.now();
    let raf = 0;

    const tick = (now) => {
      const t = Math.min(1, (now - startTs) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = end * eased;
      const formatted = isFloat ? cur.toFixed(1) : Math.round(cur);
      setDisplay(`${prefix}${formatted}${suffix}`);
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        setDisplay(targetValue);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [targetValue, duration]);

  return display;
}

// ── Corner "+" hairline marks for signature TasteSkill cards ─
function CornerMarks({ light = false }) {
  const color = light ? 'rgba(255, 233, 216, 0.35)' : 'rgba(58, 26, 10, 0.22)';
  const base = {
    position: 'absolute',
    fontSize: 12,
    lineHeight: 1,
    fontWeight: 400,
    color,
    pointerEvents: 'none',
    userSelect: 'none',
    fontFamily: 'var(--font-mono)',
  };
  return (
    <>
      <span aria-hidden="true" style={{ ...base, top: 10, left: 12 }}>+</span>
      <span aria-hidden="true" style={{ ...base, top: 10, right: 12 }}>+</span>
      <span aria-hidden="true" style={{ ...base, bottom: 10, left: 12 }}>+</span>
      <span aria-hidden="true" style={{ ...base, bottom: 10, right: 12 }}>+</span>
    </>
  );
}

// ── Card ─────────────────────────────────────────────────────
export function Card({ children, style, hover, accent, glow, corners, padding, className = '' }) {
  const ref = useRef(null);
  const visible = useReveal(ref);

  const base = {
    background  : glow ? 'var(--grad-warm-surface)' : 'var(--surface)',
    border      : '1px solid var(--border)',
    borderRadius: 'var(--r-lg)',
    padding     : padding ?? 'var(--sp-6)',
    boxShadow   : 'var(--shadow-sm)',
    transition  : 'transform var(--t-base) var(--ease-out), box-shadow var(--t-base) var(--ease-out), border-color var(--t-base) var(--ease-out), opacity 0.45s var(--ease-out), filter 0.45s var(--ease-out)',
    position    : 'relative',
    overflow    : 'hidden',
    ...style,
  };
  if (accent) {
    base.borderTop = '3px solid var(--orange-500)';
  }

  return (
    <div
      ref={ref}
      className={`reveal-item ${visible ? 'is-visible' : ''} ${glow ? 'warm-grid-surface' : ''} ${className}`.trim()}
      style={base}
      onMouseEnter={hover ? e => {
        e.currentTarget.style.transform = 'translateY(-3px)';
        e.currentTarget.style.boxShadow = 'var(--shadow-md), 0 8px 24px rgba(242, 99, 15, 0.12)';
        e.currentTarget.style.borderColor = 'rgba(242, 99, 15, 0.28)';
      } : undefined}
      onMouseLeave={hover ? e => {
        e.currentTarget.style.transform = 'translateY(0)';
        e.currentTarget.style.boxShadow = style?.boxShadow || 'var(--shadow-sm)';
        e.currentTarget.style.borderColor = 'var(--border)';
      } : undefined}
    >
      {corners && <CornerMarks />}
      {children}
    </div>
  );
}

// ── Button (Pill-first) ──────────────────────────────────────
export function Btn({
  children, onClick, variant = 'primary', disabled, loading,
  style, size = 'md', type = 'button', fullWidth, title,
}) {
  const sizes = {
    xs: { fontSize: 12, padding: '5px 12px',  gap: 5 },
    sm: { fontSize: 13, padding: '7px 16px',  gap: 6 },
    md: { fontSize: 14, padding: '10px 22px', gap: 8 },
    lg: { fontSize: 15, padding: '13px 30px', gap: 9 },
  };
  const sz = sizes[size] || sizes.md;

  const variants = {
    primary  : {
      background: 'var(--grad-orange)',
      color     : '#FFFFFF',
      border    : '1px solid rgba(212, 79, 5, 0.4)',
      boxShadow : 'var(--shadow-accent)',
    },
    secondary: {
      background: 'var(--cream)',
      color     : 'var(--text-primary)',
      border    : '1px solid var(--border-strong)',
      boxShadow : 'var(--shadow-xs)',
    },
    ghost    : {
      background: 'var(--surface)',
      color     : 'var(--brown-700)',
      border    : '1px solid var(--border-strong)',
      boxShadow : 'var(--shadow-xs)',
    },
    danger   : {
      background: 'var(--red-bg)',
      color     : 'var(--red)',
      border    : '1px solid var(--red-border)',
      boxShadow : 'none',
    },
    success  : {
      background: 'var(--green-bg)',
      color     : 'var(--green)',
      border    : '1px solid var(--green-border)',
      boxShadow : 'none',
    },
    link     : {
      background: 'transparent',
      color     : 'var(--orange-500)',
      border    : 'none',
      boxShadow : 'none',
      padding   : 0,
    },
  };
  const v = variants[variant] || variants.primary;

  return (
    <button
      type={type}
      title={title}
      disabled={disabled || loading}
      onClick={onClick}
      style={{
        display       : 'inline-flex',
        alignItems    : 'center',
        justifyContent: 'center',
        gap           : sz.gap,
        fontSize      : sz.fontSize,
        padding       : sz.padding,
        borderRadius  : 'var(--r-pill)',
        fontFamily    : 'var(--font-body)',
        fontWeight    : 600,
        cursor        : disabled || loading ? 'not-allowed' : 'pointer',
        transition    : 'transform var(--t-fast) var(--ease-out), box-shadow var(--t-fast) var(--ease-out), filter var(--t-fast) var(--ease-out)',
        outline       : 'none',
        opacity       : disabled || loading ? 0.55 : 1,
        width         : fullWidth ? '100%' : undefined,
        whiteSpace    : 'nowrap',
        letterSpacing : '-0.01em',
        ...v,
        ...style,
      }}
      onMouseEnter={(!disabled && !loading) ? e => {
        e.currentTarget.style.transform = 'translateY(-1.5px)';
        if (variant === 'primary') {
          e.currentTarget.style.boxShadow = 'var(--shadow-accent-lg)';
          e.currentTarget.style.filter = 'brightness(1.04)';
        } else if (variant === 'secondary' || variant === 'ghost') {
          e.currentTarget.style.borderColor = 'var(--orange-500)';
          e.currentTarget.style.background = 'var(--peach-100)';
        }
      } : undefined}
      onMouseLeave={(!disabled && !loading) ? e => {
        e.currentTarget.style.transform = 'translateY(0) scale(1)';
        e.currentTarget.style.filter = '';
        e.currentTarget.style.boxShadow = style?.boxShadow || v.boxShadow;
        if (variant === 'secondary' || variant === 'ghost') {
          e.currentTarget.style.borderColor = style?.borderColor || 'var(--border-strong)';
          e.currentTarget.style.background = style?.background || v.background;
        }
      } : undefined}
      onMouseDown={(!disabled && !loading) ? e => {
        e.currentTarget.style.transform = 'scale(0.97)';
      } : undefined}
      onMouseUp={(!disabled && !loading) ? e => {
        e.currentTarget.style.transform = 'translateY(-1.5px)';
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, ...containerStyle }}>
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
            position: 'absolute', left: 13, top: '50%', transform: 'translateY(-50%)',
            color: 'var(--text-tertiary)', pointerEvents: 'none', display: 'flex',
          }}>
            <Icon size={15} />
          </span>
        )}
        <input
          style={{
            width       : '100%',
            background  : 'var(--cream)',
            border      : `1px solid ${error ? 'var(--red)' : 'var(--border-strong)'}`,
            borderRadius: 'var(--r-sm)',
            padding     : Icon ? '11px 14px 11px 38px' : '11px 14px',
            color       : 'var(--text-primary)',
            fontSize    : 14,
            fontFamily  : 'var(--font-body)',
            outline     : 'none',
            transition  : 'border-color var(--t-fast), box-shadow var(--t-fast), background var(--t-fast)',
            boxShadow   : 'var(--shadow-xs)',
            ...style,
          }}
          onFocus={e => {
            e.target.style.background = '#FFFDF9';
            e.target.style.borderColor = error ? 'var(--red)' : 'var(--orange-500)';
            e.target.style.boxShadow   = error ? '0 0 0 3px rgba(163,40,26,0.14)' : '0 0 0 3px rgba(242,99,15,0.16)';
          }}
          onBlur={e => {
            e.target.style.background = style?.background || 'var(--cream)';
            e.target.style.borderColor = error ? 'var(--red)' : 'var(--border-strong)';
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {label && (
        <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
          {label}
        </label>
      )}
      <textarea
        style={{
          background  : 'var(--cream)',
          border      : `1px solid ${error ? 'var(--red)' : 'var(--border-strong)'}`,
          borderRadius: 'var(--r-sm)',
          padding     : '11px 14px',
          color       : 'var(--text-primary)',
          fontSize    : 13,
          fontFamily  : 'var(--font-mono)',
          outline     : 'none',
          resize      : 'vertical',
          minHeight   : 120,
          lineHeight  : 1.6,
          transition  : 'border-color var(--t-fast), box-shadow var(--t-fast), background var(--t-fast)',
          boxShadow   : 'var(--shadow-xs)',
          ...style,
        }}
        onFocus={e => {
          e.target.style.background = '#FFFDF9';
          e.target.style.borderColor = error ? 'var(--red)' : 'var(--orange-500)';
          e.target.style.boxShadow   = error ? '0 0 0 3px rgba(163,40,26,0.14)' : '0 0 0 3px rgba(242,99,15,0.16)';
        }}
        onBlur={e => {
          e.target.style.background = style?.background || 'var(--cream)';
          e.target.style.borderColor = error ? 'var(--red)' : 'var(--border-strong)';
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {label && (
        <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
          {label}
        </label>
      )}
      <select
        style={{
          width       : '100%',
          background  : 'var(--cream)',
          border      : `1px solid ${error ? 'var(--red)' : 'var(--border-strong)'}`,
          borderRadius: 'var(--r-sm)',
          padding     : '11px 14px',
          color       : 'var(--text-primary)',
          fontSize    : 14,
          fontFamily  : 'var(--font-body)',
          outline     : 'none',
          cursor      : 'pointer',
          transition  : 'border-color var(--t-fast), box-shadow var(--t-fast)',
          boxShadow   : 'var(--shadow-xs)',
          appearance  : 'auto',
          colorScheme : 'light',
          ...style,
        }}
        onFocus={e => {
          e.target.style.borderColor = 'var(--orange-500)';
          e.target.style.boxShadow   = '0 0 0 3px rgba(242,99,15,0.16)';
        }}
        onBlur={e => {
          e.target.style.borderColor = error ? 'var(--red)' : 'var(--border-strong)';
          e.target.style.boxShadow   = 'var(--shadow-xs)';
        }}
        {...props}
      >
        {children}
      </select>
      {error && <span style={{ fontSize: 12, color: 'var(--red)', fontWeight: 500 }}>{error}</span>}
      {hint && !error && <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{hint}</span>}
    </div>
  );
}

// ── Badge (Warm semantic pills — zero blue) ──────────────────
export function Badge({ children, color = 'info', size = 'sm' }) {
  const palette = {
    green : { bg: 'var(--green-bg)',  color: 'var(--green)',  border: 'var(--green-border)' },
    red   : { bg: 'var(--red-bg)',    color: 'var(--red)',    border: 'var(--red-border)' },
    yellow: { bg: 'var(--yellow-bg)', color: 'var(--yellow)', border: 'var(--yellow-border)' },
    info  : { bg: 'var(--info-bg)',   color: 'var(--info)',   border: 'var(--info-border)' },
    orange: { bg: 'var(--info-bg)',   color: 'var(--info)',   border: 'var(--info-border)' },
    blue  : { bg: 'var(--info-bg)',   color: 'var(--info)',   border: 'var(--info-border)' }, // Mapped to soft brown-orange
    purple: { bg: 'var(--purple-bg)', color: 'var(--purple)', border: 'var(--purple-border)' },
    gray  : { bg: 'var(--bg-alt)',    color: 'var(--text-secondary)', border: 'var(--border)' },
  };
  const p = palette[color] || palette.info;
  return (
    <span style={{
      display      : 'inline-flex',
      alignItems   : 'center',
      gap          : 4,
      padding      : size === 'xs' ? '2px 8px' : '4px 11px',
      borderRadius : 'var(--r-pill)',
      fontSize     : size === 'xs' ? 10 : 11,
      fontWeight   : 700,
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

// ── ScoreRing (Orange gradient progress ring) ────────────────
export function ScoreRing({ score, size = 72, label }) {
  const r    = (size - 10) / 2;
  const circ = 2 * Math.PI * r;
  const pct  = Math.min(100, Math.max(0, Number(score) || 0));
  const dash = circ * (pct / 100);
  const gradId = `scoreGrad-${size}-${Math.round(pct)}`;
  const textColor = pct >= 80 ? 'var(--green)' : pct >= 50 ? 'var(--orange-500)' : 'var(--red)';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0 }}>
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FF7A1F" />
            <stop offset="100%" stopColor="#F2630F" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--peach-100)" strokeWidth={6} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={pct >= 80 ? 'var(--green)' : pct >= 50 ? `url(#${gradId})` : 'var(--red)'}
          strokeWidth={6}
          strokeDasharray={`${dash} ${circ - dash}`}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dasharray 0.7s var(--ease-out)' }}
        />
        <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central"
          style={{ fill: textColor, fontSize: size * 0.22, fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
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
    info   : { bg: 'var(--info-bg)',   border: 'var(--info-border)',   color: 'var(--info)',   icon: 'i' },
    success: { bg: 'var(--green-bg)',  border: 'var(--green-border)',  color: 'var(--green)',  icon: '✓' },
    error  : { bg: 'var(--red-bg)',    border: 'var(--red-border)',    color: 'var(--red)',    icon: '✕' },
    warning: { bg: 'var(--yellow-bg)', border: 'var(--yellow-border)', color: 'var(--yellow)', icon: '!' },
  };
  const s = map[type] || map.info;
  return (
    <div style={{
      background  : s.bg,
      border      : `1px solid ${s.border}`,
      borderLeft  : `4px solid ${s.color}`,
      borderRadius: 'var(--r-md)',
      padding     : '13px 18px',
      color       : s.color,
      fontSize    : 14,
      lineHeight  : 1.55,
      display     : 'flex',
      alignItems  : 'flex-start',
      gap         : 12,
      animation   : 'fadeIn var(--t-base) var(--ease-out)',
      ...style,
    }}>
      <span style={{
        width: 22, height: 22, borderRadius: '50%', background: s.color,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 11, fontWeight: 700, color: '#fff', flexShrink: 0, marginTop: 1,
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
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 'var(--sp-6)', flexWrap: 'wrap', ...style }}>
      <div style={{ minWidth: 0, flex: '1 1 260px' }}>
        <h1 style={{
          fontFamily   : 'var(--font-heading)',
          fontWeight   : 800,
          fontSize     : 'clamp(1.6rem, 2.5vw, 2.1rem)',
          color        : 'var(--text-primary)',
          margin       : 0,
          lineHeight   : 1.12,
          letterSpacing: '-0.03em',
        }}>
          {children}
        </h1>
        {sub && (
          <p style={{ color: 'var(--text-secondary)', fontSize: 14.5, marginTop: 6, marginBottom: 0, lineHeight: 1.55 }}>
            {sub}
          </p>
        )}
      </div>
      {action && <div style={{ flexShrink: 0, alignSelf: 'center' }}>{action}</div>}
    </div>
  );
}

// ── StatCard (Vertical warm stack + fluid value + count-up) ──
export function StatCard({ label, value, icon: Icon, color, sub, trend, countUp = true }) {
  const c = color || 'var(--orange-500)';
  const animatedVal = useCountUp(countUp ? value : String(value));
  const displayed = countUp ? animatedVal : value;

  return (
    <Card
      hover
      glow
      padding="20px"
      style={{
        display      : 'flex',
        flexDirection: 'column',
        alignItems   : 'flex-start',
        gap          : 12,
        minWidth     : 0,
        width        : '100%',
        borderRadius : 'var(--r-lg)',
      }}
    >
      {Icon && (
        <div style={{
          width       : 44,
          height      : 44,
          borderRadius: 14,
          background  : `color-mix(in srgb, ${c} 15%, #FFFDF9)`,
          border      : `1px solid color-mix(in srgb, ${c} 28%, transparent)`,
          display     : 'flex',
          alignItems  : 'center',
          justifyContent: 'center',
          flexShrink  : 0,
        }}>
          <Icon size={20} color={c} strokeWidth={2.1} />
        </div>
      )}
      <div style={{ width: '100%', minWidth: 0 }}>
        <div style={{
          fontSize     : 'clamp(1.5rem, 2.2vw, 2rem)',
          fontWeight   : 800,
          color        : 'var(--text-primary)',
          fontFamily   : 'var(--font-heading)',
          letterSpacing: '-0.03em',
          lineHeight   : 1.1,
          whiteSpace   : 'nowrap',
          marginBottom : 6,
        }}>
          {displayed}
        </div>
        <div style={{
          fontSize    : 13.5,
          color       : 'var(--text-secondary)',
          fontWeight  : 600,
          lineHeight  : 1.35,
          overflowWrap: 'anywhere',
          whiteSpace  : 'normal',
        }}>
          {label}
        </div>
        {sub && (
          <div style={{
            fontSize    : 12,
            color       : 'var(--text-tertiary)',
            marginTop   : 4,
            lineHeight  : 1.35,
            overflowWrap: 'anywhere',
          }}>
            {sub}
          </div>
        )}
        {trend !== undefined && (
          <div style={{
            fontSize: 12, fontWeight: 700, marginTop: 6,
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
    <Card glow corners style={{
      textAlign: 'center',
      padding  : '56px 24px',
      color    : 'var(--text-secondary)',
      ...style,
    }}>
      {Icon && (
        <div style={{
          width         : 60,
          height        : 60,
          borderRadius  : 'var(--r-md)',
          background    : 'var(--peach-100)',
          border        : '1px solid var(--peach-200)',
          display       : 'inline-flex',
          alignItems    : 'center',
          justifyContent: 'center',
          marginBottom  : 'var(--sp-4)',
        }}>
          <Icon size={26} color="var(--orange-500)" />
        </div>
      )}
      <p style={{ fontWeight: 700, fontSize: 16, color: 'var(--text-primary)', marginBottom: 6 }}>
        {title}
      </p>
      {sub && (
        <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', maxWidth: 380, margin: '0 auto 20px', lineHeight: 1.6 }}>
          {sub}
        </p>
      )}
      {action && <div>{action}</div>}
    </Card>
  );
}

// ── Divider ────────────────────────────────────────────────
export function Divider({ label, style }) {
  if (label) return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '10px 0', ...style }}>
      <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
      <span style={{ fontSize: 12, color: 'var(--text-tertiary)', fontWeight: 600, whiteSpace: 'nowrap' }}>{label}</span>
      <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
    </div>
  );
  return <div style={{ height: 1, background: 'var(--border)', margin: '16px 0', ...style }} />;
}

// ── Chip / Tag ─────────────────────────────────────────────
export function Chip({ children, onRemove, style }) {
  return (
    <span style={{
      display     : 'inline-flex',
      alignItems  : 'center',
      gap         : 6,
      padding     : '5px 12px',
      borderRadius: 'var(--r-pill)',
      background  : 'var(--peach-100)',
      border      : '1px solid var(--peach-200)',
      color       : 'var(--info)',
      fontSize    : 12,
      fontWeight  : 600,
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

// ── Skeleton (Warm peach shimmer) ──────────────────────────
export function Skeleton({ width, height = 16, radius, style }) {
  return (
    <div style={{
      width         : width || '100%',
      height,
      borderRadius  : radius || 'var(--r-sm)',
      background    : 'linear-gradient(90deg, #FFE9D8 20%, #FFD3B3 50%, #FFE9D8 80%)',
      backgroundSize: '200% 100%',
      animation     : 'peachShimmer 1.5s ease infinite',
      ...style,
    }} />
  );
}

// ── Progress Bar (Orange gradient) ─────────────────────────
export function ProgressBar({ value, max = 100, color, label, showValue, style }) {
  const pct = Math.min(100, Math.round(((value || 0) / (max || 100)) * 100));
  const bg = color || 'var(--grad-orange)';
  return (
    <div style={style}>
      {(label || showValue) && (
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
          {label && <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 600 }}>{label}</span>}
          {showValue && <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>{pct}%</span>}
        </div>
      )}
      <div style={{ background: 'var(--peach-100)', borderRadius: 'var(--r-pill)', height: 8, overflow: 'hidden', border: '1px solid var(--border)' }}>
        <div style={{
          height      : '100%',
          width       : `${pct}%`,
          background  : bg,
          borderRadius: 'var(--r-pill)',
          transition  : 'width 0.55s var(--ease-out)',
        }} />
      </div>
    </div>
  );
}

// ── Code Block ─────────────────────────────────────────────
export function Code({ children, style }) {
  return (
    <pre style={{
      background  : 'var(--bg-alt)',
      border      : '1px solid var(--border)',
      borderRadius: 'var(--r-sm)',
      padding     : 'var(--sp-4)',
      fontFamily  : 'var(--font-mono)',
      fontSize    : 13,
      color       : 'var(--text-primary)',
      overflowX   : 'auto',
      lineHeight  : 1.6,
      whiteSpace  : 'pre-wrap',
      wordBreak   : 'break-word',
      ...style,
    }}>
      {children}
    </pre>
  );
}
