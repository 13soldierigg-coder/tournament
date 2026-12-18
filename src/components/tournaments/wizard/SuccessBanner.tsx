'use client';

import React from 'react';
import Link from 'next/link';
import {
  CheckCircle,
  Trophy,
  QrCode,
  Layers,
  FileCheck2,
  UserPlus,
  AlertCircle,
} from 'lucide-react';
import { useLanguage } from '@/i18n';
import s from './wizard.module.css';

interface SuccessBannerProps {
  submitResult: {
    success?: boolean;
    message?: string;
    slug?: string;
  };
  isEditMode: boolean;
}

export function SuccessBanner({ submitResult, isEditMode }: SuccessBannerProps) {
  const { t, locale } = useLanguage();
  const isEn = locale === 'en';
  const cT = t.adminCreator;

  if (submitResult.success === false) {
    return (
      <div className={s.statusBanner} data-tone="error" role="alert">
        <div className={s.statusLeft}>
          <AlertCircle />
          <span>{submitResult.message}</span>
        </div>
      </div>
    );
  }

  return (
    <section className={s.successCard} aria-live="polite">
      <div className={s.successIcon}>
        <CheckCircle />
      </div>
      <div className={s.successBody}>
        <h2>
          {isEditMode
            ? isEn
              ? 'Changes Saved Successfully!'
              : 'Cập Nhật Giải Đấu Thành Công!'
            : cT.createSuccessToast}
        </h2>
        <p>{submitResult.message}</p>
        <div className={s.successActions}>
          {submitResult.slug && (
            <>
              <Link
                href={`/tournaments/${encodeURIComponent(submitResult.slug)}`}
                className={s.successPrimary}
              >
                <Trophy />
                {isEn ? 'View Tournament Page' : 'Xem trang giải đấu'}
              </Link>
              <Link
                href={`/tournaments/${encodeURIComponent(submitResult.slug)}/register`}
                className={s.successSecondary}
              >
                <QrCode />
                {isEn ? 'Registration & VietQR' : 'Đến cổng đăng ký & VietQR'}
              </Link>
              <Link
                href={`/admin/tournaments/${encodeURIComponent(submitResult.slug)}/registrations`}
                className={s.successPrimary}
              >
                <FileCheck2 />
                {isEn ? 'Manage Registrations & Payments' : 'Quản lý đăng ký & Đối soát'}
              </Link>
              <Link
                href={`/admin/tournaments/${encodeURIComponent(submitResult.slug)}/registrations?add=1`}
                className={s.successSecondary}
              >
                <UserPlus />
                {isEn ? 'Add Players Manually' : 'Thêm VĐV thủ công'}
              </Link>
              <Link
                href={`/admin/tournaments/${encodeURIComponent(submitResult.slug)}/draw`}
                className={s.successSecondary}
              >
                <Layers />
                {isEn ? 'Draw & Groups' : 'Bốc thăm & Chia bảng'}
              </Link>
            </>
          )}
          <Link href="/admin/tournaments" className={s.successSecondary}>
            <Trophy />
            {isEn ? 'My Tournaments' : 'Quản lý danh sách giải'}
          </Link>
        </div>
      </div>
    </section>
  );
}
