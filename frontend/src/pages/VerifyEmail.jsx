import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import { ENDPOINTS } from '../services/endpoints';
import { Alert, Btn } from '../components/UI';
import { Zap, CheckCircle, XCircle, ArrowLeft } from 'lucide-react';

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
    textAlign: 'center',
    boxShadow: 'var(--shadow-xl)',
  },
  logo: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    marginBottom: 28,
    justifyContent: 'center',
  },
};

export default function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const [status, setStatus] = useState('loading'); // loading | success | error
  const [message, setMessage] = useState('');
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (!token) { setStatus('error'); setMessage('No verification token found in URL.'); return; }
    api.get(ENDPOINTS.auth.verifyEmail, { params: { token } })
      .then(r => { setStatus('success'); setMessage(r.data.message); })
      .catch(err => { setStatus('error'); setMessage(err.message || 'Verification failed.'); });
  }, [token]);

  const resend = async () => {
    setResending(true);
    try {
      await api.post(ENDPOINTS.auth.resendVerification);
      setResent(true);
    } catch (err) {
      setMessage(err.message || 'Failed to resend.');
    } finally { setResending(false); }
  };

  return (
    <div style={S.page}>
      <div style={S.box}>
        <div style={S.logo}>
          <div style={{
            width: 40, height: 40, borderRadius: 'var(--r-sm)',
            background: 'linear-gradient(135deg, var(--accent) 0%, #7c3aed 100%)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: 'var(--shadow-accent)'
          }}>
            <Zap size={20} color="#fff" fill="#fff" />
          </div>
          <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 20, color: 'var(--text-primary)' }}>JobAI</span>
        </div>

        {status === 'loading' && (
          <p style={{ color: 'var(--text-secondary)', fontSize: 14 }}>Verifying your email…</p>
        )}

        {status === 'success' && (
          <>
            <div style={{ display: 'inline-flex', marginBottom: 16 }}>
              <CheckCircle size={48} color="var(--green)" />
            </div>
            <h1 style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 22, color: 'var(--text-primary)', marginBottom: 10 }}>
              Email Verified!
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: 14, marginBottom: 24, lineHeight: 1.5 }}>{message}</p>
            <Link to="/auth"><Btn style={{ width: '100%' }}>Continue to Sign In</Btn></Link>
          </>
        )}

        {status === 'error' && (
          <>
            <div style={{ display: 'inline-flex', marginBottom: 16 }}>
              <XCircle size={48} color="var(--red)" />
            </div>
            <h1 style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 22, color: 'var(--text-primary)', marginBottom: 10 }}>
              Verification Failed
            </h1>
            <Alert type="error" style={{ marginBottom: 20, textAlign: 'left' }}>{message}</Alert>
            {!resent ? (
              <Btn variant="ghost" loading={resending} onClick={resend} style={{ width: '100%', marginBottom: 14 }}>
                Resend Verification Email
              </Btn>
            ) : (
              <Alert type="success" style={{ marginBottom: 14 }}>Verification email sent! Check your inbox.</Alert>
            )}
            <Link to="/auth" style={{ color: 'var(--accent)', fontSize: 13, textDecoration: 'none', fontWeight: 600 }}>
              ← Back to Sign In
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
