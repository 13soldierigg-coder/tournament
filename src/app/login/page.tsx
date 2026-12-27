'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Trophy,
  LogIn,
  Sparkles,
  ShieldCheck,
  Radio,
  ArrowLeft,
  ArrowRight,
  Mail,
  Lock,
  Building,
  CheckCircle2,
  KeyRound,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { isDemoAuthEnabled } from '@/lib/services/authService';
import { getTournaments, isSupabaseConfigured } from '@/lib/services/tournamentService';
import type { MockTournament } from '@/data/mockTournaments';
import { useLanguage } from '@/i18n';
import { PublicLayout } from '@/components/home/PublicLayout';
import base from '@/components/home/home.module.css';
import s from '@/components/auth/auth.module.css';
import { safeNext } from '@/lib/account';
import { GoogleButton } from '@/components/auth/GoogleButton';
import { UserRole } from '@/types/auth';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectUrl = safeNext(searchParams.get('redirect'), '/admin/tournaments');
  const { loginWithRole, loginWithEmail, loginWithCourtPin } = useAuth();
  const { locale } = useLanguage();
  const isEn = locale === 'en';

  const isDev = isDemoAuthEnabled();
  const requestedTab = searchParams.get('tab');
  const requestedCourt = Number(searchParams.get('court') || 0);
  const requestedSlug = searchParams.get('slug') || '';

  const [activeTab, setActiveTab] = useState<'demo' | 'email' | 'referee'>(
    requestedTab === 'referee' ? 'referee' : isDev ? 'demo' : 'email'
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [activeTournaments, setActiveTournaments] = useState<MockTournament[]>([]);
  const [selectedTournamentId, setSelectedTournamentId] = useState('');
  const [courtNumber, setCourtNumber] = useState(
    Number.isInteger(requestedCourt) && requestedCourt >= 1 ? requestedCourt : 1
  );
  const [courtPin, setCourtPin] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    void getTournaments()
      .then((list) => {
        if (!active) return;
        const supaReady = isSupabaseConfigured();
        const eligible = list
          .filter((t) =>
            ['in_progress', 'registration_closed', 'registration_open'].includes(t.status)
          )
          .filter((t) => (!supaReady ? true : !t.id.startsWith('tour-')))
          .sort((a, b) => {
            const rank = (st: string) =>
              st === 'in_progress' ? 0 : st === 'registration_closed' ? 1 : 2;
            return rank(a.status) - rank(b.status);
          });
        setActiveTournaments(eligible);
        if (eligible.length > 0) {
          const matched = requestedSlug
            ? eligible.find((t) => t.slug === requestedSlug)
            : eligible[0];
          const chosen = matched || eligible[0];
          setSelectedTournamentId(chosen.id);
          const maxC = Math.max(1, chosen.courtsCount || 4);
          setCourtNumber((prev) => Math.min(Math.max(1, prev), maxC));
        }
      })
      .catch(() => {
        // Keep manual fallback if tournament list fails to fetch
      });
    return () => {
      active = false;
    };
  }, [requestedSlug]);

  const selectedTournament =
    activeTournaments.find((t) => t.id === selectedTournamentId) || activeTournaments[0];
  const maxCourtsForPin = Math.max(1, selectedTournament?.courtsCount || 4);

  const handleQuickLogin = (role: UserRole) => {
    loginWithRole(role);
    router.push(redirectUrl);
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      setErrorMessage(isEn ? 'Please enter your email' : 'Vui lòng nhập địa chỉ email');
      return;
    }
    setErrorMessage('');
    setIsSubmitting(true);
    const res = await loginWithEmail(email, password);

    if (res.success) {
      const role = res.role;
      if (role === 'admin') {
        window.location.assign(
          '/account?verify=1&next=' + encodeURIComponent(safeNext(searchParams.get('redirect')))
        );
        return;
      }
      if (!searchParams.get('redirect') && role !== 'organizer') {
        window.location.assign('/account');
        return;
      }
      if (
        redirectUrl.startsWith('/admin') &&
        !/^\/admin\/tournaments\/[^/]+\/dispatch(?:[/?]|$)/.test(redirectUrl) &&
        role !== 'organizer'
      ) {
        setIsSubmitting(false);
        setErrorMessage(
          isEn
            ? 'This account does not have Organizer or Admin permissions yet.'
            : 'Tài khoản này chưa được cấp quyền Ban Tổ Chức hoặc Quản Trị Viên.'
        );
        return;
      }
      setTimeout(() => setIsSubmitting(false), 5000);
      window.location.assign(redirectUrl);
    } else {
      setIsSubmitting(false);
      setErrorMessage(res.error || (isEn ? 'Login failed' : 'Đăng nhập thất bại'));
    }
  };

  const handleRefereePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = courtPin.trim();
    if (!/^[0-9]{4,6}$/.test(cleanPin)) {
      setErrorMessage(
        isEn ? 'Enter a 4 to 6 digit numeric PIN.' : 'Mã PIN sân phải gồm từ 4 đến 6 chữ số.'
      );
      return;
    }
    setErrorMessage('');
    setIsSubmitting(true);
    const res = await loginWithCourtPin(courtNumber, cleanPin, selectedTournament?.id);
    if (res.success) {
      const targetCourt = res.courtNumber || courtNumber;
      if (res.tournamentSlug) {
        router.push(
          '/tournaments/' + encodeURIComponent(res.tournamentSlug) + '/court/' + targetCourt
        );
      } else {
        const previewSlug = selectedTournament?.slug || 'demo-sai-gon-cup-2027';
        router.push('/preview/' + encodeURIComponent(previewSlug) + '/court/' + targetCourt);
      }
    } else {
      setIsSubmitting(false);
      setErrorMessage(res.error || (isEn ? 'Invalid court PIN' : 'Mã PIN sân không đúng'));
    }
  };

  return (
    <div className={base.wrap}>
      <div className={s.backRow}>
        <Link href="/" className={s.backLink}>
          <ArrowLeft />
          {isEn ? 'Back to Public Home' : 'Quay lại Trang chủ'}
        </Link>
      </div>

      <div className={s.split}>
        <section className={s.brandPanel}>
          <div>
            <div className={s.brandTitleRow}>
              <div className={s.brandMark}>
                <Trophy />
              </div>
              <h1>{isEn ? 'VT Badminton account' : 'Tài khoản VT Badminton'}</h1>
            </div>
            <p className={s.brandLead}>
              {isEn
                ? 'Sign in to organize tournaments, review VietQR payment receipts, draw brackets, and coordinate courts.'
                : 'Đăng ký thi đấu, theo dõi các giải đã tham gia hoặc điều hành giải của câu lạc bộ.'}
            </p>
          </div>

          <ul className={s.featureList}>
            <li>
              <CheckCircle2 />
              <span>
                {isEn
                  ? 'Verify athlete registrations and VietQR receipts in real time.'
                  : 'Đối soát hồ sơ VĐV và biên lai chuyển khoản VietQR tập trung.'}
              </span>
            </li>
            <li>
              <CheckCircle2 />
              <span>
                {isEn
                  ? 'Generate BWF-aligned knockout brackets and group standings automatically.'
                  : 'Bốc thăm tách CLB, chia bảng vòng tròn hoặc loại trực tiếp tự động.'}
              </span>
            </li>
            <li>
              <CheckCircle2 />
              <span>
                {isEn
                  ? 'Assign matches to courts with dedicated court PIN codes for umpires.'
                  : 'Cấp mã PIN riêng từng sân giúp trọng tài chấm điểm trực tiếp.'}
              </span>
            </li>
          </ul>
        </section>

        <section className={s.formPanel}>
          <div className={s.formHeading}>
            <h2>{isEn ? 'Sign In' : 'Đăng nhập tài khoản'}</h2>
            <p>
              {isEn
                ? 'Choose email credentials or a court PIN assigned by the organizer.'
                : 'Chọn đăng nhập bằng email tài khoản hoặc mã PIN sân của trọng tài.'}
            </p>
          </div>

          <div className={s.tabBar} data-cols={isDev ? '3' : '2'} role="tablist">
            {isDev && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'demo'}
                onClick={() => {
                  setActiveTab('demo');
                  setErrorMessage('');
                }}
                className={s.tabBtn}
              >
                <Sparkles />
                <span>{isEn ? '1-Click Test' : 'Test 1-Click'}</span>
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'email'}
              onClick={() => {
                setActiveTab('email');
                setErrorMessage('');
              }}
              className={s.tabBtn}
            >
              <Mail />
              <span>{isEn ? 'Email / Password' : 'Email / Mật khẩu'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'referee'}
              onClick={() => {
                setActiveTab('referee');
                setErrorMessage('');
              }}
              className={s.tabBtn}
            >
              <Radio />
              <span>{isEn ? 'Court PIN' : 'PIN Sân Trọng Tài'}</span>
            </button>
          </div>

          {searchParams.get('notice') === 'expired' && (
            <p className={s.alertInfo} role="alert">
              {isEn
                ? 'This link is invalid or expired. Request a new link in this browser.'
                : 'Liên kết không hợp lệ hoặc đã hết hạn. Hãy yêu cầu liên kết mới trên trình duyệt này.'}
            </p>
          )}
          {errorMessage && (
            <div className={s.alertError} role="alert">
              <AlertCircle />
              <span>{errorMessage}</span>
            </div>
          )}

          {isDev && activeTab === 'demo' && (
            <div className={s.formStack}>
              <p className={s.demoIntro}>
                {isEn
                  ? 'Select a sample role in local preview mode to explore administrative screens:'
                  : 'Chọn nhanh vai trò mẫu ở chế độ thử nghiệm để kiểm tra luồng điều hành:'}
              </p>

              <div className={s.demoList}>
                <button
                  type="button"
                  onClick={() => handleQuickLogin('organizer')}
                  className={s.demoBtn}
                >
                  <div className={s.demoLeft}>
                    <div className={s.demoIcon} data-role="organizer">
                      <Building />
                    </div>
                    <div className={s.demoInfo}>
                      <div className={s.demoNameRow}>
                        <strong>Nguyễn Văn Hùng</strong>
                        <span className={s.rolePill} data-role="organizer">
                          Ban Tổ Chức
                        </span>
                      </div>
                      <div className={s.demoSub}>CLB Cầu Lông Đống Đa - Hà Nội</div>
                      <div className={s.demoEmail}>btc@badminton.vn</div>
                    </div>
                  </div>
                  <span className={s.demoAction}>
                    {isEn ? 'Enter' : 'Vào ngay'}
                    <ArrowRight />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleQuickLogin('referee')}
                  className={s.demoBtn}
                >
                  <div className={s.demoLeft}>
                    <div className={s.demoIcon} data-role="referee">
                      <Radio />
                    </div>
                    <div className={s.demoInfo}>
                      <div className={s.demoNameRow}>
                        <strong>Trần Đình Toàn</strong>
                        <span className={s.rolePill} data-role="referee">
                          Trọng Tài BWF
                        </span>
                      </div>
                      <div className={s.demoSub}>Tổ Trọng Tài Quốc Gia (Sân 1–4)</div>
                      <div className={s.demoEmail}>referee@bwf.org</div>
                    </div>
                  </div>
                  <span className={s.demoAction}>
                    {isEn ? 'Enter' : 'Vào ngay'}
                    <ArrowRight />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleQuickLogin('admin')}
                  className={s.demoBtn}
                >
                  <div className={s.demoLeft}>
                    <div className={s.demoIcon} data-role="admin">
                      <ShieldCheck />
                    </div>
                    <div className={s.demoInfo}>
                      <div className={s.demoNameRow}>
                        <strong>Ban Quản Trị Hệ Thống</strong>
                        <span className={s.rolePill} data-role="admin">
                          Super Admin
                        </span>
                      </div>
                      <div className={s.demoSub}>Quản trị toàn bộ giải & tài khoản</div>
                      <div className={s.demoEmail}>admin@badminton.vn</div>
                    </div>
                  </div>
                  <span className={s.demoAction}>
                    {isEn ? 'Enter' : 'Vào ngay'}
                    <ArrowRight />
                  </span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'email' && (
            <form onSubmit={handleEmailSubmit} className={s.formStack}>
              <GoogleButton en={isEn} next={safeNext(searchParams.get('redirect'))} />
              <div className={s.field}>
                <label htmlFor="login-email" className={s.label}>
                  <Mail />
                  {isEn ? 'Email Address' : 'Địa chỉ Email'}
                </label>
                <input
                  autoComplete="email"
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="btc@clbcaulong.vn"
                  className={s.input}
                />
              </div>

              <div className={s.field}>
                <div className={s.labelRow}>
                  <label htmlFor="login-password" className={s.label}>
                    <Lock />
                    {isEn ? 'Password' : 'Mật khẩu'}
                  </label>
                  <Link href="/forgot-password" className={s.switchLink}>
                    {isEn ? 'Forgot password?' : 'Quên mật khẩu?'}
                  </Link>
                  {isDev && (
                    <span className={s.labelNote}>
                      {isEn ? 'Any password for test mode' : 'Tùy ý ở chế độ test'}
                    </span>
                  )}
                </div>
                <input
                  autoComplete="current-password"
                  required={!isDev}
                  id="login-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={s.input}
                />
              </div>

              <button type="submit" disabled={isSubmitting} className={s.submitBtn}>
                {isSubmitting ? <Loader2 className="animate-spin" /> : <LogIn />}
                {isEn ? 'Sign In' : 'Đăng Nhập Hệ Thống'}
              </button>
            </form>
          )}

          {activeTab === 'referee' && (
            <form onSubmit={handleRefereePinSubmit} className={s.formStack}>
              <p className={s.demoIntro}>
                {isEn
                  ? 'Court umpires select the assigned court number and enter the PIN issued by the organizer.'
                  : 'Trọng tài tại sân chọn đúng số sân và nhập mã PIN do Ban Tổ Chức cấp để mở bảng chấm điểm trực tiếp.'}
              </p>

              {activeTournaments.length > 0 && (
                <div className={s.field}>
                  <label htmlFor="pin-tournament" className={s.label}>
                    <Trophy />
                    {isEn ? 'Tournament' : 'Giải đấu'}
                  </label>
                  {activeTournaments.length > 1 ? (
                    <select
                      id="pin-tournament"
                      value={selectedTournament?.id || ''}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setSelectedTournamentId(nextId);
                        const nextTour = activeTournaments.find((t) => t.id === nextId);
                        const nextMax = Math.max(1, nextTour?.courtsCount || 4);
                        setCourtNumber((prev) => Math.min(prev, nextMax));
                      }}
                      className={s.select}
                    >
                      {activeTournaments.map((t) => (
                        <option key={t.id} value={t.id}>
                          {isEn ? t.nameEn : t.nameVi}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div id="pin-tournament" className={s.staticValue}>
                      {isEn ? selectedTournament?.nameEn : selectedTournament?.nameVi}
                      <small>
                        {maxCourtsForPin} {isEn ? 'courts' : 'sân thi đấu'}
                      </small>
                    </div>
                  )}
                </div>
              )}

              <div className={s.row2}>
                <div className={s.field}>
                  <label htmlFor="court-number" className={s.label}>
                    <Radio />
                    {isEn ? 'Court Number' : 'Số sân thi đấu'}
                  </label>
                  <select
                    id="court-number"
                    value={courtNumber}
                    onChange={(e) => setCourtNumber(Number(e.target.value))}
                    className={s.select}
                  >
                    {Array.from({ length: maxCourtsForPin }, (_, idx) => idx + 1).map((n) => (
                      <option key={n} value={n}>
                        {isEn ? `Court ${n}` : `Sân ${n}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={s.field}>
                  <label htmlFor="court-pin" className={s.label}>
                    <KeyRound />
                    {isEn ? 'Court PIN' : 'Mã PIN sân'}
                  </label>
                  <input
                    id="court-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]*"
                    maxLength={6}
                    value={courtPin}
                    onChange={(e) => setCourtPin(e.target.value.replace(/\D+/g, ''))}
                    placeholder="••••"
                    className={`${s.input} ${s.pinInput}`}
                  />
                </div>
              </div>

              <button type="submit" disabled={isSubmitting} className={s.navyBtn}>
                {isSubmitting ? <Loader2 className="animate-spin" /> : <Radio />}
                {isEn
                  ? `Open Court ${courtNumber} Scoreboard`
                  : `Mở Bảng Chấm Điểm Sân ${courtNumber}`}
              </button>
            </form>
          )}

          <div className={s.footerSwitch}>
            <Link
              href={
                '/register/athlete?redirect=' +
                encodeURIComponent(safeNext(searchParams.get('redirect')))
              }
              className={s.switchLink}
            >
              {isEn ? 'Create athlete account' : 'Đăng ký VĐV'}
              <ArrowRight />
            </Link>
            <Link href="/register/organizer" className={s.switchLink}>
              {isEn ? 'Organizer registration' : 'Đăng ký BTC'}
            </Link>
            <Link href="/resend-confirmation" className={s.switchLink}>
              {isEn ? 'Resend confirmation' : 'Gửi lại thư xác nhận'}
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}

export default function LoginPage() {
  const router = useRouter();

  return (
    <PublicLayout activeNav="none" onLive={() => router.push('/scoreboard')}>
      <main className={s.canvas}>
        <Suspense
          fallback={
            <div className={base.wrap}>
              <div className={s.guardWrap}>
                <div className={s.guardCard}>
                  <div className={s.skeletonCard}>
                    <div className={s.skeletonLine} data-size="lg" />
                    <div className={s.skeletonLine} data-size="md" />
                    <div className={s.skeletonLine} data-size="btn" />
                  </div>
                </div>
              </div>
            </div>
          }
        >
          <LoginForm />
        </Suspense>
      </main>
    </PublicLayout>
  );
}
