'use client';
import { useState, useEffect, FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Mail, ShieldCheck, KeyRound, UserRound } from 'lucide-react';
import { PublicLayout } from '@/components/home/PublicLayout';
import { useLanguage } from '@/i18n';
import { createClient } from '@/lib/supabase/client';
import { authMessage, safeNext, validatePassword } from '@/lib/account';
import { GoogleButton } from './GoogleButton';
import base from '@/components/home/home.module.css';
import s from './auth.module.css';
type Mode = 'signup' | 'forgot' | 'resend' | 'reset';
export function PasswordFields({ en }: { en: boolean }) {
  return (
    <>
      <label className={s.field}>
        <span className={s.label}>
          {en ? 'New password · 12+ characters' : 'Mật khẩu mới · ít nhất 12 ký tự'}
        </span>
        <input
          type="password"
          autoComplete="new-password"
          name="password"
          required
          minLength={12}
          maxLength={128}
          className={s.input}
        />
      </label>
      <label className={s.field}>
        <span className={s.label}>{en ? 'Repeat password' : 'Nhập lại mật khẩu'}</span>
        <input
          type="password"
          autoComplete="new-password"
          name="confirm"
          required
          minLength={12}
          maxLength={128}
          className={s.input}
        />
      </label>
    </>
  );
}
export function AuthFlow({ mode }: { mode: Mode }) {
  const en = useLanguage().locale === 'en',
    t = (vi: string, eng: string) => (en ? eng : vi);
  const [next, setNext] = useState('/account'),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(''),
    [done, setDone] = useState(''),
    [allowed, setAllowed] = useState(mode !== 'reset');
  const signup = mode === 'signup',
    reset = mode === 'reset',
    forgot = mode === 'forgot';
  useEffect(() => {
    setNext(safeNext(new URLSearchParams(location.search).get('redirect')));
    if (reset)
      void createClient()
        .auth.getUser()
        .then(({ data }) => {
          if (data.user) setAllowed(true);
          else setErr(t('Liên kết không hợp lệ hoặc đã hết hạn.', 'Invalid or expired link.'));
        })
        .catch(() => setErr(t('Không thể kiểm tra phiên.', 'Could not verify your session.')));
  }, [reset, en]);
  const title = signup
    ? t('Tạo tài khoản VĐV', 'Athlete sign up')
    : reset
      ? t('Đặt mật khẩu mới', 'Set new password')
      : forgot
        ? t('Quên mật khẩu?', 'Forgot password?')
        : t('Gửi lại thư xác nhận', 'Resend confirmation');
  const intro = signup
    ? t(
        'Dùng một tài khoản để đăng ký và theo dõi các giải đấu.',
        'Register for competitions and track your entries.'
      )
    : reset
      ? t('Sau khi lưu, hãy đăng nhập bằng mật khẩu mới.', 'Sign in again after saving.')
      : t(
          'Nhập email đã đăng ký. Mở liên kết trong cùng trình duyệt để tiếp tục.',
          'Enter your account email. Open the link in this browser.'
        );
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (busy || !allowed) return;
    const data = new FormData(ev.currentTarget),
      read = (k: string) => String(data.get(k) || '');
    const email = read('email').trim().toLowerCase(),
      password = read('password');
    if (signup || reset) {
      const issue = validatePassword(password, read('confirm'), en);
      if (issue) {
        setErr(issue);
        return;
      }
    }
    setBusy(true);
    setErr('');
    try {
      const db = createClient(),
        emailRedirectTo = location.origin + '/auth/callback';
      if (signup) {
        const name = read('name').trim();
        if (!name) {
          setErr(t('Vui lòng nhập họ tên.', 'Please provide your name.'));
          return;
        }
        document.cookie =
          'vt-next=' +
          encodeURIComponent(next) +
          '; Path=/auth; SameSite=Lax; Max-Age=900' +
          (location.protocol === 'https:' ? '; Secure' : '');
        const res = await db.auth.signUp({
          email,
          password,
          options: { emailRedirectTo, data: { full_name: name } },
        });
        if (res.error && res.error.code !== 'user_already_exists') throw res.error;
        if (res.data.session) {
          location.assign(next);
          return;
        }
      } else if (reset) {
        const res = await db.auth.updateUser({ password });
        if (res.error) throw res.error;
        const out = await db.auth.signOut();
        if (out.error) throw out.error;
        setDone(
          t('Đã đặt mật khẩu mới. Bạn có thể đăng nhập lại.', 'Password updated. Sign in again.')
        );
        return;
      } else {
        const res = forgot
          ? await db.auth.resetPasswordForEmail(email, {
              redirectTo: location.origin + '/auth/recovery',
            })
          : await db.auth.resend({ type: 'signup', email, options: { emailRedirectTo } });
        if (
          res.error &&
          !['user_not_found', 'email_not_confirmed', 'user_already_exists'].includes(
            res.error.code || ''
          )
        )
          throw res.error;
      }
      setDone(
        t(
          'Nếu địa chỉ đủ điều kiện, hãy kiểm tra hộp thư và thư rác. Mở liên kết trên trình duyệt này. Nếu chưa nhận được thư, liên hệ admin@vtone.app.',
          'If eligible, check your inbox and spam folder. Open the link in this browser. Contact admin@vtone.app if it does not arrive.'
        )
      );
    } catch (e) {
      setErr(authMessage(e, en));
    } finally {
      setBusy(false);
    }
  }
  const Icon = signup ? UserRound : reset ? ShieldCheck : forgot ? KeyRound : Mail;
  return (
    <PublicLayout activeNav="none" onLive={() => location.assign('/scoreboard')}>
      <main className={s.canvas}>
        <div className={base.wrap}>
          <div className={s.guardWrap}>
            <section className={s.guardCard}>
              <Link href="/login" className={s.backLink}>
                <ArrowLeft />
                {t('Đăng nhập', 'Sign in')}
              </Link>
              <div className={s.guardHead}>
                <div className={s.guardIcon} style={{ background: '#dff7e8', color: '#00783f' }}>
                  <Icon />
                </div>
                <h1 style={{ fontSize: 24, fontWeight: 800 }}>{title}</h1>
              </div>
              {err && (
                <p role="alert" className={s.alertError}>
                  {err}
                </p>
              )}
              {done ? (
                <>
                  <p role="status" className={s.alertSuccess}>
                    {done}
                  </p>
                  <Link className={s.submitBtn} href="/login">
                    {t('Về trang đăng nhập', 'Back to sign in')}
                  </Link>
                </>
              ) : allowed ? (
                <>
                  <p className={s.guardBody}>{intro}</p>
                  <form onSubmit={submit} className={s.formStack}>
                    {signup && (
                      <>
                        <GoogleButton en={en} next={next} />
                        <label className={s.field}>
                          <span className={s.label}>{t('Họ và tên', 'Full name')}</span>
                          <input
                            name="name"
                            autoComplete="name"
                            maxLength={90}
                            className={s.input}
                            required
                          />
                        </label>
                      </>
                    )}
                    {!reset && (
                      <label className={s.field}>
                        <span className={s.label}>Email</span>
                        <input
                          type="email"
                          name="email"
                          autoComplete="email"
                          maxLength={254}
                          required
                          className={s.input}
                        />
                      </label>
                    )}
                    {(signup || reset) && <PasswordFields en={en} />}
                    <button className={s.submitBtn} disabled={busy}>
                      {busy
                        ? t('Đang xử lý…', 'Working…')
                        : signup
                          ? t('Đăng ký', 'Create account')
                          : reset
                            ? t('Lưu mật khẩu', 'Save password')
                            : forgot
                              ? t('Gửi liên kết đặt lại', 'Send reset link')
                              : title}
                    </button>
                  </form>
                </>
              ) : (
                !err && <p role="status">{t('Đang kiểm tra liên kết…', 'Checking link…')}</p>
              )}
              {reset && err && (
                <Link href="/forgot-password" className={s.switchLink}>
                  {t('Yêu cầu liên kết mới', 'Request another link')}
                </Link>
              )}
              {signup && (
                <Link href="/resend-confirmation" className={s.switchLink}>
                  {t('Gửi lại thư xác nhận', 'Resend confirmation')}
                </Link>
              )}
            </section>
          </div>
        </div>
      </main>
    </PublicLayout>
  );
}
