'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  UserPlus,
  ArrowLeft,
  ArrowRight,
  Building,
  User,
  Mail,
  Phone,
  Lock,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { useLanguage } from '@/i18n';
import { PublicLayout } from '@/components/home/PublicLayout';
import base from '@/components/home/home.module.css';
import s from '@/components/auth/auth.module.css';

export default function RegisterOrganizerPage() {
  const router = useRouter();
  const { registerOrganizer, user } = useAuth();
  const { locale } = useLanguage();
  const isEn = locale === 'en';

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [clubName, setClubName] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim() || !clubName.trim()) {
      setErrorMessage(
        isEn
          ? 'Please fill in all required fields'
          : 'Vui lòng điền đầy đủ họ tên, email và tên câu lạc bộ'
      );
      return;
    }

    setErrorMessage('');
    setSuccessMessage('');
    setIsSubmitting(true);

    const res = await registerOrganizer({
      fullName,
      email,
      phoneNumber,
      clubName,
      password,
    });

    setIsSubmitting(false);

    if (res.success) {
      if (res.pendingApproval) {
        setSuccessMessage(
          isEn
            ? 'Check your inbox for a confirmation link if required. Organizer requests are reviewed separately.'
            : 'Nếu nhận được thư xác nhận, hãy mở liên kết trong cùng trình duyệt. Đề nghị cấp quyền BTC sẽ được xét duyệt riêng.'
        );
      } else {
        router.push('/admin/tournaments');
      }
    } else {
      setErrorMessage(
        res.error ||
          (isEn ? 'Registration failed. Please try again.' : 'Đăng ký thất bại. Vui lòng thử lại.')
      );
    }
  };

  return (
    <PublicLayout activeNav="none" onLive={() => router.push('/scoreboard')}>
      <main className={s.canvas}>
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
                    <Building />
                  </div>
                  <h1>{isEn ? 'Register Organizer Account' : 'Đăng Ký Tài Khoản Ban Tổ Chức'}</h1>
                </div>
                <p className={s.brandLead}>
                  {isEn
                    ? 'Join as an official tournament organizer or badminton club to manage registrations, draws, and courts.'
                    : 'Gia nhập mạng lưới đơn vị tổ chức giải đấu, tự chủ mở giải, cấu hình VietQR và điều hành sân.'}
                </p>
              </div>

              <ul className={s.featureList}>
                <li>
                  <CheckCircle2 />
                  <span>
                    {isEn
                      ? 'Publish tournament pages with VietQR fee collection built in.'
                      : 'Khởi tạo trang giải đấu công khai kèm thu lệ phí VietQR theo từng nội dung.'}
                  </span>
                </li>
                <li>
                  <CheckCircle2 />
                  <span>
                    {isEn
                      ? 'Reconcile uploaded transfer receipts safely from private storage.'
                      : 'Lưu trữ biên lai riêng tư và duyệt thanh toán minh bạch cho từng VĐV.'}
                  </span>
                </li>
                <li>
                  <CheckCircle2 />
                  <span>
                    {isEn
                      ? 'Run knockout brackets, group stages, and live TV court scoreboards.'
                      : 'Hỗ trợ chia bảng vòng tròn, loại trực tiếp và bảng điểm TV trực tiếp.'}
                  </span>
                </li>
              </ul>
            </section>

            <section className={s.formPanel}>
              <div className={s.formHeading}>
                <h2>{isEn ? 'Club & Contact Details' : 'Thông tin đơn vị tổ chức'}</h2>
                <p>
                  {isEn
                    ? 'Fill in representative details to create your organizer account.'
                    : 'Điền thông tin người đại diện và câu lạc bộ để khởi tạo tài khoản.'}
                </p>
              </div>

              {errorMessage && (
                <div className={s.alertError} role="alert">
                  <AlertCircle />
                  <span>{errorMessage}</span>
                </div>
              )}

              {successMessage && (
                <div className={s.alertSuccess} role="status">
                  <CheckCircle2 />
                  <span>{successMessage}</span>
                </div>
              )}

              {user || successMessage ? (
                <Link href={user ? '/account' : '/login'} className={s.submitBtn}>
                  {user
                    ? isEn
                      ? 'Manage organizer request'
                      : 'Quản lý đề nghị BTC'
                    : isEn
                      ? 'Sign in'
                      : 'Đăng nhập'}
                </Link>
              ) : (
                <form onSubmit={handleSubmit} className={s.formStack}>
                  <div className={s.field}>
                    <label htmlFor="org-fullname" className={s.label}>
                      <User />
                      {isEn ? 'Representative Full Name' : 'Họ và tên người đại diện'}{' '}
                      <span className={s.req}>*</span>
                    </label>
                    <input
                      id="org-fullname"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="VD: Nguyễn Văn Hùng"
                      className={s.input}
                    />
                  </div>

                  <div className={s.field}>
                    <label htmlFor="org-club" className={s.label}>
                      <Building />
                      {isEn ? 'Club / Organization Name' : 'Tên câu lạc bộ / Đơn vị tổ chức'}{' '}
                      <span className={s.req}>*</span>
                    </label>
                    <input
                      id="org-club"
                      type="text"
                      required
                      value={clubName}
                      onChange={(e) => setClubName(e.target.value)}
                      placeholder="VD: CLB Cầu Lông Đống Đa - Hà Nội"
                      className={s.input}
                    />
                  </div>

                  <div className={s.row2}>
                    <div className={s.field}>
                      <label htmlFor="org-email" className={s.label}>
                        <Mail />
                        {isEn ? 'Email' : 'Email đăng ký'} <span className={s.req}>*</span>
                      </label>
                      <input
                        id="org-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="btc@clbcau.vn"
                        className={s.input}
                      />
                    </div>

                    <div className={s.field}>
                      <label htmlFor="org-phone" className={s.label}>
                        <Phone />
                        {isEn ? 'Phone Number' : 'Số điện thoại'}
                      </label>
                      <input
                        id="org-phone"
                        type="tel"
                        value={phoneNumber}
                        onChange={(e) => setPhoneNumber(e.target.value)}
                        placeholder="0912345678"
                        className={s.input}
                      />
                    </div>
                  </div>

                  <div className={s.field}>
                    <label htmlFor="org-password" className={s.label}>
                      <Lock />
                      {isEn ? 'Password' : 'Mật khẩu · tối thiểu 12 ký tự'}
                    </label>
                    <input
                      id="org-password"
                      required
                      minLength={12}
                      autoComplete="new-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={isEn ? 'Create a strong password' : 'Nhập mật khẩu bảo mật'}
                      className={s.input}
                    />
                  </div>

                  <button type="submit" disabled={isSubmitting} className={s.submitBtn}>
                    {isSubmitting ? <Loader2 className="animate-spin" /> : <UserPlus />}
                    {isEn ? 'Request organizer access' : 'Gửi đề nghị cấp quyền BTC'}
                  </button>
                </form>
              )}

              <div className={s.footerSwitch}>
                <span>{isEn ? 'Already have an account?' : 'Đã có tài khoản?'}</span>
                <Link href="/login" className={s.switchLink}>
                  {isEn ? 'Sign In' : 'Đăng nhập ngay'}
                  <ArrowRight />
                </Link>
              </div>
            </section>
          </div>
        </div>
      </main>
    </PublicLayout>
  );
}
