import React, { useState, useEffect } from 'react';

/**
 * AIThinking — animated progress bar with rotating status messages
 * Shows while waiting for AI responses
 */
export function AIThinking({ messages = [], active = true }) {
  const defaultMsgs = [
    'Reading job description…',
    'Comparing with your resume…',
    'Scoring skill matches…',
    'Checking experience requirements…',
    'Calculating match percentage…',
    'Generating analysis…',
  ];

  const allMsgs = messages.length ? messages : defaultMsgs;
  const [msgIdx, setMsgIdx] = useState(0);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (!active) return;
    const msgTimer = setInterval(() => {
      setMsgIdx(i => (i + 1) % allMsgs.length);
    }, 1800);
    const progTimer = setInterval(() => {
      setProgress(p => Math.min(p + Math.random() * 8, 92));
    }, 400);
    return () => { clearInterval(msgTimer); clearInterval(progTimer); };
  }, [active, allMsgs.length]);

  useEffect(() => {
    if (!active) { setProgress(0); setMsgIdx(0); }
  }, [active]);

  if (!active) return null;

  return (
    <div style={{
      background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12,
      padding: '24px 28px', textAlign: 'center', boxShadow: 'var(--shadow-sm)'
    }}>
      {/* Animated rings */}
      <div style={{ position: 'relative', width: 64, height: 64, margin: '0 auto 20px' }}>
        {[0, 1, 2].map(i => (
          <div key={i} style={{
            position: 'absolute', inset: i * 8, borderRadius: '50%',
            border: `2px solid rgba(242,99,15,${0.65 - i * 0.18})`,
            animation: `pulse${i} ${1.2 + i * 0.4}s ease-in-out infinite alternate`,
          }} />
        ))}
        <div style={{ position: 'absolute', inset: 24, borderRadius: '50%', background: 'var(--grad-orange)', boxShadow: '0 0 18px rgba(242,99,15,0.45)' }} />
        <style>{`
          @keyframes pulse0 { to { transform: scale(1.1); opacity: 0.4; } }
          @keyframes pulse1 { to { transform: scale(1.08); opacity: 0.3; } }
          @keyframes pulse2 { to { transform: scale(1.06); opacity: 0.2; } }
        `}</style>
      </div>

      {/* Status text */}
      <p style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--orange-500)', marginBottom: 16, minHeight: 20, fontWeight: 600 }}>
        {allMsgs[msgIdx]}
      </p>

      {/* Progress bar */}
      <div style={{ background: 'var(--peach-100)', borderRadius: 99, height: 7, overflow: 'hidden' }}>
        <div style={{
          height: '100%', borderRadius: 99, background: 'var(--grad-orange)',
          width: `${progress}%`, transition: 'width 0.4s ease',
        }} />
      </div>
      <p style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 8, fontFamily: 'var(--font-mono)' }}>
        {Math.round(progress)}% complete
      </p>
    </div>
  );
}

/**
 * StepProgress — show multi-step workflow progress
 */
export function StepProgress({ steps, current }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 0, marginBottom: 24 }}>
      {steps.map((step, i) => {
        const done = i < current;
        const active = i === current;
        const color = done ? 'var(--green)' : active ? 'var(--orange-500)' : 'var(--border-strong)';
        return (
          <React.Fragment key={i}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, flex: 1 }}>
              <div style={{
                width: 32, height: 32, borderRadius: '50%',
                background: done ? 'var(--green-bg)' : active ? 'var(--peach-100)' : 'var(--bg-alt)',
                border: `2px solid ${color}`, display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 12, fontWeight: 700, color: done ? 'var(--green)' : active ? 'var(--orange-500)' : 'var(--text-tertiary)',
                boxShadow: active ? '0 0 14px rgba(242,99,15,0.22)' : 'none',
                transition: 'all 0.3s'
              }}>
                {done ? '✓' : i + 1}
              </div>
              <span style={{ fontSize: 11, color: active ? 'var(--orange-500)' : done ? 'var(--green)' : 'var(--text-tertiary)', textAlign: 'center', maxWidth: 80, fontWeight: active ? 700 : 500 }}>
                {step}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div style={{ height: 2, flex: 0.5, background: done ? 'var(--green)' : 'var(--border)', marginBottom: 24, transition: 'background 0.3s' }} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
