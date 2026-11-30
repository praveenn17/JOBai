/**
 * Auth.jsx — Unified Sign In / Sign Up page with two-factor authentication
 *
 * State machine driven by authStore.authStep:
 *   'mode'        → Choose Sign In or Sign Up
 *   'credentials' → Enter credentials (different form per authMode)
 *   'otp'         → Enter 6-digit OTP from email
 *   'done'        → Auth complete, App.jsx handles redirect
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import useAuthStore from '../store/authStore';
import {
  Zap, Lock, Sparkles, ShieldCheck, Eye, EyeOff,
  Mail, ArrowLeft, Clock, Check, AlertCircle, ArrowRight
} from 'lucide-react';

// ─── Password Strength ────────────────────────────────────────────────────────

function getPasswordStrength(pwd) {
  if (!pwd) return { score: 0, label: '', color: 'var(--border)' };
  let score = 0;
  if (pwd.length >= 8)  score++;
  if (pwd.length >= 12) score++;
  if (/[A-Z]/.test(pwd)) score++;
  if (/[0-9]/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;
  const levels = [
    { label: 'Too weak',    color: 'var(--red)' },
    { label: 'Weak',        color: '#f97316' },
    { label: 'Fair',        color: 'var(--yellow)' },
    { label: 'Good',        color: 'var(--green)' },
    { label: 'Strong',      color: 'var(--accent)' },
    { label: 'Very strong', color: 'var(--purple)' },
  ];
  return { score, ...levels[Math.min(score, 5)] };
}

// ─── OTP Input Component ──────────────────────────────────────────────────────

function OtpInput({ value, onChange, disabled }) {
  const digits = value.split('').concat(Array(6).fill('')).slice(0, 6);
  const refs = useRef([]);

  const setDigit = (idx, char) => {
    const d = [...digits];
    d[idx] = char.slice(-1);
    const newVal = d.join('');
    onChange(newVal);
    if (char && idx < 5) {
      setTimeout(() => refs.current[idx + 1]?.focus(), 10);
    }
  };

  const handleKey = (idx, e) => {
    if (e.key === 'Backspace' && !digits[idx] && idx > 0) {
      const d = [...digits];
      d[idx - 1] = '';
      onChange(d.join(''));
      setTimeout(() => refs.current[idx - 1]?.focus(), 10);
    }
    if (e.key === 'ArrowLeft' && idx > 0) refs.current[idx - 1]?.focus();
    if (e.key === 'ArrowRight' && idx < 5) refs.current[idx + 1]?.focus();
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    onChange(pasted.padEnd(6, '').slice(0, 6));
    const focusIdx = Math.min(pasted.length, 5);
    setTimeout(() => refs.current[focusIdx]?.focus(), 10);
  };

  return (
    <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={el => refs.current[i] = el}
          type="text"
          inputMode="numeric"
          maxLength={1}
          value={d}
          disabled={disabled}
          onChange={e => setDigit(i, e.target.value.replace(/\D/g, ''))}
          onKeyDown={e => handleKey(i, e)}
          onPaste={handlePaste}
          onFocus={e => e.target.select()}
          style={{
            width: '48px', height: '58px',
            textAlign: 'center',
            fontSize: '22px', fontWeight: '700',
            fontFamily: 'var(--font-mono)',
            background: d ? 'var(--accent-light)' : 'var(--surface)',
            border: `2px solid ${d ? 'var(--accent)' : 'var(--border)'}`,
            borderRadius: 'var(--r-md)',
            color: 'var(--text-primary)',
            outline: 'none',
            transition: 'all var(--t-fast) var(--ease-out)',
            cursor: disabled ? 'not-allowed' : 'text',
            boxShadow: 'var(--shadow-xs)',
          }}
        />
      ))}
    </div>
  );
}

// ─── Countdown Timer ──────────────────────────────────────────────────────────

function Countdown({ seconds: initialSeconds, onExpire }) {
  const [secs, setSecs] = useState(initialSeconds);

  useEffect(() => {
    setSecs(initialSeconds);
    const iv = setInterval(() => setSecs(s => {
      if (s <= 1) { clearInterval(iv); onExpire?.(); return 0; }
      return s - 1;
    }), 1000);
    return () => clearInterval(iv);
  }, [initialSeconds]);

  const m = String(Math.floor(secs / 60)).padStart(2, '0');
  const s = String(secs % 60).padStart(2, '0');
  return (
    <span style={{
      color: secs < 60 ? 'var(--red)' : 'var(--text-secondary)',
      fontVariantNumeric: 'tabular-nums',
      fontFamily: 'var(--font-mono)',
      fontWeight: 600
    }}>
      {m}:{s}
    </span>
  );
}

// ─── Main Auth Page ───────────────────────────────────────────────────────────

export default function Auth() {
  const {
    authStep, authMode, pendingEmail, loading, error,
    signupStep1, signupStep2, signinStep1, signinStep2, resendOtp,
    clearError,
    resetAuthFlow,
  } = useAuthStore();

  // Credentials form state
  const [form, setForm] = useState({ name: '', email: '', password: '', confirmPassword: '', phone: '' });
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [formErr, setFormErr] = useState('');

  // OTP state
  const [otp, setOtp] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpExpired, setOtpExpired] = useState(false);
  const [otpKey, setOtpKey] = useState(0); // reset timer
  const [resendCooldown, setResendCooldown] = useState(60);
  const [resendMsg, setResendMsg] = useState('');
  const [verifying, setVerifying] = useState(false);
  const resendRef = useRef(null);

  // Resend cooldown ticker
  useEffect(() => {
    if (authStep !== 'otp') return;
    setResendCooldown(60);
    resendRef.current = setInterval(() => {
      setResendCooldown(c => { if (c <= 1) { clearInterval(resendRef.current); return 0; } return c - 1; });
    }, 1000);
    return () => clearInterval(resendRef.current);
  }, [authStep, otpKey]);

  const field = (k) => ({ value: form[k], onChange: e => { setForm(f => ({ ...f, [k]: e.target.value })); setFormErr(''); clearError(); } });
  const strength = getPasswordStrength(form.password);

  // ── Step handlers ────────────────────────────────────────────────────────

  const handleCredentials = async (e) => {
    e.preventDefault();
    setFormErr('');
    clearError();

    if (authMode === 'signup') {
      if (!form.name.trim()) return setFormErr('Full name is required.');
      if (!form.email.trim()) return setFormErr('Email is required.');
      if (form.password.length < 8) return setFormErr('Password must be at least 8 characters.');
      if (form.password !== form.confirmPassword) return setFormErr('Passwords do not match.');
      const res = await signupStep1(form.name.trim(), form.email.trim(), form.password, form.phone.trim() || undefined);
      if (!res.success) setFormErr(res.error);
    } else {
      if (!form.email.trim()) return setFormErr('Email is required.');
      if (!form.password) return setFormErr('Password is required.');
      const res = await signinStep1(form.email.trim(), form.password);
      if (!res.success) setFormErr(res.error);
    }
  };

  const handleOtp = useCallback(async (otpVal) => {
    const code = (otpVal ?? otp).replace(/\D/g, '');
    if (code.length !== 6) return;
    setOtpError('');
    setVerifying(true);
    try {
      let res;
      if (authMode === 'signup') {
        res = await signupStep2(pendingEmail, code);
      } else {
        res = await signinStep2(pendingEmail, code);
      }
      if (!res.success) {
        setOtpError(res.error);
        setOtp('');
      }
    } catch (_) {
      setOtpError('Verification failed. Please try again.');
    } finally {
      setVerifying(false);
    }
  }, [otp, authMode, pendingEmail, signupStep2, signinStep2]);

  const handleOtpChange = (val) => {
    setOtp(val);
    setOtpError('');
    if (val.replace(/\D/g, '').length === 6) {
      setTimeout(() => handleOtp(val), 100);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0) return;
    setResendMsg('');
    const purpose = authMode === 'signup' ? 'signup_verify' : 'signin_verify';
    const res = await resendOtp(pendingEmail, purpose);
    if (res.success) {
      setResendMsg('New verification code sent to your email.');
      setOtp('');
      setOtpExpired(false);
      setOtpKey(k => k + 1);
    } else {
      setOtpError(res.error);
    }
  };

  // ── Styles ────────────────────────────────────────────────────────────────

  const css = `
    .auth-input {
      width: 100%; padding: 11px 14px; border-radius: var(--r-sm);
      background: var(--surface); border: 1px solid var(--border);
      color: var(--text-primary); font-size: 14px; outline: none; transition: all var(--t-fast);
      font-family: var(--font-body); box-shadow: var(--shadow-xs);
    }
    .auth-input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(37,99,235,0.12); }
    .auth-input::placeholder { color: var(--text-tertiary); }
    .auth-btn {
      width: 100%; padding: 12px 20px; border-radius: var(--r-sm); border: 1px solid var(--accent); cursor: pointer;
      font-size: 15px; font-weight: 600; font-family: var(--font-body);
      background: var(--accent); color: var(--accent-fg);
      transition: all var(--t-fast) var(--ease-out); box-shadow: var(--shadow-accent);
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    }
    .auth-btn:hover:not(:disabled) { filter: brightness(0.93); transform: translateY(-1px); }
    .auth-btn:active:not(:disabled) { transform: translateY(0); }
    .auth-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .mode-btn {
      flex: 1; padding: 24px 18px; border-radius: var(--r-md); border: 1.5px solid var(--border);
      background: var(--surface); color: var(--text-secondary); cursor: pointer;
      font-size: 15px; font-weight: 600; font-family: var(--font-body); transition: all var(--t-fast) var(--ease-out);
      display: flex; flex-direction: column; align-items: center; gap: 10px; box-shadow: var(--shadow-sm);
    }
    .mode-btn:hover { border-color: var(--accent); background: var(--accent-light); color: var(--accent); transform: translateY(-2px); box-shadow: var(--shadow-md); }
    .auth-link { color: var(--accent); cursor: pointer; text-decoration: none; font-weight: 600; }
    .auth-link:hover { text-decoration: underline; }
    .pass-wrap { position: relative; }
    .pass-toggle { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); background: none; border: none; cursor: pointer; color: var(--text-tertiary); font-size: 16px; padding: 4px; display: flex; }
    .pass-toggle:hover { color: var(--text-primary); }
  `;

  const pageStyle = {
    minHeight: '100vh',
    background: 'radial-gradient(ellipse at 50% 0%, #e0e7ff 0%, var(--bg) 60%)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    padding: '24px', position: 'relative', overflow: 'hidden',
  };

  const cardStyle = {
    width: '100%', maxWidth: '440px',
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--r-xl)',
    padding: '40px 36px',
    boxShadow: 'var(--shadow-xl)',
    position: 'relative', zIndex: 1,
    animation: 'fadeIn var(--t-base) var(--ease-out)',
  };

  const errorBox = (msg) => msg ? (
    <div style={{
      background: 'var(--red-bg)', border: '1px solid var(--red-border)', borderLeft: '3px solid var(--red)',
      borderRadius: 'var(--r-sm)', padding: '10px 14px', color: 'var(--red)', fontSize: '13px',
      marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '8px'
    }}>
      <AlertCircle size={15} style={{ flexShrink: 0 }} />
      <span>{msg}</span>
    </div>
  ) : null;

  // ── Render: MODE ──────────────────────────────────────────────────────────
  if (authStep === 'mode') {
    return (
      <div style={pageStyle}>
        <style>{css}</style>

        <div style={cardStyle}>
          {/* Logo */}
          <div style={{ textAlign: 'center', marginBottom: '32px' }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              width: '52px', height: '52px', borderRadius: 'var(--r-md)',
              background: 'linear-gradient(135deg, var(--accent) 0%, #7c3aed 100%)',
              marginBottom: '14px', boxShadow: 'var(--shadow-accent)'
            }}>
              <Zap size={24} color="#fff" fill="#fff" />
            </div>
            <h1 style={{ margin: '0 0 6px', color: 'var(--text-primary)', fontSize: '24px', fontWeight: '800', letterSpacing: '-0.02em' }}>
              JobAI
            </h1>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '14px' }}>
              Intelligent job search & resume application platform
            </p>
          </div>

          <p style={{ textAlign: 'center', color: 'var(--text-secondary)', marginBottom: '20px', fontSize: '14px', fontWeight: 500 }}>
            How would you like to continue?
          </p>

          <div style={{ display: 'flex', gap: '14px' }}>
            <button
              id="btn-signin"
              className="mode-btn"
              onClick={() => { clearError(); useAuthStore.setState({ authStep: 'credentials', authMode: 'signin' }); }}
            >
              <div style={{
                width: 40, height: 40, borderRadius: 'var(--r-sm)',
                background: 'var(--accent-light)', display: 'flex', alignItems: 'center', justifyContent: 'center'
              }}>
                <Lock size={20} color="var(--accent)" />
              </div>
              <span style={{ fontSize: '15px', color: 'var(--text-primary)' }}>Sign In</span>
              <span style={{ fontSize: '12px', fontWeight: '400', color: 'var(--text-tertiary)' }}>Existing account</span>
            </button>
            <button
              id="btn-signup"
              className="mode-btn"
              onClick={() => { clearError(); useAuthStore.setState({ authStep: 'credentials', authMode: 'signup' }); }}
            >
              <div style={{
                width: 40, height: 40, borderRadius: 'var(--r-sm)',
                background: 'var(--purple-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center'
              }}>
                <Sparkles size={20} color="var(--purple)" />
              </div>
              <span style={{ fontSize: '15px', color: 'var(--text-primary)' }}>Sign Up</span>
              <span style={{ fontSize: '12px', fontWeight: '400', color: 'var(--text-tertiary)' }}>Create account</span>
            </button>
          </div>

          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            color: 'var(--text-tertiary)', fontSize: '12px', marginTop: '28px', textAlign: 'center'
          }}>
            <ShieldCheck size={14} color="var(--green)" />
            <span>Two-factor authentication verified via email</span>
          </div>
        </div>
      </div>
    );
  }

  // ── Render: CREDENTIALS ───────────────────────────────────────────────────
  if (authStep === 'credentials') {
    const isSignup = authMode === 'signup';
    return (
      <div style={pageStyle}>
        <style>{css}</style>

        <div style={cardStyle}>
          {/* Back */}
          <button
            onClick={resetAuthFlow}
            style={{
              background: 'none', border: 'none', color: 'var(--text-secondary)',
              cursor: 'pointer', fontSize: '13px', fontWeight: 600, padding: '0 0 20px',
              display: 'flex', alignItems: 'center', gap: '6px', fontFamily: 'inherit'
            }}
          >
            <ArrowLeft size={14} /> Back
          </button>

          <h2 style={{ margin: '0 0 6px', color: 'var(--text-primary)', fontSize: '22px', fontWeight: '800' }}>
            {isSignup ? 'Create your account' : 'Welcome back'}
          </h2>
          <p style={{ margin: '0 0 24px', color: 'var(--text-secondary)', fontSize: '13.5px', lineHeight: 1.5 }}>
            {isSignup
              ? "Fill in your details — we'll send a 6-digit code to verify your email."
              : 'Enter your credentials — an OTP verification code will be sent to your email.'}
          </p>

          {errorBox(formErr || error)}

          <form onSubmit={handleCredentials} noValidate>
            {isSignup && (
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '5px', fontWeight: '600' }}>
                  Full Name *
                </label>
                <input
                  id="signup-name"
                  className="auth-input"
                  type="text"
                  placeholder="e.g. Priya Sharma"
                  autoComplete="name"
                  required
                  {...field('name')}
                />
              </div>
            )}

            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '5px', fontWeight: '600' }}>
                Email Address *
              </label>
              <input
                id="auth-email"
                className="auth-input"
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                required
                {...field('email')}
              />
            </div>

            <div style={{ marginBottom: isSignup ? '14px' : '20px' }}>
              <label style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '5px', fontWeight: '600' }}>
                Password *
              </label>
              <div className="pass-wrap">
                <input
                  id="auth-password"
                  className="auth-input"
                  type={showPass ? 'text' : 'password'}
                  placeholder="Min 8 characters"
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  required
                  style={{ paddingRight: '40px' }}
                  {...field('password')}
                />
                <button type="button" className="pass-toggle" onClick={() => setShowPass(s => !s)} title={showPass ? 'Hide password' : 'Show password'}>
                  {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {isSignup && form.password && (
                <div style={{ marginTop: '8px' }}>
                  <div style={{ display: 'flex', gap: '4px', marginBottom: '4px' }}>
                    {[1, 2, 3, 4, 5].map(i => (
                      <div
                        key={i}
                        style={{
                          flex: 1, height: '4px', borderRadius: '4px',
                          background: i <= strength.score ? strength.color : 'var(--border)',
                          transition: 'background 0.3s'
                        }}
                      />
                    ))}
                  </div>
                  <span style={{ fontSize: '12px', color: strength.color, fontWeight: 600 }}>{strength.label}</span>
                </div>
              )}
            </div>

            {isSignup && (
              <>
                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '5px', fontWeight: '600' }}>
                    Confirm Password *
                  </label>
                  <div className="pass-wrap">
                    <input
                      id="signup-confirm-password"
                      className="auth-input"
                      type={showConfirm ? 'text' : 'password'}
                      placeholder="Re-enter password"
                      autoComplete="new-password"
                      required
                      style={{ paddingRight: '40px' }}
                      {...field('confirmPassword')}
                    />
                    <button type="button" className="pass-toggle" onClick={() => setShowConfirm(s => !s)} title={showConfirm ? 'Hide password' : 'Show password'}>
                      {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {form.confirmPassword && form.password !== form.confirmPassword && (
                    <p style={{ margin: '4px 0 0', color: 'var(--red)', fontSize: '12px', fontWeight: 500 }}>Passwords don't match</p>
                  )}
                </div>
                <div style={{ marginBottom: '20px' }}>
                  <label style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '5px', fontWeight: '600' }}>
                    Phone <span style={{ color: 'var(--text-tertiary)', fontWeight: 400 }}>(optional)</span>
                  </label>
                  <input
                    id="signup-phone"
                    className="auth-input"
                    type="tel"
                    placeholder="+91 9876543210"
                    autoComplete="tel"
                    {...field('phone')}
                  />
                </div>
              </>
            )}

            <button id="auth-submit-btn" type="submit" className="auth-btn" disabled={loading}>
              {loading ? (
                <span>Sending OTP…</span>
              ) : isSignup ? (
                <>Create Account & Send OTP <ArrowRight size={15} /></>
              ) : (
                <>Sign In & Send OTP <ArrowRight size={15} /></>
              )}
            </button>
          </form>

          <p style={{ textAlign: 'center', color: 'var(--text-secondary)', fontSize: '13px', marginTop: '20px' }}>
            {isSignup ? 'Already have an account? ' : "Don't have an account? "}
            <button
              className="auth-link"
              style={{ background: 'none', border: 'none', fontFamily: 'inherit', fontSize: '13px', padding: 0 }}
              onClick={() => {
                clearError();
                setFormErr('');
                setForm({ name: '', email: '', password: '', confirmPassword: '', phone: '' });
                useAuthStore.setState({ authStep: 'credentials', authMode: isSignup ? 'signin' : 'signup' });
              }}
            >
              {isSignup ? 'Sign In' : 'Sign Up'}
            </button>
          </p>
        </div>
      </div>
    );
  }

  // ── Render: OTP ───────────────────────────────────────────────────────────
  if (authStep === 'otp') {
    return (
      <div style={pageStyle}>
        <style>{css}</style>

        <div style={cardStyle}>
          {/* Back */}
          <button
            onClick={() => { setOtp(''); setOtpError(''); useAuthStore.setState({ authStep: 'credentials', pendingEmail: null }); }}
            style={{
              background: 'none', border: 'none', color: 'var(--text-secondary)',
              cursor: 'pointer', fontSize: '13px', fontWeight: 600, padding: '0 0 20px',
              display: 'flex', alignItems: 'center', gap: '6px', fontFamily: 'inherit'
            }}
          >
            <ArrowLeft size={14} /> Back
          </button>

          <div style={{ textAlign: 'center', marginBottom: '28px' }}>
            <div style={{
              width: '52px', height: '52px', borderRadius: '50%',
              background: 'var(--accent-light)', border: '1px solid var(--accent-mid)',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              marginBottom: '14px', color: 'var(--accent)'
            }}>
              <Mail size={24} />
            </div>
            <h2 style={{ margin: '0 0 6px', color: 'var(--text-primary)', fontSize: '22px', fontWeight: '800' }}>
              Verify your email
            </h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '13.5px', lineHeight: 1.6 }}>
              Enter the 6-digit verification code sent to<br />
              <strong style={{ color: 'var(--text-primary)' }}>{pendingEmail}</strong>
            </p>
          </div>

          {errorBox(otpError || error)}

          {otpExpired && (
            <div style={{
              background: 'var(--yellow-bg)', border: '1px solid var(--yellow-border)',
              borderRadius: 'var(--r-sm)', padding: '10px 14px', color: 'var(--yellow)',
              fontSize: '13px', marginBottom: '16px', textAlign: 'center',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6
            }}>
              <Clock size={14} />
              <span>Code expired. Click <strong>Resend OTP</strong> to get a new one.</span>
            </div>
          )}

          <OtpInput value={otp} onChange={handleOtpChange} disabled={verifying || loading} />

          {/* Timer */}
          {!otpExpired && (
            <p style={{ textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '13px', marginTop: '16px' }}>
              Code expires in <Countdown key={otpKey} seconds={600} onExpire={() => setOtpExpired(true)} />
            </p>
          )}

          <button
            id="otp-verify-btn"
            className="auth-btn"
            style={{ marginTop: '22px' }}
            disabled={otp.replace(/\D/g, '').length < 6 || verifying || loading || otpExpired}
            onClick={() => handleOtp(otp)}
          >
            {verifying || loading ? (
              <span>Verifying code…</span>
            ) : (
              <><Check size={16} /> Verify Code</>
            )}
          </button>

          {/* Resend section */}
          <div style={{ textAlign: 'center', marginTop: '18px' }}>
            {resendMsg && (
              <p style={{ color: 'var(--green)', fontSize: '13px', fontWeight: 600, marginBottom: '8px' }}>
                ✓ {resendMsg}
              </p>
            )}
            {resendCooldown > 0 ? (
              <p style={{ color: 'var(--text-tertiary)', fontSize: '13px' }}>
                Resend in <span style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{resendCooldown}s</span>
              </p>
            ) : (
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>
                Didn't receive it?{' '}
                <button
                  id="otp-resend-btn"
                  className="auth-link"
                  style={{ background: 'none', border: 'none', fontFamily: 'inherit', fontSize: '13px', padding: 0, cursor: 'pointer' }}
                  onClick={handleResend}
                  disabled={loading}
                >
                  Resend OTP
                </button>
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // authStep === 'done' — App.jsx handles redirect
  return null;
}
