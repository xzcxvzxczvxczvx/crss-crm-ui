import { useState } from 'react';
import { useLogin, useNotify } from 'ra-core';
import { useNavigate } from 'react-router-dom';
import { IconLock } from '@tabler/icons-react';

export function Login() {
  const login = useLogin();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      await login({ username, password });
      navigate('/workspace');
    } catch (err) {
      setError(err?.message || 'Sign-in failed');
    } finally { setBusy(false); }
  };

  return (
    <div className="t-login">
      <form className="t-login-card" onSubmit={submit}>
        <div className="t-login-logo">C</div>
        <div className="t-login-title">Sign in to CRSS</div>
        <div className="t-login-sub">Workspace account</div>
        <label className="t-login-field">
          <span>Username</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" />
        </label>
        <label className="t-login-field">
          <span>Password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <div className="t-login-error">{error}</div>}
        <button className="t-btn solid t-login-btn" type="submit" disabled={busy}>
          <IconLock size={14} stroke={2.5} />{busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
