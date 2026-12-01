/**
 * Auth.jsx — Unified Sign In / Sign Up page with two-factor authentication
 * Split layout: dark espresso-brown + breathing orange hero panel on left, warm cream card on right.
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
    { label: 'Weak',        color: '#D9480F' },
    { label: 'Fair',        color: 'var(--yellow)' },
    { label: 'Good',        color: 'var(--orange-500)' },
    { label: 'Strong',      color: 'var(--green)' },
    { label: 'Very strong', color: '#14532D' },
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
    <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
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
            width: '46px', height: '56px',
            textAlign: 'center',
            fontSize: '22px', fontWeight: '700',
            fontFamily: 'var(--font-mono)',
            background: d ? 'var(--peach-100)' : 'var(--cream)',
            border: `2px solid ${d ? 'var(--orange-500)' : 'var(--border-strong)'}`,
            borderRadius: 'var(--r-sm)',
            color: 'var(--text-primary)',
            outline: 'none',
            transition: 'all var(--t-fast) var(--ease-out)',
            cursor: disabled ? 'not-allowed' : 'text',
            boxShadow: d ? '0 0 0 3px rgba(242,99,15,0.12)' : 'var(--shadow-xs)',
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
      fontWeight: 700
    }}>
      {m}:{s}
    </span>
  );
}

// ─── Dark Espresso + Breathing Orange Glow Hero Side ──────────────────────────

function AuthHero() {
  const words = ['Land', 'your', 'next', 'role', 'with', 'precision.'];
  return (
    <div
      className="warm-grid-dark auth-hero-panel"
      style={{
        position: 'relative',
        overflow: 'hidden',
        background: 'linear-gradient(180deg, #1C0C05 0%, #2D1307 58%, #3A1A0A 100%)',
        padding: '48px 44px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        minHeight: '340px',
        color: '#FAF6F1',
      }}
    >
      {/* Breathing orange glow rising from bottom edge */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: '50%',
          bottom: '-140px',
          width: '130%',
          height: '420px',
          background: 'radial-gradient(ellipse at 50% 65%, rgba(255, 122, 31, 0.85) 0%, rgba(242, 99, 15, 0.45) 36%, rgba(58, 26, 10, 0) 72%)',
          filter: 'blur(36px)',
          pointerEvents: 'none',
          animation: 'warmBreathe 7s ease-in-out infinite',
        }}
      />

      {/* Corner "+" hairline marks */}
      <span aria-hidden="true" style={{ position: 'absolute', top: 18, left: 20, color: 'rgba(255,233,216,0.35)', fontFamily: 'var(--font-mono)', fontSize: 13 }}>+</span>
      <span aria-hidden="true" style={{ position: 'absolute', top: 18, right: 20, color: 'rgba(255,233,216,0.35)', fontFamily: 'var(--font-mono)', fontSize: 13 }}>+</span>
      <span aria-hidden="true" style={{ position: 'absolute', bottom: 18, left: 20, color: 'rgba(255,233,216,0.45)', fontFamily: 'var(--font-mono)', fontSize: 13 }}>+</span>
      <span aria-hidden="true" style={{ position: 'absolute', bottom: 18, right: 20, color: 'rgba(255,233,216,0.45)', fontFamily: 'var(--font-mono)', fontSize: 13 }}>+</span>

      {/* Top brand pill */}
      <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{
          width: 40, height: 40, borderRadius: 'var(--r-sm)',
          background: 'var(--grad-orange)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 8px 24px rgba(242,99,15,0.45)',
        }}>
          <Zap size={19} color="#fff" fill="#fff" />
        </div>
        <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 20, color: '#FAF6F1', letterSpacing: '-0.03em' }}>
          JobAI
        </span>
      </div>

      {/* Main animated headline */}
      <div style={{ position: 'relative', zIndex: 2, margin: '40px 0' }}>
        <div style={{
          display: 'inline-flex', alignItems: 'center', gap: 8,
          background: 'rgba(255, 233, 216, 0.12)',
          border: '1px solid rgba(255, 211, 179, 0.28)',
          borderRadius: 'var(--r-pill)',
          padding: '5px 14px',
          fontSize: 12,
          fontWeight: 600,
          color: '#FFD3B3',
          marginBottom: 22,
        }}>
          <Sparkles size={13} color="#FF7A1F" /> AI Career Copilot
        </div>

        <h1 style={{
          fontFamily: 'var(--font-heading)',
          fontWeight: 800,
          fontSize: 'clamp(2rem, 3.8vw, 3.2rem)',
          lineHeight: 1.06,
          letterSpacing: '-0.035em',
          color: '#FAF6F1',
          margin: '0 0 18px',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.28em',
        }}>
          {words.map((word, idx) => (
            <span
              key={idx}
              style={{
                display: 'inline-block',
                color: word === 'precision.' ? '#FFD3B3' : '#FAF6F1',
                animation: `wordReveal 0.55s var(--ease-out) ${idx * 70}ms both`,
              }}
            >
              {word}
            </span>
          ))}
        </h1>

        <p style={{
          color: 'rgba(255, 233, 216, 0.86)',
          fontSize: 15.5,
          lineHeight: 1.6,
          maxWidth: 440,
          margin: 0,
        }}>
          Match your resume against live Remotive &amp; Adzuna listings, tailor bullet points in seconds, and track every application in one warm workspace.
        </p>
      </div>

      {/* Bottom feature strip */}
      <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {[
          'ATS Resume Diagnostics',
          'Live Remotive & Adzuna Feed',
          'Email Outreach & Learning',
        ].map(tag => (
          <span key={tag} style={{
            padding: '7px 14px',
            borderRadius: 'var(--r-pill)',
            background: 'rgba(28, 12, 5, 0.52)',
            border: '1px solid rgba(255, 211, 179, 0.26)',
            color: '#FFE9D8',
            fontSize: 12.5,
            fontWeight: 600,
            backdropFilter: 'blur(8px)',
          }}>
            {tag}
          </span>
        ))}
      </div>
    </div>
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

  // ── Shared inline CSS ─────────────────────────────────────────────────────

  const css = `
    .auth-input {
      width: 100%; padding: 12px 14px; border-radius: var(--r-sm);
      background: var(--cream); border: 1px solid var(--border-strong);
      color: var(--text-primary); font-size: 14px; outline: none; transition: all var(--t-fast);
      font-family: var(--font-body); box-shadow: var(--shadow-xs);
    }
    .auth-input:focus { background: #FFFDF9; border-color: var(--orange-500); box-shadow: 0 0 0 3px rgba(242,99,15,0.16); }
    .auth-input::placeholder { color: var(--text-tertiary); }
    .auth-btn {
      width: 100%; padding: 13px 22px; border-radius: var(--r-pill); border: 1px solid rgba(212,79,5,0.4); cursor: pointer;
      font-size: 15px; font-weight: 700; font-family: var(--font-body);
      background: var(--grad-orange); color: #FFFFFF;
      transition: all var(--t-fast) var(--ease-out); box-shadow: var(--shadow-accent);
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    }
    .auth-btn:hover:not(:disabled) { transform: translateY(-1.5px); box-shadow: var(--shadow-accent-lg); filter: brightness(1.04); }
    .auth-btn:active:not(:disabled) { transform: scale(0.97); }
    .auth-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .mode-btn {
      flex: 1; min-width: 150px; padding: 24px 18px; border-radius: var(--r-lg); border: 1.5px solid var(--border);
      background: var(--grad-warm-surface); color: var(--text-secondary); cursor: pointer;
      font-size: 15px; font-weight: 700; font-family: var(--font-body); transition: all var(--t-base) var(--ease-out);
      display: flex; flex-direction: column; align-items: center; gap: 10px; box-shadow: var(--shadow-sm);
    }
    .mode-btn:hover { border-color: var(--orange-500); color: var(--orange-500); transform: translateY(-3px); box-shadow: var(--shadow-md), 0 8px 24px rgba(242,99,15,0.14); }
    .auth-link { color: var(--orange-500); cursor: pointer; text-decoration: none; font-weight: 700; }
    .auth-link:hover { text-decoration: underline; }
    .pass-wrap { position: relative; }
    .pass-toggle { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); background: none; border: none; cursor: pointer; color: var(--text-tertiary); font-size: 16px; padding: 4px; display: flex; }
    .pass-toggle:hover { color: var(--text-primary); }
    @media (max-width: 1023px) {
      .auth-hero-panel { min-height: auto !important; padding: 32px 24px !important; }
      .auth-form-panel { padding: 28px 18px 40px !important; }
      .auth-form-card { padding: 28px 22px !important; }
    }
  `;

  const rightPaneStyle = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '36px 28px',
    background: 'radial-gradient(ellipse at 50% 100%, rgba(255, 211, 179, 0.45) 0%, var(--cream) 65%)',
    position: 'relative',
  };

  const cardStyle = {
    width: '100%',
    maxWidth: '450px',
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--r-xl)',
    padding: '38px 34px',
    boxShadow: 'var(--shadow-xl)',
    position: 'relative',
    zIndex: 1,
    animation: 'fadeIn var(--t-base) var(--ease-out)',
  };

  const errorBox = (msg) => msg ? (
    <div style={{
      background: 'var(--red-bg)', border: '1px solid var(--red-border)', borderLeft: '4px solid var(--red)',
      borderRadius: 'var(--r-sm)', padding: '11px 14px', color: 'var(--red)', fontSize: '13px',
      marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 500,
    }}>
      <AlertCircle size={15} style={{ flexShrink: 0 }} />
      <span>{msg}</span>
    </div>
  ) : null;

  // ── Render: MODE ──────────────────────────────────────────────────────────
  if (authStep === 'mode') {
    return (
      <div className="warm-split-auth">
        <style>{css}</style>
        <AuthHero />
        <div className="auth-form-panel" style={rightPaneStyle}>
          <div className="auth-form-card" style={cardStyle}>
            <div style={{ textAlign: 'center', marginBottom: '28px' }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '4px 12px', borderRadius: 'var(--r-pill)',
                background: 'var(--peach-100)', color: 'var(--info)',
                fontSize: 12, fontWeight: 700, marginBottom: 12,
              }}>
                Welcome to JobAI
              </span>
              <h2 style={{ margin: '0 0 8px', color: 'var(--text-primary)', fontSize: '26px', fontWeight: '800', letterSpacing: '-0.03em' }}>
                Get started
              </h2>
              <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '14px' }}>
                Choose how you would like to continue
              </p>
            </div>

            <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
              <button
                id="btn-signin"
                className="mode-btn"
                onClick={() => { clearError(); useAuthStore.setState({ authStep: 'credentials', authMode: 'signin' }); }}
              >
                <div style={{
                  width: 44, height: 44, borderRadius: 'var(--r-sm)',
                  background: 'var(--peach-100)', border: '1px solid var(--peach-200)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  <Lock size={20} color="var(--orange-500)" />
                </div>
                <span style={{ fontSize: '15px', color: 'var(--text-primary)' }}>Sign In</span>
                <span style={{ fontSize: '12px', fontWeight: '500', color: 'var(--text-secondary)' }}>Existing account</span>
              </button>
              <button
                id="btn-signup"
                className="mode-btn"
                onClick={() => { clearError(); useAuthStore.setState({ authStep: 'credentials', authMode: 'signup' }); }}
              >
                <div style={{
                  width: 44, height: 44, borderRadius: 'var(--r-sm)',
                  background: 'var(--grad-orange)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  boxShadow: '0 4px 12px rgba(242,99,15,0.28)',
                }}>
                  <Sparkles size={20} color="#fff" />
                </div>
                <span style={{ fontSize: '15px', color: 'var(--text-primary)' }}>Sign Up</span>
                <span style={{ fontSize: '12px', fontWeight: '500', color: 'var(--text-secondary)' }}>Create account</span>
              </button>
            </div>

            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              color: 'var(--text-secondary)', fontSize: '12.5px', marginTop: '28px', textAlign: 'center'
            }}>
              <ShieldCheck size={15} color="var(--green)" />
              <span>Protected with email 2FA verification</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Render: CREDENTIALS ───────────────────────────────────────────────────
  if (authStep === 'credentials') {
    const isSignup = authMode === 'signup';
    return (
      <div className="warm-split-auth">
        <style>{css}</style>
        <AuthHero />
        <div className="auth-form-panel" style={rightPaneStyle}>
          <div className="auth-form-card" style={cardStyle}>
            <button
              onClick={resetAuthFlow}
              style={{
                background: 'none', border: 'none', color: 'var(--text-secondary)',
                cursor: 'pointer', fontSize: '13px', fontWeight: 700, padding: '0 0 18px',
                display: 'flex', alignItems: 'center', gap: '6px', fontFamily: 'inherit'
              }}
            >
              <ArrowLeft size={14} /> Back
            </button>

            <h2 style={{ margin: '0 0 6px', color: 'var(--text-primary)', fontSize: '24px', fontWeight: '800', letterSpacing: '-0.03em' }}>
              {isSignup ? 'Create your account' : 'Welcome back'}
            </h2>
            <p style={{ margin: '0 0 22px', color: 'var(--text-secondary)', fontSize: '13.5px', lineHeight: 1.5 }}>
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
      </div>
    );
  }

  // ── Render: OTP ───────────────────────────────────────────────────────────
  if (authStep === 'otp') {
    return (
      <div className="warm-split-auth">
        <style>{css}</style>
        <AuthHero />
        <div className="auth-form-panel" style={rightPaneStyle}>
          <div className="auth-form-card" style={cardStyle}>
            <button
              onClick={() => { setOtp(''); setOtpError(''); useAuthStore.setState({ authStep: 'credentials', pendingEmail: null }); }}
              style={{
                background: 'none', border: 'none', color: 'var(--text-secondary)',
                cursor: 'pointer', fontSize: '13px', fontWeight: 700, padding: '0 0 18px',
                display: 'flex', alignItems: 'center', gap: '6px', fontFamily: 'inherit'
              }}
            >
              <ArrowLeft size={14} /> Back
            </button>

            <div style={{ textAlign: 'center', marginBottom: '26px' }}>
              <div style={{
                width: '54px', height: '54px', borderRadius: '50%',
                background: 'var(--peach-100)', border: '1px solid var(--peach-200)',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                marginBottom: '14px', color: 'var(--orange-500)'
              }}>
                <Mail size={24} />
              </div>
              <h2 style={{ margin: '0 0 6px', color: 'var(--text-primary)', fontSize: '23px', fontWeight: '800', letterSpacing: '-0.03em' }}>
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
      </div>
    );
  }

  return null;
}
