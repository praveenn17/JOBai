import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import { Btn, Input, Alert } from '../components/UI';
import { Zap, ArrowRight } from 'lucide-react';

export default function Login() {
  const [form, setForm] = useState({ email: '', password: '' });
  const { login, loading, error, clearError } = useAuthStore();

  const handleSubmit = async (e) => {
    e.preventDefault();
    clearError();
    await login(form.email, form.password);
  };

  const S = {
    page: {
      minHeight: '100vh',
      background: 'radial-gradient(ellipse at 50% 0%, #e0e7ff 0%, var(--bg) 60%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24
    },
    box: {
      width: '100%',
      maxWidth: 420,
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderRadius: 'var(--r-xl)',
      padding: '40px 36px',
      boxShadow: 'var(--shadow-xl)'
    },
    logo: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 28, justifyContent: 'center' },
    logoIcon: {
      width: 40, height: 40, borderRadius: 'var(--r-sm)',
      background: 'linear-gradient(135deg, var(--accent) 0%, #7c3aed 100%)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      boxShadow: 'var(--shadow-accent)'
    },
    h1: { fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 22, color: 'var(--text-primary)', textAlign: 'center', marginBottom: 6 },
    sub: { color: 'var(--text-secondary)', fontSize: 13.5, textAlign: 'center', marginBottom: 28, lineHeight: 1.5 },
    form: { display: 'flex', flexDirection: 'column', gap: 16 },
    link: { color: 'var(--accent)', textDecoration: 'none', fontSize: 13, fontWeight: 600 }
  };

  return (
    <div style={S.page}>
      <div style={S.box}>
        <div style={S.logo}>
          <div style={S.logoIcon}><Zap size={20} color="#fff" fill="#fff" /></div>
          <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 20, color: 'var(--text-primary)' }}>JobAI</span>
        </div>
        <h1 style={S.h1}>Welcome back</h1>
        <p style={S.sub}>Sign in to your intelligent job platform</p>

        {error && <Alert type="error" onClose={clearError} style={{ marginBottom: 16 }}>{error}</Alert>}

        <form style={S.form} onSubmit={handleSubmit}>
          <Input label="Email" type="email" placeholder="you@example.com" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} required />
          <Input label="Password" type="password" placeholder="••••••••" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} required />
          <Btn type="submit" loading={loading} size="lg" style={{ marginTop: 4, width: '100%' }}>
            Sign In <ArrowRight size={15} />
          </Btn>
          <div style={{ textAlign: 'right' }}>
            <Link to="/forgot-password" style={{ color: 'var(--text-secondary)', textDecoration: 'none', fontSize: 12.5, fontWeight: 500 }}>
              Forgot password?
            </Link>
          </div>
        </form>

        <p style={{ textAlign: 'center', marginTop: 24, fontSize: 13, color: 'var(--text-secondary)' }}>
          Don't have an account? <Link to="/auth" style={S.link}>Create one free</Link>
        </p>
      </div>
    </div>
  );
}
