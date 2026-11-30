import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import { ENDPOINTS } from '../services/endpoints';
import { Btn, Input, Alert } from '../components/UI';
import { Zap, ArrowLeft, KeyRound, CheckCircle2 } from 'lucide-react';

const S = {
  page: {
    minHeight: '100vh',
    background: 'radial-gradient(ellipse at 50% 0%, #e0e7ff 0%, var(--bg) 60%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  box: {
    width: '100%',
    maxWidth: 420,
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--r-xl)',
    padding: '40px 36px',
    boxShadow: 'var(--shadow-xl)',
  },
  logo: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    marginBottom: 24,
    justifyContent: 'center',
  },
  logoIcon: {
    width: 40,
    height: 40,
    borderRadius: 'var(--r-sm)',
    background: 'linear-gradient(135deg, var(--accent) 0%, #7c3aed 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: 'var(--shadow-accent)',
  },
  h1: {
    fontFamily: 'var(--font-heading)',
    fontWeight: 800,
    fontSize: 22,
    color: 'var(--text-primary)',
    textAlign: 'center',
    marginBottom: 6,
  },
  sub: {
    color: 'var(--text-secondary)',
    fontSize: 13.5,
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 1.5,
  },
  link: {
    color: 'var(--accent)',
    textDecoration: 'none',
    fontSize: 13,
    fontWeight: 600,
  },
};

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      await api.post(ENDPOINTS.auth.forgotPassword, { email });
      setSuccess(true);
    } catch (err) {
      setError(err.message || 'Request failed.');
    } finally { setLoading(false); }
  };

  return (
    <div style={S.page}>
      <div style={S.box}>
        <div style={S.logo}>
          <div style={S.logoIcon}><Zap size={20} color="#fff" fill="#fff" /></div>
          <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 20, color: 'var(--text-primary)' }}>JobAI</span>
        </div>
        <h1 style={S.h1}>Forgot Password</h1>
        <p style={S.sub}>Enter your registered email and we'll send you a password reset link.</p>

        {error && <Alert type="error" style={{ marginBottom: 16 }}>{error}</Alert>}
        {success ? (
          <div style={{ textAlign: 'center' }}>
            <Alert type="success" style={{ marginBottom: 20, textAlign: 'left' }}>
              Reset link sent! Please check your email inbox.
            </Alert>
            <Link to="/auth" style={S.link}>
              <Btn variant="secondary" style={{ width: '100%' }}>Back to Sign In</Btn>
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Input
              label="Email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
            />
            <Btn type="submit" loading={loading} size="lg" style={{ width: '100%' }}>
              Send Reset Link
            </Btn>
          </form>
        )}
        <p style={{ textAlign: 'center', marginTop: 24, fontSize: 13, color: 'var(--text-secondary)' }}>
          <Link to="/auth" style={S.link}>← Back to Sign In</Link>
        </p>
      </div>
    </div>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setLoading(true); setError('');
    try {
      await api.post(ENDPOINTS.auth.resetPassword, { token, new_password: password });
      setSuccess(true);
    } catch (err) {
      setError(err.message || 'Reset failed. Token may be expired.');
    } finally { setLoading(false); }
  };

  return (
    <div style={S.page}>
      <div style={S.box}>
        <div style={S.logo}>
          <div style={S.logoIcon}><Zap size={20} color="#fff" fill="#fff" /></div>
          <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 20, color: 'var(--text-primary)' }}>JobAI</span>
        </div>
        <h1 style={S.h1}>Reset Password</h1>
        <p style={S.sub}>Enter your new password below (min 8 characters).</p>

        {error && <Alert type="error" style={{ marginBottom: 16 }}>{error}</Alert>}
        {success ? (
          <div>
            <Alert type="success" style={{ marginBottom: 20 }}>
              Password reset successfully! You can now sign in with your new credentials.
            </Alert>
            <Link to="/auth"><Btn style={{ width: '100%' }}>Go to Sign In</Btn></Link>
          </div>
        ) : (
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Input
              label="New Password"
              type="password"
              placeholder="Min 8 characters"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />
            <Input
              label="Confirm Password"
              type="password"
              placeholder="Re-enter new password"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              required
            />
            <Btn type="submit" loading={loading} size="lg" style={{ width: '100%' }}>
              Reset Password
            </Btn>
          </form>
        )}
      </div>
    </div>
  );
}
