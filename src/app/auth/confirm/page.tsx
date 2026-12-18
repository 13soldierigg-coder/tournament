'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { MailCheck } from 'lucide-react';
import { useLanguage } from '@/i18n';
import base from '@/components/home/home.module.css';
import s from '@/components/auth/auth.module.css';

export default function ConfirmPage() {
  const en = useLanguage().locale === 'en';
  const [params, setParams] = useState<URLSearchParams | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setParams(new URLSearchParams(location.hash.slice(1)));
  }, []);
  const kind = params?.get('type');
  const token = params?.get('token_hash');
  const recovery = kind === 'recovery';
  const valid = token && (kind === 'signup' || recovery);
  const title = recovery
    ? en
      ? 'Reset password'
      : 'Đặt lại mật khẩu'
    : en
      ? 'Confirm your email'
      : 'Xác nhận email';
  return (
    <div className={base.home}>
      <main className={s.canvas}>
        <div className={base.wrap}>
          <div className={s.guardWrap}>
            <section className={s.guardCard}>
              <div className={s.guardHead}>
                <MailCheck size={34} />
                <strong>VT Badminton</strong>
              </div>
              {!params ? (
                <p role="status">…</p>
              ) : valid ? (
                <>
                  <h1>{title}</h1>
                  <p className={s.guardBody}>
                    {en
                      ? 'Continue only if you requested this email. This will sign you in.'
                      : 'Chỉ tiếp tục nếu chính bạn đã yêu cầu thư này. Bạn sẽ đăng nhập bằng tài khoản nhận thư.'}
                  </p>
                  <form action="/auth/verify" method="post" onSubmit={() => setBusy(true)}>
                    <input type="hidden" name="type" value={kind} />
                    <input type="hidden" name="token_hash" value={token} />
                    <button className={s.submitBtn} disabled={busy}>
                      {busy ? '…' : title}
                    </button>
                  </form>
                </>
              ) : (
                <p role="alert">
                  {en
                    ? 'Invalid link. Request a new email.'
                    : 'Liên kết không hợp lệ. Vui lòng yêu cầu gửi lại thư.'}
                </p>
              )}
              <Link className={s.switchLink} href="/login">
                {en ? 'Back to sign in' : 'Về trang đăng nhập'}
              </Link>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
