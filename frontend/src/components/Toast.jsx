/**
 * Toast.jsx — Light-theme notification toasts.
 */
import React, { createContext, useContext, useState, useCallback } from 'react';

const ToastCtx = createContext(null);
let toastId = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const add = useCallback((message, type = 'info', duration = 4000) => {
    const id = ++toastId;
    setToasts(t => [...t, { id, message, type }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), duration);
    return id;
  }, []);

  const remove = useCallback((id) => setToasts(t => t.filter(x => x.id !== id)), []);

  const toast = {
    success : (msg, d) => add(msg, 'success', d),
    error   : (msg, d) => add(msg, 'error',   d || 6000),
    info    : (msg, d) => add(msg, 'info',    d),
    warning : (msg, d) => add(msg, 'warning', d),
    addToast: (msg, type = 'info', d) => (toast[type] || toast.info)(msg, d),
  };

  const palette = {
    success: { bg: 'var(--green-bg)',   border: 'var(--green-border)',  bar: 'var(--green)',  icon: '✓', iconBg: '#16a34a' },
    error  : { bg: 'var(--red-bg)',     border: 'var(--red-border)',    bar: 'var(--red)',    icon: '✕', iconBg: '#dc2626' },
    info   : { bg: 'var(--accent-light)',border:'var(--accent-mid)',    bar: 'var(--accent)', icon: 'i', iconBg: '#2563eb' },
    warning: { bg: 'var(--yellow-bg)',  border: 'var(--yellow-border)', bar: 'var(--yellow)', icon: '!', iconBg: '#d97706' },
  };

  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div style={{
        position     : 'fixed',
        bottom       : 24,
        right        : 24,
        zIndex       : 'var(--z-toast)',
        display      : 'flex',
        flexDirection: 'column',
        gap          : 10,
        maxWidth     : 380,
        pointerEvents: 'none',
      }}>
        {toasts.map(({ id, message, type }) => {
          const c = palette[type] || palette.info;
          return (
            <div key={id} style={{
              background  : c.bg,
              border      : `1px solid ${c.border}`,
              borderLeft  : `3px solid ${c.bar}`,
              borderRadius: 'var(--r-md)',
              padding     : '12px 16px',
              display     : 'flex',
              alignItems  : 'flex-start',
              gap         : 10,
              boxShadow   : 'var(--shadow-lg)',
              animation   : 'slideIn 0.25s var(--ease-out)',
              pointerEvents: 'all',
              minWidth    : 280,
            }}>
              <span style={{
                width         : 20,
                height        : 20,
                borderRadius  : '50%',
                background    : c.iconBg,
                display       : 'flex',
                alignItems    : 'center',
                justifyContent: 'center',
                fontSize      : 10,
                fontWeight    : 700,
                color         : '#fff',
                flexShrink    : 0,
              }}>
                {c.icon}
              </span>
              <span style={{
                fontSize  : 13,
                color     : 'var(--text-primary)',
                flex      : 1,
                lineHeight: 1.5,
                fontFamily: 'var(--font-body)',
              }}>
                {message}
              </span>
              <button
                onClick={() => remove(id)}
                style={{
                  background: 'none',
                  border    : 'none',
                  color     : 'var(--text-tertiary)',
                  cursor    : 'pointer',
                  fontSize  : 18,
                  lineHeight: 1,
                  flexShrink: 0,
                  padding   : 0,
                  transition: 'color var(--t-fast)',
                }}
                onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; }}
                onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-tertiary)'; }}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
