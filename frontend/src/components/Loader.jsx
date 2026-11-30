/**
 * Loader.jsx — Lightweight spinner, light theme.
 */
import React from 'react';

export default function Loader({ fullScreen, size = 32, text = '' }) {
  const spinner = (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      {/* Animated ring */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 50 50"
        style={{ animation: 'spin 0.75s linear infinite' }}
      >
        <circle cx="25" cy="25" r="20" fill="none"
          stroke="var(--border)" strokeWidth="4" />
        <circle cx="25" cy="25" r="20" fill="none"
          stroke="var(--accent)" strokeWidth="4"
          strokeDasharray="80 20" strokeLinecap="round" />
      </svg>
      {text && (
        <p style={{
          color      : 'var(--text-tertiary)',
          fontSize   : 13,
          fontFamily : 'var(--font-mono)',
          fontWeight : 500,
        }}>
          {text}
        </p>
      )}
    </div>
  );

  if (fullScreen) {
    return (
      <div style={{
        position       : 'fixed',
        inset          : 0,
        background     : 'var(--bg)',
        display        : 'flex',
        alignItems     : 'center',
        justifyContent : 'center',
        zIndex         : 9999,
      }}>
        {spinner}
      </div>
    );
  }

  return spinner;
}
