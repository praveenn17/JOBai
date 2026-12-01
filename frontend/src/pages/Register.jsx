import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import { Btn, Input, Alert } from '../components/UI';
import { Zap, ArrowRight } from 'lucide-react';

export default function Register() {
  const [form, setForm] = useState({ name: '', email: '', password: '', phone: '', location: '' });
  const { register, loading, error, clearError } = useAuthStore();

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    clearError();
    if (form.password.length < 8) return;
    await register(form);
  };

  const S = {
    page: {
      minHeight: '100vh',
      background: 'radial-gradient(ellipse at 50% 100%, rgba(255, 211, 179, 0.55) 0%, var(--cream) 65%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24
    },
    box: {
      width: '100%',
      maxWidth: 460,
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderRadius: 'var(--r-xl)',
      padding: '40px 36px',
      boxShadow: 'var(--shadow-xl)'
    },
    logo: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 28, justifyContent: 'center' },
    logoIcon: {
      width: 40, height: 40, borderRadius: 'var(--r-sm)',
      background: 'var(--grad-orange)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      boxShadow: 'var(--shadow-accent)'
    },
    h1: { fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 22, color: 'var(--text-primary)', textAlign: 'center', marginBottom: 6 },
    sub: { color: 'var(--text-secondary)', fontSize: 13.5, textAlign: 'center', marginBottom: 24, lineHeight: 1.5 },
    form: { display: 'flex', flexDirection: 'column', gap: 14 },
    row: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14 },
    link: { color: 'var(--accent)', textDecoration: 'none', fontSize: 13, fontWeight: 600 }
  };

  return (
    <div style={S.page}>
      <div style={S.box}>
        <div style={S.logo}>
          <div style={S.logoIcon}><Zap size={20} color="#fff" fill="#fff" /></div>
          <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 20, color: 'var(--text-primary)' }}>JobAI</span>
        </div>
        <h1 style={S.h1}>Create your account</h1>
        <p style={S.sub}>Start applying smarter with AI</p>

        {error && <Alert type="error" onClose={clearError} style={{ marginBottom: 16 }}>{error}</Alert>}

        <form style={S.form} onSubmit={handleSubmit}>
          <Input label="Full Name" placeholder="Priya Sharma" value={form.name} onChange={set('name')} required />
          <Input label="Email" type="email" placeholder="you@example.com" value={form.email} onChange={set('email')} required />
          <Input label="Password (min 8 chars)" type="password" placeholder="••••••••" value={form.password} onChange={set('password')} required />
          <div style={S.row}>
            <Input label="Phone (optional)" placeholder="+91 9876543210" value={form.phone} onChange={set('phone')} />
            <Input label="Location (optional)" placeholder="Bengaluru, Karnataka" value={form.location} onChange={set('location')} />
          </div>
          <Btn type="submit" loading={loading} size="lg" style={{ marginTop: 4, width: '100%' }}>
            Create Account <ArrowRight size={15} />
          </Btn>
        </form>

        <p style={{ textAlign: 'center', marginTop: 24, fontSize: 13, color: 'var(--text-secondary)' }}>
          Already have an account? <Link to="/auth" style={S.link}>Sign in</Link>
        </p>
      </div>
    </div>
  );
}
