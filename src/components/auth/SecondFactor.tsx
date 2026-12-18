'use client';
import { FormEvent, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ShieldCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { authMessage, safeNext } from '@/lib/account';
import s from './auth.module.css';
import c from './account.module.css';

export function SecondFactor({ en, email, setup }: { en: boolean; email: string; setup: boolean }) {
  const t = (vi: string, eng: string) => (en ? eng : vi);
  const [stage, setStage] = useState<'send' | 'otp' | 'totp'>(setup ? 'send' : 'totp');
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState(''),
    [uri, setUri] = useState(''),
    [id, setId] = useState('');
  async function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      code = String(new FormData(form).get('code') || '').trim();
    setBusy(true);
    setErr('');
    const db = createClient();
    try {
      if (stage === 'send') {
        const { error } = await db.auth.signInWithOtp({
          email,
          options: { shouldCreateUser: false, emailRedirectTo: location.origin + '/auth/callback' },
        });
        if (error) throw error;
        setStage('otp');
        return;
      }
      if (stage === 'otp') {
        const verified = await db.auth.verifyOtp({ email, token: code, type: 'email' });
        if (verified.error) throw verified.error;
        if (verified.data.user?.email?.toLowerCase() !== email.toLowerCase()) throw Error();
        const factors = await db.auth.mfa.listFactors();
        if (factors.error) throw factors.error;
        const previous = factors.data.totp[0];
        if (previous) setId(previous.id);
        else {
          for (const f of factors.data.all.filter(
            (f) =>
              f.status === 'unverified' &&
              f.factor_type === 'totp' &&
              f.friendly_name === 'VT Badminton'
          )) {
            const res = await db.auth.mfa.unenroll({ factorId: f.id });
            if (res.error) throw res.error;
          }
          const fresh = await db.auth.mfa.enroll({
            factorType: 'totp',
            issuer: 'VT Badminton',
            friendlyName: 'VT Badminton',
          });
          if (fresh.error) throw fresh.error;
          setId(fresh.data.id);
          setUri(fresh.data.totp.uri);
        }
        form.reset();
        setStage('totp');
        return;
      }
      const factorId = id || (await db.auth.mfa.listFactors()).data?.totp[0]?.id;
      if (!factorId) {
        setErr(
          t(
            'Không tìm thấy thiết bị. Liên hệ chủ dự án Supabase.',
            'No device available. Contact the project owner.'
          )
        );
        return;
      }
      const result = await db.auth.mfa.challengeAndVerify({ factorId, code });
      if (result.error) throw result.error;
      setUri('');
      if (setup) {
        const activated = await db.rpc('vt_activate_admin', {});
        if (activated.error) {
          setStage('send');
          setErr(
            t(
              'Chưa thể cấp quyền. Hãy xác minh lại từ email trong vòng 10 phút.',
              'Verify your email again within ten minutes.'
            )
          );
          return;
        }
        const refreshed = await db.auth.refreshSession();
        if (refreshed.error) throw refreshed.error;
      }
      const next = new URLSearchParams(location.search).get('next');
      const dest = next === '/reset-password' ? next : safeNext(next);
      if (dest.startsWith('/admin') && !(await db.rpc('is_platform_admin', {})).data) {
        setErr(
          t(
            'Phiên quản trị chưa hợp lệ. Vui lòng đăng nhập lại.',
            'Sign in again to verify this session.'
          )
        );
        return;
      }
      location.replace(dest);
    } catch (ex) {
      setErr(authMessage(ex, en));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={s.formPanel}>
      <h2 className={c.title}>
        <ShieldCheck />
        {setup
          ? t('Kích hoạt quản trị viên', 'Activate administrator')
          : t('Xác thực hai lớp', 'Two-factor authentication')}
      </h2>
      <form className={s.formStack} onSubmit={confirm}>
        {stage === 'send' ? (
          <p>
            {t(
              'Bước 1 · Nhận mã qua email, sau đó liên kết ứng dụng xác thực.',
              'Step 1 · Verify your inbox, then connect your authenticator.'
            )}{' '}
            <strong>{email}</strong>
          </p>
        ) : (
          <>
            {stage === 'otp' ? (
              <p>
                {t(
                  'Nhập mã trong thư VT Badminton, không chia sẻ mã này.',
                  'Enter the verification code from VT Badminton.'
                )}
              </p>
            ) : (
              <>
                {uri && (
                  <div className={c.qr}>
                    <p>
                      {t(
                        'Bước 2 · Dùng Google Authenticator hoặc ứng dụng tương đương quét mã QR. Không chia sẻ mã QR.',
                        'Step 2 · Scan privately in an authenticator app.'
                      )}
                    </p>
                    <QRCodeSVG size={180} value={uri} marginSize={2} />
                  </div>
                )}
              </>
            )}
            <label className={s.field} key={stage}>
              <span className={s.label}>
                {stage === 'otp'
                  ? t('Mã gửi qua email', 'Email code')
                  : t('Mã 6 số trong ứng dụng xác thực', '6-digit authenticator code')}
              </span>
              <input
                required
                name="code"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern={stage === 'otp' ? '[0-9]{6,10}' : '[0-9]{6}'}
                maxLength={stage === 'otp' ? 10 : 6}
                className={s.input}
              />
            </label>
          </>
        )}
        {err && (
          <p role="alert" className={s.alertError}>
            {err}
          </p>
        )}
        <button disabled={busy} className={s.submitBtn}>
          {busy
            ? '…'
            : stage === 'send'
              ? t('Gửi mã xác minh', 'Send code')
              : t('Xác minh', 'Verify')}
        </button>
        {setup && stage !== 'send' && (
          <button
            type="button"
            disabled={busy}
            className={s.switchLink}
            onClick={() => {
              setUri('');
              setStage('send');
              setErr('');
            }}
          >
            {t('Gửi lại mã email', 'Restart email verification')}
          </button>
        )}
      </form>
    </section>
  );
}
