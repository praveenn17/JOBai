/**
 * Confirm.jsx — Modal confirmation dialog, light theme.
 */
import React, { createContext, useContext, useState, useCallback } from 'react';
import { Btn } from './UI';

const ConfirmCtx = createContext(null);

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);

  const confirm = useCallback((message, opts = {}) =>
    new Promise(resolve => setState({ message, resolve, opts })), []);

  const handle = (val) => { state?.resolve(val); setState(null); };

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {state && (
        <div style={{
          position       : 'fixed',
          inset          : 0,
          background     : 'rgba(28, 12, 5, 0.48)',
          backdropFilter : 'blur(6px)',
          zIndex         : 'var(--z-modal)',
          display        : 'flex',
          alignItems     : 'center',
          justifyContent : 'center',
          padding        : 20,
          animation      : 'fadeIn 0.15s var(--ease-out)',
        }}>
          <div style={{
            background  : 'var(--surface)',
            border      : '1px solid var(--border)',
            borderRadius: 'var(--r-xl)',
            padding     : 30,
            maxWidth    : 420,
            width       : '100%',
            boxShadow   : 'var(--shadow-xl)',
            animation   : 'popIn 0.2s var(--ease-out)',
          }}>
            {/* Icon */}
            <div style={{
              width         : 44,
              height        : 44,
              borderRadius  : 'var(--r-md)',
              background    : state.opts?.danger ? 'var(--red-bg)' : 'var(--accent-light)',
              border        : `1px solid ${state.opts?.danger ? 'var(--red-border)' : 'var(--accent-mid)'}`,
              display       : 'flex',
              alignItems    : 'center',
              justifyContent: 'center',
              marginBottom  : 'var(--sp-4)',
              fontSize      : 20,
            }}>
              {state.opts?.danger ? '⚠' : '?'}
            </div>

            <h3 style={{
              color       : 'var(--text-primary)',
              fontFamily  : 'var(--font-heading)',
              fontWeight  : 700,
              fontSize    : 16,
              marginBottom: 8,
            }}>
              {state.opts?.title || 'Confirm Action'}
            </h3>
            <p style={{
              color       : 'var(--text-secondary)',
              fontSize    : 14,
              lineHeight  : 1.6,
              marginBottom: 24,
            }}>
              {state.message}
            </p>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <Btn variant="secondary" size="sm" onClick={() => handle(false)}>
                Cancel
              </Btn>
              <Btn
                variant={state.opts?.danger ? 'danger' : 'primary'}
                size="sm"
                onClick={() => handle(true)}
              >
                {state.opts?.confirmLabel || 'Confirm'}
              </Btn>
            </div>
          </div>
        </div>
      )}
    </ConfirmCtx.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmCtx);
  if (!ctx) throw new Error('useConfirm must be used inside ConfirmProvider');
  return ctx;
}
