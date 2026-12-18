'use client';
import { useState, useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import { authSettings, safeNext, authMessage } from '@/lib/account';
import s from './auth.module.css';
export function GoogleButton({ en, next }: { en: boolean; next: string }) {
  const [enabled, setEnabled] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    authSettings()
      .then((x) => setEnabled(!!x?.google))
      .catch(() => setEnabled(false));
  }, []);
  if (!enabled) return null;
  async function start() {
    setBusy(true);
    try {
      document.cookie =
        'vt-next=' +
        encodeURIComponent(safeNext(next)) +
        '; Path=/auth; SameSite=Lax; Max-Age=600' +
        (location.protocol === 'https:' ? '; Secure' : '');
      const res = await createClient().auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: location.origin + '/auth/callback' },
      });
      if (res.error) throw res.error;
    } catch (e) {
      setError(authMessage(e, en));
      setBusy(false);
    }
  }
  return (
    <>
      <button className={s.outlineBtn} type="button" disabled={busy} onClick={start}>
        {en ? 'Continue with Google' : 'Tiếp tục với Google'}
      </button>
      {error && (
        <p role="alert" className={s.alertError}>
          {error}
        </p>
      )}
    </>
  );
}
