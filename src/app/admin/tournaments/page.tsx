'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Trophy,
  Plus,
  ArrowLeft,
  Calendar,
  MapPin,
  QrCode,
  Users,
  Layers,
  ExternalLink,
  Trash2,
  FileCheck2,
  UserPlus,
  Search,
  Pencil,
  Radio,
  Building,
  CheckCircle2,
} from 'lucide-react';
import { useLanguage } from '@/i18n';
import { PublicLayout } from '@/components/home/PublicLayout';
import base from '@/components/home/home.module.css';
import s from '@/components/organizer/workspace.module.css';
import { MOCK_TOURNAMENTS, MockTournament } from '@/data/mockTournaments';
import {
  getCustomTournaments,
  getTournaments,
  getOrganizerProfileIdForUser,
  isSupabaseConfigured,
  deleteCustomTournament,
} from '@/lib/services/tournamentService';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/lib/context/AuthContext';

export default function AdminTournamentsPage() {
  const router = useRouter();
  const { locale } = useLanguage();
  const isEn = locale === 'en';
  const { user } = useAuth();

  const [customTournaments, setCustomTournaments] = useState<MockTournament[]>([]);
  const [loadedTournaments, setLoadedTournaments] = useState<MockTournament[]>([]);
  const [organizerProfileId, setOrganizerProfileId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'my' | 'all'>('my');

  const loadTournaments = useCallback(async () => {
    setCustomTournaments(getCustomTournaments());
    try {
      const list = await getTournaments();
      setLoadedTournaments(list);
    } catch {
      setLoadedTournaments([]);
    }
  }, []);

  useEffect(() => {
    void loadTournaments();
  }, [loadTournaments]);

  useEffect(() => {
    let active = true;
    if (!user?.id || user.role === 'admin') {
      setOrganizerProfileId(null);
      return;
    }
    void getOrganizerProfileIdForUser(user.id).then((id) => {
      if (active) setOrganizerProfileId(id);
    });
    return () => {
      active = false;
    };
  }, [user?.id, user?.role]);

  const handleDelete = (id: string) => {
    deleteCustomTournament(id);
    setDeleteConfirmId(null);
    void loadTournaments();
  };

  const allTournaments = useMemo(() => {
    if (loadedTournaments.length > 0) return loadedTournaments;
    return [...customTournaments, ...MOCK_TOURNAMENTS];
  }, [loadedTournaments, customTournaments]);

  const isTournamentOwner = useCallback(
    (tour: MockTournament): boolean => {
      if (!user) return false;
      if (user.role === 'admin') return true;
      const isLocalTour = tour.id.startsWith('tour-') || !isSupabaseConfigured();
      if (isLocalTour) {
        const isCustom = customTournaments.some((c) => c.id === tour.id);
        return (
          isCustom &&
          (!tour.organizerId ||
            tour.organizerId === user.id ||
            (Boolean(organizerProfileId) && tour.organizerId === organizerProfileId))
        );
      }
      return Boolean(
        organizerProfileId && tour.organizerId && tour.organizerId === organizerProfileId
      );
    },
    [user, customTournaments, organizerProfileId]
  );

  const myTournaments = useMemo(() => {
    if (!user) return [];
    if (user.role === 'admin') return allTournaments;
    return allTournaments.filter((tour) => isTournamentOwner(tour));
  }, [allTournaments, user, isTournamentOwner]);

  const displayedList = activeTab === 'my' ? myTournaments : allTournaments;

  const filteredTournaments = useMemo(() => {
    if (!searchQuery.trim()) return displayedList;
    const q = searchQuery.toLowerCase();
    return displayedList.filter(
      (tour) =>
        tour.nameVi.toLowerCase().includes(q) ||
        tour.nameEn.toLowerCase().includes(q) ||
        tour.venueVi.toLowerCase().includes(q)
    );
  }, [displayedList, searchQuery]);

  const firstOwned = filteredTournaments.find(isTournamentOwner);
  const dispatchHref = firstOwned
    ? '/admin/tournaments/' + encodeURIComponent(firstOwned.slug) + '/dispatch'
    : '/admin/tournaments/create';
  const drawHref = firstOwned
    ? '/admin/tournaments/' + encodeURIComponent(firstOwned.slug) + '/draw'
    : '/admin/tournaments/create';

  return (
    <ProtectedRoute
      allowedRoles={['organizer', 'admin']}
      requiredPermissionName="Quản Lý Giải Đấu & Điều Hành"
    >
      <PublicLayout activeNav="none" onLive={() => router.push('/scoreboard')}>
        <main className={s.page}>
          <div className={base.wrap}>
            <div className={s.top}>
              <Link href="/" className={s.backLink}>
                <ArrowLeft />
                {isEn ? 'Back to Home' : 'Trang chủ'}
              </Link>
              <div className={s.topActions}>
                <Link href={dispatchHref} className={s.navChip}>
                  <Radio />
                  {isEn ? 'Court Dispatcher' : 'Điều phối sân'}
                </Link>
                <Link href={drawHref} className={s.navChip}>
                  <Layers />
                  {isEn ? 'Draw Engine' : 'Bốc thăm'}
                </Link>
                <Link href="/admin/tournaments/create" className={s.primaryBtn}>
                  <Plus />
                  {isEn ? 'Create Tournament' : 'Tạo giải mới'}
                </Link>
              </div>
            </div>

            <section className={s.heroCard}>
              <div className={s.heroMain}>
                <h1>{isEn ? 'Tournament Management' : 'Quản Lý Giải Đấu & Điều Hành'}</h1>
                <p className={s.heroSub}>
                  {user?.clubName
                    ? user.clubName
                    : isEn
                      ? 'Organized tournaments & quick operational controls for registrations, draws, and live courts.'
                      : 'Danh sách giải đấu và lối tắt tới cổng đăng ký, đối soát VietQR, bốc thăm và điều phối sân.'}
                </p>
                <div className={s.heroMeta}>
                  <span className={s.heroMetaItem}>
                    <Building />
                    <strong>{user?.fullName}</strong>
                  </span>
                  <span className={s.heroMetaItem}>{user?.clubName || user?.email}</span>
                  <span className={s.roleBadge}>
                    {user?.role === 'admin' ? 'Super Admin' : isEn ? 'Organizer' : 'Ban Tổ Chức'}
                  </span>
                </div>
              </div>

              <Link href="/admin/tournaments/create" className={s.heroCta}>
                <Plus />
                {isEn ? 'Create Tournament' : 'Tạo giải mới'}
              </Link>
            </section>

            <section className={s.statsGrid} aria-label={isEn ? 'Overview' : 'Thống kê giải'}>
              <div className={s.statCard} data-tone="mint">
                <div className={s.statIcon}>
                  <Trophy />
                </div>
                <div className={s.statBody}>
                  <strong className={s.statValue}>{myTournaments.length}</strong>
                  <span className={s.statLabel}>{isEn ? 'My Tournaments' : 'Giải của tôi'}</span>
                </div>
              </div>

              <div className={s.statCard}>
                <div className={s.statIcon}>
                  <CheckCircle2 />
                </div>
                <div className={s.statBody}>
                  <strong className={s.statValue}>
                    {allTournaments.filter((t) => t.status === 'registration_open').length}
                  </strong>
                  <span className={s.statLabel}>
                    {isEn ? 'Open for Registration' : 'Đang mở đăng ký'}
                  </span>
                </div>
              </div>

              <div className={s.statCard} data-tone="amber">
                <div className={s.statIcon}>
                  <Radio />
                </div>
                <div className={s.statBody}>
                  <strong className={s.statValue}>
                    {allTournaments.filter((t) => t.status === 'in_progress').length}
                  </strong>
                  <span className={s.statLabel}>{isEn ? 'In Progress' : 'Đang diễn ra'}</span>
                </div>
              </div>

              <div className={s.statCard} data-tone="navy">
                <div className={s.statIcon}>
                  <Layers />
                </div>
                <div className={s.statBody}>
                  <strong className={s.statValue}>{allTournaments.length}</strong>
                  <span className={s.statLabel}>
                    {isEn ? 'All Tournaments' : 'Tổng giải hệ thống'}
                  </span>
                </div>
              </div>
            </section>

            <div className={s.toolbar}>
              <div className={s.tabBar} role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'my'}
                  onClick={() => setActiveTab('my')}
                  className={s.tabBtn}
                >
                  <span>{isEn ? 'My Tournaments' : 'Giải đấu của tôi'}</span>
                  <span className={s.tabCount}>{myTournaments.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'all'}
                  onClick={() => setActiveTab('all')}
                  className={s.tabBtn}
                >
                  <span>{isEn ? 'All Platform Tournaments' : 'Tất cả giải đấu'}</span>
                  <span className={s.tabCount}>{allTournaments.length}</span>
                </button>
              </div>

              <div className={s.searchWrap}>
                <Search />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isEn ? 'Search tournaments…' : 'Tìm kiếm tên giải, địa điểm…'}
                  aria-label={isEn ? 'Search tournaments' : 'Tìm kiếm giải đấu'}
                  className={s.searchInput}
                />
              </div>
            </div>

            {filteredTournaments.length === 0 ? (
              <div className={s.emptyState}>
                <div className={s.emptyIcon}>
                  <Trophy />
                </div>
                <h3>
                  {activeTab === 'my'
                    ? isEn
                      ? 'No tournaments created yet by your account'
                      : 'Bạn chưa tạo giải đấu nào trên tài khoản này'
                    : isEn
                      ? 'No tournaments match your search query'
                      : 'Không tìm thấy giải đấu phù hợp với từ khóa'}
                </h3>
                <p>
                  {activeTab === 'my'
                    ? isEn
                      ? 'Create your first tournament with customized competition events, bracket formats, and VietQR details.'
                      : 'Tạo giải đấu đầu tiên với đầy đủ nội dung thi đấu, luật tính điểm, chia bảng và tài khoản VietQR.'
                    : isEn
                      ? 'Try searching with another name or switch to another tab.'
                      : 'Vui lòng thử từ khóa khác hoặc chuyển sang tab Tất cả giải đấu.'}
                </p>
                {activeTab === 'my' && (
                  <Link href="/admin/tournaments/create" className={s.primaryBtn}>
                    <Plus />
                    {isEn ? 'Create Your First Tournament' : 'Tạo giải đấu đầu tiên'}
                  </Link>
                )}
              </div>
            ) : (
              <div className={s.list}>
                {filteredTournaments.map((tour) => {
                  const isCustom = customTournaments.some((c) => c.id === tour.id);
                  const isDeletePending = deleteConfirmId === tour.id;
                  const isOwner = isTournamentOwner(tour);
                  const canDeleteLocal =
                    isCustom && isOwner && (tour.id.startsWith('tour-') || !isSupabaseConfigured());
                  const statusTone =
                    tour.status === 'registration_open'
                      ? 'registration_open'
                      : tour.status === 'in_progress'
                        ? 'in_progress'
                        : 'completed';

                  return (
                    <article
                      key={tour.id}
                      className={s.card}
                      data-custom={isCustom ? 'true' : undefined}
                    >
                      <div className={s.cardLayout}>
                        <div className={s.cardBody}>
                          <div className={s.cardHead}>
                            <h3>{locale === 'en' ? tour.nameEn : tour.nameVi}</h3>
                            <div className={s.badgeRow}>
                              {isCustom && (
                                <span className={s.customBadge}>
                                  {isEn ? 'Custom Created' : 'Giải bạn tạo'}
                                </span>
                              )}
                              <span className={s.statusBadge} data-status={statusTone}>
                                {tour.status === 'registration_open'
                                  ? isEn
                                    ? 'Registration Open'
                                    : 'Đang nhận đăng ký'
                                  : tour.status === 'in_progress'
                                    ? isEn
                                      ? 'In Progress'
                                      : 'Đang thi đấu'
                                    : isEn
                                      ? 'Completed'
                                      : 'Đã hoàn thành'}
                              </span>
                            </div>
                          </div>

                          <div className={s.metaRow}>
                            <span>
                              <Calendar />
                              {tour.startDate} ~ {tour.endDate}
                            </span>
                            <span>
                              <MapPin />
                              {locale === 'en' ? tour.venueEn : tour.venueVi}
                            </span>
                            <span>
                              <Users />
                              {tour.events.length} {isEn ? 'Events' : 'Nội dung'}
                            </span>
                            {tour.bankAccount && (
                              <span className={s.bankMeta}>
                                <QrCode />
                                VietQR: {tour.bankAccount.bankId} - {tour.bankAccount.accountNumber}
                              </span>
                            )}
                          </div>

                          <div className={s.eventList}>
                            {tour.events.map((ev) => (
                              <span key={ev.id} className={s.eventTag}>
                                <span>{locale === 'en' ? ev.nameEn : ev.nameVi}</span>
                                {ev.entryFee > 0 && (
                                  <span className={s.eventFee}>
                                    ({ev.entryFee.toLocaleString('vi-VN')}đ)
                                  </span>
                                )}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className={s.cardActions}>
                          <Link
                            href={`/tournaments/${encodeURIComponent(tour.slug)}`}
                            className={s.actionBtn}
                          >
                            <ExternalLink />
                            {isEn ? 'Public Page' : 'Trang khách'}
                          </Link>

                          {tour.status === 'registration_open' && (
                            <Link
                              href={`/tournaments/${encodeURIComponent(tour.slug)}/register`}
                              className={s.actionNavy}
                            >
                              <QrCode />
                              {isEn ? 'Register' : 'Cổng đăng ký'}
                            </Link>
                          )}

                          {isOwner && (
                            <>
                              <Link
                                href={`/admin/tournaments/${encodeURIComponent(tour.slug)}/registrations`}
                                className={s.actionPrimary}
                              >
                                <FileCheck2 />
                                {isEn ? 'Registrations & Payments' : 'Đăng ký & Đối soát'}
                              </Link>

                              <Link
                                href={`/admin/tournaments/${encodeURIComponent(tour.slug)}/registrations?add=1`}
                                className={s.actionBtn}
                              >
                                <UserPlus />
                                {isEn ? 'Add Players' : 'Thêm VĐV'}
                              </Link>

                              <Link
                                href={`/admin/tournaments/create?edit=${encodeURIComponent(tour.slug)}`}
                                className={s.actionEdit}
                              >
                                <Pencil />
                                {isEn ? 'Edit' : 'Chỉnh sửa'}
                              </Link>

                              <Link
                                href={`/admin/tournaments/${encodeURIComponent(tour.slug)}/draw`}
                                className={s.actionBtn}
                              >
                                <Layers />
                                {isEn ? 'Draw' : 'Bốc thăm'}
                              </Link>

                              <Link
                                href={`/admin/tournaments/${encodeURIComponent(tour.slug)}/dispatch`}
                                className={s.actionBtn}
                              >
                                <Radio />
                                {isEn ? 'Dispatcher' : 'Điều phối'}
                              </Link>
                            </>
                          )}

                          {canDeleteLocal &&
                            (isDeletePending ? (
                              <div className={s.deleteConfirm}>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(tour.id)}
                                  className={s.deleteYes}
                                >
                                  {isEn ? 'Confirm' : 'Xác nhận xóa'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteConfirmId(null)}
                                  className={s.deleteNo}
                                >
                                  {isEn ? 'Cancel' : 'Hủy'}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeleteConfirmId(tour.id)}
                                title={
                                  isEn
                                    ? 'Delete this test tournament'
                                    : 'Xóa giải đấu thử nghiệm này'
                                }
                                aria-label={isEn ? 'Delete tournament' : 'Xóa giải đấu'}
                                className={s.deleteTrigger}
                              >
                                <Trash2 />
                              </button>
                            ))}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </main>
      </PublicLayout>
    </ProtectedRoute>
  );
}
