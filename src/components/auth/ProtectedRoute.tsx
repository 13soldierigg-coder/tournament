'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ShieldAlert, LogIn, ArrowLeft } from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { useLanguage } from '@/i18n';
import { PublicLayout } from '@/components/home/PublicLayout';
import base from '@/components/home/home.module.css';
import s from '@/components/auth/auth.module.css';
import { UserRole } from '@/types/auth';

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
  requiredPermissionName?: string;
}

export function ProtectedRoute({
  children,
  allowedRoles = ['organizer', 'admin'],
  requiredPermissionName = 'Ban Tổ Chức & Điều Hành',
}: ProtectedRouteProps) {
  const { user, isLoading, isAuthenticated } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const { locale } = useLanguage();
  const isEn = locale === 'en';

  if (isLoading) {
    return (
      <PublicLayout activeNav="none" onLive={() => router.push('/scoreboard')}>
        <main className={s.canvas}>
          <div className={base.wrap}>
            <div className={s.guardWrap} aria-busy="true">
              <div className={s.guardCard}>
                <div className={s.skeletonCard}>
                  <div className={s.skeletonLine} data-size="lg" />
                  <div className={s.skeletonLine} data-size="md" />
                  <div className={s.skeletonLine} />
                  <div className={s.skeletonLine} data-size="btn" />
                </div>
                <p className={s.guardBody}>
                  {isEn ? 'Checking access permissions…' : 'Đang kiểm tra quyền truy cập…'}
                </p>
              </div>
            </div>
          </div>
        </main>
      </PublicLayout>
    );
  }

  // 1. Chưa đăng nhập
  if (!isAuthenticated || !user) {
    return (
      <PublicLayout activeNav="none" onLive={() => router.push('/scoreboard')}>
        <main className={s.canvas}>
          <div className={base.wrap}>
            <div className={s.guardWrap}>
              <div className={s.guardCard}>
                <div className={s.guardHead}>
                  <div className={s.guardIcon} data-tone="warn">
                    <ShieldAlert />
                  </div>
                  <h2>
                    {isEn ? 'Organizer Authentication Required' : 'Yêu Cầu Xác Thực Quyền Quản Trị'}
                  </h2>
                </div>

                <p className={s.guardBody}>
                  {isEn ? (
                    <>
                      The <strong>{requiredPermissionName}</strong> area is reserved for authorized
                      organizers, referees, or platform administrators.
                    </>
                  ) : (
                    <>
                      Khu vực <strong>{requiredPermissionName}</strong> chỉ dành riêng cho Ban Tổ
                      Chức, Trọng Tài hoặc Quản Trị Viên giải đấu.
                    </>
                  )}
                </p>

                <div className={s.guardActions}>
                  <Link
                    href={`/login?redirect=${encodeURIComponent(pathname)}`}
                    className={s.submitBtn}
                  >
                    <LogIn />
                    {isEn ? 'Sign In to System' : 'Đăng Nhập Vào Hệ Thống'}
                  </Link>
                  <Link href="/" className={s.outlineBtn}>
                    <ArrowLeft />
                    {isEn ? 'Back to Home' : 'Quay Lại Trang Chủ'}
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </main>
      </PublicLayout>
    );
  }

  // 2. Đã đăng nhập nhưng không đủ quyền (Role không nằm trong allowedRoles)
  const hasPermission = allowedRoles.includes(user.role);
  if (!hasPermission) {
    return (
      <PublicLayout activeNav="none" onLive={() => router.push('/scoreboard')}>
        <main className={s.canvas}>
          <div className={base.wrap}>
            <div className={s.guardWrap}>
              <div className={s.guardCard}>
                <div className={s.guardHead}>
                  <div className={s.guardIcon} data-tone="danger">
                    <ShieldAlert />
                  </div>
                  <h2>{isEn ? 'Insufficient Permissions' : 'Quyền Hạn Không Đủ'}</h2>
                </div>

                <p className={s.guardBody}>
                  {isEn ? (
                    <>
                      Your current role is <strong>{user.role.toUpperCase()}</strong>, which does
                      not have access to this section.
                    </>
                  ) : (
                    <>
                      Tài khoản của bạn hiện có vai trò <strong>{user.role.toUpperCase()}</strong>,
                      chưa đủ quyền để truy cập trang này.
                    </>
                  )}
                </p>

                <div className={s.guardActions}>
                  <Link href="/" className={s.outlineBtn}>
                    <ArrowLeft />
                    {isEn ? 'Back to Home' : 'Quay Lại Trang Chủ'}
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </main>
      </PublicLayout>
    );
  }

  return <>{children}</>;
}
