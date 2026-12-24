'use client';

import React, { Suspense } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Trophy, ArrowLeft, Pencil, AlertCircle, CheckCircle, ExternalLink } from 'lucide-react';
import { useLanguage } from '@/i18n';
import { PublicLayout } from '@/components/home/PublicLayout';
import base from '@/components/home/home.module.css';
import s from '@/components/tournaments/wizard/wizard.module.css';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useTournamentWizard } from '@/hooks/useTournamentWizard';
import { WizardProgressBar } from '@/components/tournaments/wizard/WizardProgressBar';
import { SuccessBanner } from '@/components/tournaments/wizard/SuccessBanner';
import { GeneralInfoStep } from '@/components/tournaments/wizard/GeneralInfoStep';
import { EventsConfigStep } from '@/components/tournaments/wizard/EventsConfigStep';
import { ScoringRulesStep } from '@/components/tournaments/wizard/ScoringRulesStep';
import { DrawRulesStep } from '@/components/tournaments/wizard/DrawRulesStep';
import { WizardNavigation } from '@/components/tournaments/wizard/WizardNavigation';

function TournamentEditor() {
  const router = useRouter();
  const { t, locale } = useLanguage();
  const isEn = locale === 'en';
  const cT = t.adminCreator;

  const wizard = useTournamentWizard();

  return (
    <ProtectedRoute
      allowedRoles={['organizer', 'admin']}
      requiredPermissionName="Tạo & Cài Đặt Giải Đấu"
    >
      <PublicLayout activeNav="none" onLive={() => router.push('/scoreboard')}>
        <main className={s.page}>
          <div className={base.wrap}>
            <div className={s.topBar}>
              <Link href="/admin/tournaments" className={s.backLink}>
                <ArrowLeft />
                {isEn ? 'Tournament Management' : 'Quản lý giải đấu'}
              </Link>
              <div className={s.topActions}>
                {wizard.isEditMode && (
                  <button
                    type="button"
                    onClick={wizard.handleSaveTournament}
                    disabled={wizard.isSubmitting || wizard.isLoadingExisting}
                    className={s.primaryBtn}
                  >
                    <CheckCircle />
                    {wizard.isSubmitting
                      ? isEn
                        ? 'Saving…'
                        : 'Đang lưu…'
                      : isEn
                        ? 'Save Changes'
                        : 'Lưu thay đổi'}
                  </button>
                )}
                <Link href="/admin/tournaments" className={s.navChip}>
                  <Trophy />
                  {isEn ? 'All My Tournaments' : 'Danh sách giải'}
                </Link>
              </div>
            </div>

            <section className={s.headerCard}>
              <div className={s.headerMain}>
                <h1>
                  {wizard.isEditMode ? <Pencil /> : <Trophy />}
                  <span>
                    {wizard.isEditMode
                      ? isEn
                        ? 'Edit Tournament'
                        : 'Điều Chỉnh Thông Tin Giải Đấu'
                      : cT.pageTitle}
                  </span>
                </h1>
                <p>
                  {wizard.isEditMode
                    ? isEn
                      ? 'Update tournament info, venue, VietQR bank account, and competition events.'
                      : 'Cập nhật thông tin chi tiết, địa điểm, ngân hàng VietQR và nội dung thi đấu.'
                    : cT.pageDesc}
                </p>
              </div>

              {wizard.isEditMode && wizard.editSlug && (
                <Link
                  href={`/tournaments/${encodeURIComponent(wizard.editSlug)}`}
                  className={s.headerLink}
                >
                  <ExternalLink />
                  {isEn ? 'View Live Page' : 'Xem trang công khai'}
                </Link>
              )}
            </section>

            {wizard.isLoadingExisting && (
              <div className={s.statusBanner} data-tone="info" role="status">
                <div className={s.statusLeft}>
                  <span>
                    {isEn
                      ? 'Loading tournament information…'
                      : 'Đang tải thông tin giải đấu để điều chỉnh…'}
                  </span>
                </div>
              </div>
            )}

            {wizard.loadError && (
              <div className={s.statusBanner} data-tone="error" role="alert">
                <div className={s.statusLeft}>
                  <AlertCircle />
                  <span>{wizard.loadError}</span>
                </div>
              </div>
            )}

            {wizard.isEditMode && !wizard.isLoadingExisting && !wizard.loadError && (
              <div className={s.statusBanner} data-tone="warn">
                <div className={s.statusLeft}>
                  <Pencil />
                  <span>
                    {isEn ? 'Editing tournament: ' : 'Đang điều chỉnh giải đấu: '}
                    <strong>{wizard.tournamentName}</strong>
                  </span>
                </div>
                {wizard.editSlug && (
                  <Link
                    href={`/tournaments/${encodeURIComponent(wizard.editSlug)}`}
                    className={s.statusLink}
                  >
                    {isEn ? 'View Live Page' : 'Xem trang công khai'}
                  </Link>
                )}
              </div>
            )}

            <WizardProgressBar
              currentStep={wizard.currentStep}
              setCurrentStep={wizard.setCurrentStep}
            />

            {wizard.submitResult && (
              <SuccessBanner submitResult={wizard.submitResult} isEditMode={wizard.isEditMode} />
            )}

            {wizard.currentStep === 1 && (
              <GeneralInfoStep
                tournamentName={wizard.tournamentName}
                setTournamentName={wizard.setTournamentName}
                organizer={wizard.organizer}
                setOrganizer={wizard.setOrganizer}
                venue={wizard.venue}
                setVenue={wizard.setVenue}
                startDate={wizard.startDate}
                setStartDate={wizard.setStartDate}
                endDate={wizard.endDate}
                setEndDate={wizard.setEndDate}
                registrationDeadlineDate={wizard.registrationDeadlineDate}
                setRegistrationDeadlineDate={wizard.setRegistrationDeadlineDate}
                registrationDeadlineTime={wizard.registrationDeadlineTime}
                setRegistrationDeadlineTime={wizard.setRegistrationDeadlineTime}
                courtsCount={wizard.courtsCount}
                setCourtsCount={wizard.setCourtsCount}
                description={wizard.description}
                setDescription={wizard.setDescription}
                regulationsText={wizard.regulationsText}
                setRegulationsText={wizard.setRegulationsText}
                bannerUrl={wizard.bannerUrl}
                setBannerUrl={wizard.setBannerUrl}
                totalPrizePool={wizard.totalPrizePool}
                setTotalPrizePool={wizard.setTotalPrizePool}
                contactPhone={wizard.contactPhone}
                setContactPhone={wizard.setContactPhone}
                contactEmail={wizard.contactEmail}
                setContactEmail={wizard.setContactEmail}
                prizeFirst={wizard.prizeFirst}
                setPrizeFirst={wizard.setPrizeFirst}
                prizeSecond={wizard.prizeSecond}
                setPrizeSecond={wizard.setPrizeSecond}
                prizeThird={wizard.prizeThird}
                setPrizeThird={wizard.setPrizeThird}
                bankId={wizard.bankId}
                setBankId={wizard.setBankId}
                accountNumber={wizard.accountNumber}
                setAccountNumber={wizard.setAccountNumber}
                accountHolder={wizard.accountHolder}
                setAccountHolder={wizard.setAccountHolder}
                branch={wizard.branch}
                setBranch={wizard.setBranch}
              />
            )}

            {wizard.currentStep === 2 && (
              <EventsConfigStep
                events={wizard.events}
                addEvent={wizard.addEvent}
                removeEvent={wizard.removeEvent}
                updateEvent={wizard.updateEvent}
              />
            )}

            {wizard.currentStep === 3 && (
              <ScoringRulesStep events={wizard.events} updateEvent={wizard.updateEvent} />
            )}

            {wizard.currentStep === 4 && (
              <DrawRulesStep events={wizard.events} updateEvent={wizard.updateEvent} />
            )}

            <WizardNavigation
              currentStep={wizard.currentStep}
              setCurrentStep={wizard.setCurrentStep}
              isEditMode={wizard.isEditMode}
              isSubmitting={wizard.isSubmitting}
              isLoadingExisting={wizard.isLoadingExisting}
              onSave={wizard.handleSaveTournament}
            />
          </div>
        </main>
      </PublicLayout>
    </ProtectedRoute>
  );
}

export default function CreateTournamentPage() {
  const router = useRouter();

  return (
    <Suspense
      fallback={
        <PublicLayout activeNav="none" onLive={() => router.push('/scoreboard')}>
          <main className={s.page}>
            <div className={base.wrap}>
              <div className={s.statusBanner} data-tone="info">
                Đang tải biểu mẫu giải đấu…
              </div>
            </div>
          </main>
        </PublicLayout>
      }
    >
      <TournamentEditor />
    </Suspense>
  );
}
