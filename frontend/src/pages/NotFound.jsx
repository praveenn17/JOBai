import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Btn } from '../components/UI';
import { Compass } from 'lucide-react';

export default function NotFound() {
  const navigate = useNavigate();
  return (
    <div style={{
      minHeight: '100vh',
      background: 'radial-gradient(ellipse at 50% 100%, rgba(255, 211, 179, 0.55) 0%, var(--cream) 65%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24
    }}>
      <div style={{
        textAlign: 'center',
        maxWidth: 420,
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--r-xl)',
        padding: '48px 36px',
        boxShadow: 'var(--shadow-xl)'
      }}>
        <div style={{
          fontFamily: 'var(--font-mono)',
          fontSize: 80,
          fontWeight: 800,
          color: 'var(--accent)',
          lineHeight: 1,
          marginBottom: 16,
          letterSpacing: '-0.04em'
        }}>
          404
        </div>
        <h1 style={{
          fontFamily: 'var(--font-heading)',
          fontWeight: 800,
          fontSize: 22,
          color: 'var(--text-primary)',
          marginBottom: 8
        }}>
          Page not found
        </h1>
        <p style={{
          color: 'var(--text-secondary)',
          fontSize: 14,
          marginBottom: 28,
          lineHeight: 1.6
        }}>
          The page you are looking for doesn't exist, was renamed, or is temporarily unavailable.
        </p>
        <Btn onClick={() => navigate('/')}>
          ← Back to Dashboard
        </Btn>
      </div>
    </div>
  );
}
