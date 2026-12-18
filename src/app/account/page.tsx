'use client';
import { useState, useEffect, useCallback, FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Building2, KeyRound, UserRound, CalendarDays, ShieldCheck } from 'lucide-react';
import { createClient as temporaryClient, type User } from '@supabase/supabase-js';
import { useLanguage } from '@/i18n';
import { useAuth } from '@/lib/context/AuthContext';
import { createClient } from '@/lib/supabase/client';
import {
  profileFields,
  authMessage,
  safeNext,
  validatePassword,
  type AccountData,
} from '@/lib/account';
import { PasswordFields } from '@/components/auth/AuthFlow';
import { SecondFactor } from '@/components/auth/SecondFactor';
import { PublicLayout } from '@/components/home/PublicLayout';
import s from '@/components/auth/auth.module.css';
import c from '@/components/auth/account.module.css';

export default function AccountPage() {
  const en = useLanguage().locale === 'en';
  const t = (vi: string, eng: string) => (en ? eng : vi);
  const { user, isLoading } = useAuth();
  const [profile, setProfile] = useState<User>(),
    [data, setData] = useState<AccountData>(),
    [verify, setVerify] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    const db = createClient();
    const current = await db.auth.getUser();
    if (!current.data.user) {
      location.replace('/login?redirect=/account');
      return;
    }
    const u = current.data.user;
    const [result, factors] = await Promise.all([
      db.rpc('vt_account', {}),
      db.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);
    if (result.error || !result.data || factors.error) {
      setError(
        en
          ? 'Cannot load your account. Refresh to retry.'
          : 'Chưa tải được tài khoản. Hãy làm mới để thử lại.'
      );
      return;
    }
    const q = new URLSearchParams(location.search);
    const pending =
      (u.app_metadata?.role === 'admin' && !result.data.admin) ||
      (factors.data.nextLevel === 'aal2' &&
        factors.data.currentLevel !== 'aal2' &&
        (!result.data.eligible || q.get('next') === '/reset-password'));
    if (
      q.has('verify') &&
      !pending &&
      (result.data.admin || factors.data.currentLevel === 'aal2') &&
      q.get('next') &&
      q.get('next') !== '/account'
    ) {
      const next = q.get('next');
      location.replace(next === '/reset-password' ? next : safeNext(next));
      return;
    }
    setVerify(pending);
    setProfile(u);
    setData(result.data);
  }, [en]);
  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      location.replace('/login?redirect=/account');
      return;
    }
    setError('');
    void load().catch(() => setError(en ? 'Connection error.' : 'Mất kết nối. Vui lòng tải lại.'));
  }, [load, user?.id, isLoading, en]);
  const meta = profileFields(profile?.user_metadata);
  const role = profile?.app_metadata?.role || 'athlete';
  const label: Record<string, string> = {
    pending: t('Chờ duyệt', 'Pending'),
    approved: t('Đã duyệt', 'Approved'),
    paid: t('Đã thanh toán', 'Paid'),
    unpaid: t('Chưa xác nhận phí', 'Fee pending'),
    waived: t('Miễn phí', 'Waived'),
    rejected: t('Từ chối', 'Rejected'),
    waitlisted: t('Danh sách chờ', 'Waitlisted'),
    withdrawn: t('Đã rút', 'Withdrawn'),
    refunded: t('Hoàn phí', 'Refunded'),
  };
  function submit(action: string, id?: string) {
    return async (ev: FormEvent<HTMLFormElement>) => {
      ev.preventDefault();
      if (busy || !profile) return;
      const form = ev.currentTarget,
        fields = new FormData(form),
        read = (k: string) => String(fields.get(k) || '');
      setError('');
      setNotice('');
      setBusy(true);
      try {
        const db = createClient();
        if (action === 'profile') {
          const name = read('name').trim(),
            phone = read('phone').replace(/[ .()-]/g, '');
          if (!name || (phone && !/^(0|[+]84)\d{9}$/.test(phone))) {
            setError(t('Kiểm tra họ tên và số điện thoại.', 'Check your name and phone number.'));
            return;
          }
          const r = await db.auth.updateUser({
            data: { full_name: name, phone, club_name: read('club').trim() },
          });
          if (r.error) throw r.error;
        } else if (action === 'password') {
          const issue = validatePassword(read('password'), read('confirm'), en);
          if (issue) {
            setError(issue);
            return;
          }
          if (profile.app_metadata?.providers?.includes('email')) {
            // Isolate the password check so the current MFA session is not replaced.
            const temp = temporaryClient(
              process.env.NEXT_PUBLIC_SUPABASE_URL!,
              process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
              {
                auth: {
                  persistSession: false,
                  autoRefreshToken: false,
                  detectSessionInUrl: false,
                  storageKey: 'vt-password-check',
                },
              }
            );
            const check = await temp.auth.signInWithPassword({
              email: profile.email!,
              password: read('old'),
            });
            if (check.error)
              throw check.error.code === 'invalid_credentials'
                ? { code: 'invalid_current_password' }
                : check.error;
            const signout = await temp.auth.signOut({ scope: 'local' });
            if (signout.error || check.data.user?.id !== profile.id) throw Error();
          }
          const r = await db.auth.updateUser({
            password: read('password'),
            current_password: read('old') || undefined,
          });
          if (r.error) throw r.error;
          form.reset();
        } else if (action === 'request') {
          const r = await db.rpc('vt_request_organizer', { p_club: read('club').trim() });
          if (r.error) throw r.error;
        } else if (id) {
          const approve =
            (ev.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'approve';
          const reason = read('reason').trim();
          if (!approve && !reason) {
            setError(t('Hãy nhập lý do từ chối.', 'Provide a reason to decline.'));
            return;
          }
          if (
            !window.confirm(
              (approve
                ? t('Cấp quyền BTC cho ', 'Approve organizer ')
                : t('Từ chối đề nghị của ', 'Decline request from ')) +
                data?.queue.find((row) => row.id === id)?.email +
                '?'
            )
          )
            return;
          const r = await db.rpc('vt_review_organizer', {
            p_request: id,
            p_approve: approve,
            p_reason: reason,
          });
          if (r.error) throw r.error;
        }
        setNotice(
          action === 'password'
            ? t('Đã đổi mật khẩu.', 'Password changed.')
            : t('Đã lưu thay đổi.', 'Changes saved.')
        );
        await load();
      } catch (e) {
        setError(authMessage(e, en));
      } finally {
        setBusy(false);
        document.getElementById('feedback')?.scrollIntoView({ block: 'nearest' });
      }
    };
  }
  const avatar =
    typeof meta.avatar_url === 'string' &&
    /^https:\/\/lh[0-9]\.googleusercontent\.com\//.test(meta.avatar_url)
      ? meta.avatar_url
      : undefined;
  const name = String(meta.full_name || meta.name || profile?.email?.split('@')[0] || 'VT');
  const needsProfile = !!user && profile?.id === user.id;
  return (
    <PublicLayout activeNav="none" onLive={() => location.assign('/scoreboard')}>
      <main className={s.canvas}>
        <div className={c.wrap}>
          <Link href="/" className={s.backLink}>
            <ArrowLeft />
            {t('Trang chủ', 'Home')}
          </Link>
          <div id="feedback" aria-live="polite">
            {error ? (
              <p role="alert" className={s.alertError}>
                {error}
              </p>
            ) : notice ? (
              <p className={s.alertSuccess}>{notice}</p>
            ) : null}
          </div>
          {!data || !needsProfile ? (
            !error && <p role="status">{t('Đang tải tài khoản…', 'Loading account…')}</p>
          ) : verify ? (
            <div className={s.guardWrap}>
              <SecondFactor en={en} setup={false} email={profile?.email || ''} />
            </div>
          ) : (
            <>
              <header className={c.banner}>
                {avatar ? (
                  <img src={avatar} alt="" referrerPolicy="no-referrer" />
                ) : (
                  <span className={c.initial}>{name.charAt(0).toUpperCase()}</span>
                )}
                <div>
                  <h1>{name}</h1>
                  <p>
                    {profile?.email} ·{' '}
                    {data.admin
                      ? t('Quản trị viên', 'Administrator')
                      : role === 'organizer'
                        ? t('Ban tổ chức', 'Organizer')
                        : role === 'referee'
                          ? t('Trọng tài', 'Umpire')
                          : t('Vận động viên', 'Athlete')}
                  </p>
                </div>
              </header>
              <div className={c.grid}>
                <div className={c.column}>
                  <section className={s.formPanel}>
                    <h2 className={c.title}>
                      <UserRound />
                      {t('Hồ sơ cá nhân', 'Profile')}
                    </h2>
                    <form onSubmit={submit('profile')} className={s.formStack}>
                      {(
                        [
                          ['name', t('Họ và tên', 'Name'), name, 90],
                          ['phone', t('Điện thoại', 'Phone'), meta.phone || '', 24],
                          ['club', t('Câu lạc bộ', 'Club'), meta.club_name || '', 120],
                        ] as const
                      ).map(([key, text, value, max]) => (
                        <label key={key} className={s.field}>
                          <span className={s.label}>{text}</span>
                          <input
                            className={s.input}
                            required={key === 'name'}
                            name={key}
                            maxLength={max}
                            defaultValue={String(value)}
                            type={key === 'phone' ? 'tel' : 'text'}
                          />
                        </label>
                      ))}
                      <button className={s.submitBtn} disabled={busy}>
                        {t('Lưu hồ sơ', 'Save profile')}
                      </button>
                    </form>
                  </section>
                  <section className={s.formPanel}>
                    <h2 className={c.title}>
                      <KeyRound />
                      {t('Đổi mật khẩu', 'Change password')}
                    </h2>
                    <form onSubmit={submit('password')} className={s.formStack}>
                      {profile?.app_metadata?.providers?.includes('email') && (
                        <label className={s.field}>
                          <span className={s.label}>
                            {t('Mật khẩu hiện tại', 'Current password')}
                          </span>
                          <input
                            name="old"
                            type="password"
                            required
                            autoComplete="current-password"
                            className={s.input}
                          />
                        </label>
                      )}
                      <PasswordFields en={en} />
                      <button className={s.outlineBtn} disabled={busy}>
                        {t('Đổi mật khẩu', 'Change password')}
                      </button>
                    </form>
                    <Link className={s.switchLink} href="/forgot-password">
                      {t('Quên mật khẩu?', 'Forgot password?')}
                    </Link>
                  </section>
                </div>
                <div className={c.column}>
                  {data.eligible && <SecondFactor setup en={en} email={profile?.email || ''} />}
                  {data.admin && (
                    <section className={s.formPanel}>
                      <h2 className={c.title}>
                        <ShieldCheck />
                        {t('Duyệt quyền BTC', 'Organizer requests')} · {data.queue.length}
                      </h2>
                      <p className={s.guardBody}>
                        {t(
                          'Kiểm tra đơn vị và email liên hệ trước khi cấp quyền.',
                          'Verify club and contact details before approval.'
                        )}
                      </p>
                      {data.queue.map((r) => (
                        <form key={r.id} className={c.row} onSubmit={submit('review', r.id)}>
                          <strong>{r.club}</strong>
                          <span>
                            {r.name} · {r.email}
                          </span>
                          <small>
                            {new Date(r.created).toLocaleDateString(en ? 'en-GB' : 'vi-VN')}
                          </small>
                          <input
                            className={s.input}
                            placeholder={t('Lý do nếu từ chối', 'Reason if declining')}
                            aria-label={t('Lý do từ chối', 'Decline reason')}
                            name="reason"
                            maxLength={400}
                          />
                          <div className={s.row2}>
                            <button disabled={busy} className={s.submitBtn} value="approve">
                              {t('Cấp quyền', 'Approve')}
                            </button>
                            <button disabled={busy} className={s.outlineBtn} value="reject">
                              {t('Từ chối', 'Decline')}
                            </button>
                          </div>
                        </form>
                      ))}
                    </section>
                  )}
                  <section className={s.formPanel}>
                    <h2 className={c.title}>
                      <CalendarDays />
                      {t('Giải đã đăng ký', 'My tournaments')} · {data.history.length}
                    </h2>
                    {!data.history.length && (
                      <>
                        <p>{t('Bạn chưa đăng ký giải nào.', 'No entries yet.')}</p>
                        <Link className={s.switchLink} href="/#tournament-hub">
                          {t('Tìm giải đấu', 'Find tournaments')} →
                        </Link>
                      </>
                    )}
                    {data.history.map((h) => (
                      <div key={h.id} className={c.row}>
                        <strong>
                          {h.slug ? (
                            <Link
                              className={s.switchLink}
                              href={'/tournaments/' + encodeURIComponent(h.slug)}
                            >
                              {h.title}
                            </Link>
                          ) : (
                            h.title
                          )}
                        </strong>
                        <span>
                          {h.event} · {h.day.split('-').reverse().join('/')}
                        </span>
                        <small>
                          {h.team} · {label[h.status] || h.status} · {label[h.payment] || h.payment}
                        </small>
                      </div>
                    ))}
                  </section>
                  {!data.eligible && (
                    <section className={s.formPanel}>
                      <h2 className={c.title}>
                        <Building2 />
                        {t('Ban tổ chức', 'Organizer')}
                      </h2>
                      {role === 'admin' || role === 'organizer' ? (
                        <Link className={s.navyBtn} href="/admin/tournaments">
                          {t('Quản lý giải đấu', 'Manage tournaments')}
                        </Link>
                      ) : (
                        <>
                          {data.request && (
                            <p className={s.alertInfo}>
                              {data.request.club} · {label[data.request.status]}{' '}
                              {data.request.reason}
                            </p>
                          )}
                          {data.request?.status === 'approved' ? (
                            <button
                              className={s.submitBtn}
                              onClick={async () => {
                                await createClient().auth.refreshSession();
                                location.reload();
                              }}
                            >
                              {t('Cập nhật quyền', 'Refresh access')}
                            </button>
                          ) : (
                            data.request?.status !== 'pending' &&
                            role === 'athlete' && (
                              <form className={s.formStack} onSubmit={submit('request')}>
                                <label className={s.field}>
                                  <span className={s.label}>
                                    {t(
                                      'Tên câu lạc bộ hoặc đơn vị tổ chức',
                                      'Club or organizer name'
                                    )}
                                  </span>
                                  <input
                                    required
                                    name="club"
                                    maxLength={120}
                                    className={s.input}
                                    defaultValue={String(meta.club_name || '')}
                                  />
                                </label>
                                <button disabled={busy} className={s.navyBtn}>
                                  {t('Đề nghị cấp quyền BTC', 'Request organizer access')}
                                </button>
                              </form>
                            )
                          )}
                        </>
                      )}
                    </section>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </main>
    </PublicLayout>
  );
}
