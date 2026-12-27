'use client';
import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  MapPin,
  Phone,
  Mail,
  Share2,
  Check,
  UsersRound,
  Printer,
  Trophy,
  UserRound,
  Radio,
  Clock3,
  Search,
  ChevronRight,
  Plus,
  FileCheck2,
  Pencil,
  Layers,
} from 'lucide-react';
import { useLanguage } from '@/i18n';
import { useAuth } from '@/lib/context/AuthContext';
import { registrationOpen } from '@/lib/registrationWindow';
import { formatVnDateTime } from '@/lib/vnDateTime';
import { PublicLayout } from '@/components/home/PublicLayout';
import { cover, dates, detailUrl, normalize } from '@/components/home/tournaments';
import {
  getOrganizerProfileIdForUser,
  getTournamentBySlug,
} from '@/lib/services/tournamentService';
import { subscribeToTournamentMatches } from '@/lib/services/scoringService';
import { addManualAthlete } from '@/lib/services/registrationService';
import { isDoublesEvent, submitManualEntries } from '@/components/organizer/manualEntries';
import { requiresPartner, tieredPairing } from '@/components/registration/checkout';
import { mapReconciliationError } from '@/components/organizer/reconciliation';
import { rules, type Board } from '@/components/competition/engine';
import { loadBoard, save } from '@/components/competition/store';
import DirectScoreEditor from '@/components/competition/DirectScoreEditor';
import ScheduleMatrixView from '@/components/competition/ScheduleMatrixView';
import EventDiagramView from '@/components/competition/EventDiagramView';
import {
  calendarFile,
  previewDetails,
  isLocal,
  loadActivity,
  type Activity,
  type Details,
} from './details';
import base from '@/components/home/home.module.css';
import s from './details.module.css';

export default function TournamentView({ preview = false }: { preview?: boolean }) {
  const { slug } = useParams<{ slug: string }>();
  const en = useLanguage().locale === 'en';
  const [tour, setTour] = useState<Details | null>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setTour(undefined);
    const request = preview
      ? Promise.resolve(previewDetails(slug))
      : getTournamentBySlug(slug, { publicOnly: true });
    request
      .then((value) => {
        if (active) setTour(value ?? null);
      })
      .catch(() => {
        if (active) setTour(null);
      });
    return () => {
      active = false;
    };
  }, [slug, preview, retry]);
  if (!tour || tour.slug !== slug)
    return (
      <main className={base.home}>
        <div className={s.blank} role="status">
          {tour === null ? (
            <>
              <h1>{en ? 'Tournament unavailable' : 'Chưa thể mở giải đấu'}</h1>
              <button className={base.primary} onClick={() => setRetry((r) => r + 1)}>
                {en ? 'Try again' : 'Thử lại'}
              </button>
              <Link className={base.action} href="/#tournament-hub">
                <ArrowLeft />
                {en ? 'All tournaments' : 'Danh sách giải'}
              </Link>
            </>
          ) : en ? (
            'Loading tournament…'
          ) : (
            'Đang tải giải đấu…'
          )}
        </div>
      </main>
    );
  return <Page key={tour.id} t={tour} />;
}

type Tab = 'events' | 'matches' | 'entries' | 'rules' | 'podium';
const dateTime = (value: string) => formatVnDateTime(value);
const money = (value: number) => value.toLocaleString('vi-VN') + ' đ';

function GenderColumn({
  gender,
  heading,
  emptyText,
  rows,
  en,
}: {
  gender?: 'male' | 'female';
  heading: string;
  emptyText?: string;
  rows: Activity['entries'];
  en: boolean;
}) {
  return (
    <div className={gender ? s.genderCol : s.genderUnknown} data-gender={gender}>
      <div className={s.genderHead} data-gender={gender}>
        <strong>{heading}</strong>
        <span>{rows.length}</span>
      </div>
      {rows.length > 0 ? (
        rows.map((r, idx) => (
          <div className={s.genderRow} key={r.id}>
            <span className={s.rowIndex}>{idx + 1}</span>
            <div className={s.rowMain}>
              <h4>{r.name}</h4>
              {r.club && <p>{r.club}</p>}
            </div>
            <em className={s.pendingPair}>{en ? 'Awaiting pairing' : 'Chờ ghép cặp'}</em>
          </div>
        ))
      ) : emptyText ? (
        <p className={s.genderEmpty}>{emptyText}</p>
      ) : null}
    </div>
  );
}
function Page({ t }: { t: Details }) {
  const en = useLanguage().locale === 'en';
  const { user, isAdmin, isOrganizer } = useAuth();
  const [organizerProfileId, setOrganizerProfileId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    if (!user?.id || !isOrganizer || isAdmin || t.sample || isLocal(t)) {
      setOrganizerProfileId(null);
      return;
    }
    void getOrganizerProfileIdForUser(user.id).then((id) => {
      if (active) setOrganizerProfileId(id);
    });
    return () => {
      active = false;
    };
  }, [user?.id, isOrganizer, isAdmin, t]);
  const canManage =
    !t.sample &&
    Boolean(
      user &&
      (isAdmin ||
        (isOrganizer &&
          (isLocal(t)
            ? !t.organizerId || user.id === t.organizerId
            : Boolean(
                organizerProfileId && t.organizerId && organizerProfileId === t.organizerId
              ))))
    );
  const live = t.status === 'in_progress';
  const watchMatches = live || t.status === 'registration_closed';
  const [tab, setTab] = useState<Tab>(live ? 'matches' : 'events');
  const [activity, setActivity] = useState<Activity>();
  const [board, setBoard] = useState<Board>();
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState('');
  const [diagramEventId, setDiagramEventId] = useState('');
  const [flashMatchId, setFlashMatchId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState<'yes' | 'manual'>();
  const [adding, setAdding] = useState(false);
  const [addEventId, setAddEventId] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState('');
  const [editingFixtureId, setEditingFixtureId] = useState<string | null>(null);
  const [scoreBusyId, setScoreBusyId] = useState<string | null>(null);
  const [scoreErr, setScoreErr] = useState('');
  const section = useRef<HTMLElement>(null);
  const flashTimer = useRef<number | null>(null);
  const activeAddEventId =
    t.events.find((e) => e.id === addEventId)?.id ||
    (filter && t.events.find((e) => e.id === filter)?.id) ||
    t.events[0]?.id ||
    '';
  const selectedAddEvent = t.events.find((e) => e.id === activeAddEventId);
  const addEventDoubles = selectedAddEvent ? requiresPartner(selectedAddEvent) : false;
  const addEventMixedIndividual = Boolean(
    selectedAddEvent && !addEventDoubles && selectedAddEvent.eventType === 'xd'
  );
  const open = registrationOpen(t);
  const name = en ? t.nameEn : t.nameVi;
  const venue = en ? t.venueEn : t.venueVi;
  const address = en ? t.addressEn : t.addressVi;
  const organizer = en ? t.organizerEn : t.organizerVi;
  const description = en ? t.descriptionEn : t.descriptionVi;
  const regulations = en ? t.regulationsEn : t.regulationsVi;
  const title = (id: string) => {
    const e = t.events.find((item) => item.id === id);
    return (en ? e?.nameEn : e?.nameVi) || '';
  };
  const tabs: [Tab, string][] = [
    ['events', en ? 'Events' : 'Nội dung'],
    ['matches', en ? 'Schedule & scores' : 'Lịch & tỷ số'],
    ['entries', en ? 'Players' : 'VĐV'],
    ['rules', en ? 'Regulations' : 'Điều lệ'],
  ];
  if (t.podium?.length) tabs.push(['podium', en ? 'Podium' : 'Huy chương']);
  useEffect(() => {
    let current = true,
      version = 0;
    const refresh = async () => {
      const id = ++version;
      try {
        const [result, boardData] = await Promise.all([loadActivity(t), loadBoard(t)]);
        if (current && id === version) {
          setActivity(result);
          setBoard(boardData);
          setError(false);
        }
      } catch {
        if (current && id === version) setError(true);
      }
    };
    refresh();
    const sync = !t.sample && !isLocal(t);
    const off = sync && watchMatches ? subscribeToTournamentMatches(t.id, refresh) : undefined;
    const timer = sync && live ? setInterval(refresh, 30000) : undefined;
    window.addEventListener('focus', refresh);
    return () => {
      current = false;
      clearInterval(timer);
      off?.();
      window.removeEventListener('focus', refresh);
    };
  }, [t, live, watchMatches, reload]);
  useEffect(() => {
    if (copied !== 'yes') return;
    const timer = setTimeout(() => setCopied(undefined), 2400);
    return () => clearTimeout(timer);
  }, [copied]);
  function choose(next: Tab, id = '') {
    setTab(next);
    setFilter(id);
    setSearch('');
    setAdding(false);
  }
  function go(next: Tab, id = '') {
    choose(next, id);
    section.current?.scrollIntoView({ block: 'start' });
  }
  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied('yes');
    } catch {
      setCopied('manual');
    }
  }
  const roster =
    activity?.entries.filter(
      (r) =>
        (!filter || filter === r.event_id) &&
        normalize(r.name + ' ' + (r.club ?? '')).includes(normalize(search))
    ) ?? [];
  const selectedFilterEvent = filter ? t.events.find((e) => e.id === filter) : undefined;
  const unmatchedRosterRows = !selectedFilterEvent
    ? roster.filter((r) => !t.events.some((ev) => ev.id === r.event_id))
    : [];
  const rosterSections = selectedFilterEvent
    ? roster.length > 0
      ? [{ event: selectedFilterEvent, rows: roster }]
      : []
    : [
        ...t.events
          .map((ev) => ({
            event: ev,
            rows: roster.filter((r) => r.event_id === ev.id),
          }))
          .filter((sec) => sec.rows.length > 0),
        ...(unmatchedRosterRows.length > 0
          ? [{ event: undefined, rows: unmatchedRosterRows }]
          : []),
      ];
  const matches = activity?.fixtures.filter((m) => !filter || m.eventId === filter) ?? [];
  const eventsWithDiagram = t.events.filter((ev) => board?.matches.some((m) => m.event === ev.id));
  const activeDiagramEventId =
    filter && eventsWithDiagram.some((e) => e.id === filter)
      ? filter
      : eventsWithDiagram.some((e) => e.id === diagramEventId)
        ? diagramEventId
        : eventsWithDiagram[0]?.id || '';
  const activeDiagramEvent = eventsWithDiagram.find((e) => e.id === activeDiagramEventId);

  function jumpToPublicMatch(targetEventId: string, matchId: string) {
    if (flashTimer.current) {
      window.clearTimeout(flashTimer.current);
    }
    if (filter && filter !== targetEventId) {
      setFilter('');
    }
    setFlashMatchId(matchId);
    window.setTimeout(() => {
      document.getElementById(`fixture-${matchId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 80);
    flashTimer.current = window.setTimeout(() => setFlashMatchId(null), 1900);
  }
  function scoreMessage(ex: unknown): string {
    const code = ex instanceof Error ? ex.message : '';
    if (code === 'VERSION_CONFLICT') {
      return en
        ? 'Match updated elsewhere. Refreshing latest scores.'
        : 'Trận đấu vừa được cập nhật ở nơi khác. Vui lòng thử lại.';
    }
    if (code === 'INVALID_SCORE') {
      return en
        ? 'Invalid score for this round scoring preset.'
        : 'Tỷ số không hợp lệ với luật tính điểm của vòng đấu này.';
    }
    if (code === 'NEXT_MATCH_STARTED') {
      return en
        ? 'Cannot change winner after the next round match has started.'
        : 'Trận vòng sau đã bắt đầu nên không thể đổi đội thắng hoặc xóa tỷ số.';
    }
    if (code === 'NEXT_STAGE_LOCKED') {
      return en
        ? 'Knockout stage already drawn; group winner cannot be changed.'
        : 'Vòng loại trực tiếp đã bốc thăm nên không thể đổi đội thắng hoặc xóa tỷ số.';
    }
    if (code === 'LOCKED') {
      return en ? 'Tournament results are locked.' : 'Giải đã khóa kết quả.';
    }
    if (code === 'FORBIDDEN') {
      return en
        ? 'Please sign in as the tournament organizer to edit scores.'
        : 'Vui lòng đăng nhập đúng tài khoản Ban Tổ Chức để nhập tỷ số.';
    }
    return en
      ? 'Unable to save score. Please try again.'
      : 'Không lưu được tỷ số. Vui lòng thử lại.';
  }
  const formats = {
    knockout: en ? 'Knockout' : 'Loại trực tiếp',
    group_knockout: en ? 'Groups then knockout' : 'Vòng bảng và loại trực tiếp',
    round_robin: en ? 'Round robin' : 'Vòng tròn',
  };
  const status = live
    ? en
      ? 'Live'
      : 'Đang diễn ra'
    : open
      ? en
        ? 'Registration open'
        : 'Mở đăng ký'
      : ['completed', 'archived'].includes(t.status)
        ? en
          ? 'Finished'
          : 'Đã kết thúc'
        : en
          ? 'Registration closed'
          : 'Đã đóng đăng ký';
  const link = detailUrl(t);
  return (
    <PublicLayout
      onLive={() => go('matches')}
      hasLive={live && activity?.fixtures.some((m) => m.status === 'in_progress')}
    >
      <main className={s.page}>
        <div className={base.wrap}>
          <div className={s.toolbar}>
            <Link href="/#tournament-hub">
              <ArrowLeft />
              {en ? 'All tournaments' : 'Danh sách giải'}
            </Link>
            <button onClick={share}>
              {copied === 'yes' ? <Check /> : <Share2 />}
              {copied === 'yes' ? (en ? 'Copied' : 'Đã sao chép') : en ? 'Copy link' : 'Chia sẻ'}
            </button>
          </div>
          {copied === 'manual' && (
            <input
              className={s.url}
              readOnly
              onFocus={(e) => e.target.select()}
              aria-label={en ? 'Link' : 'Liên kết'}
              value={window.location.href}
            />
          )}
          <section className={s.banner}>
            <img
              src={cover(t)}
              alt=""
              onError={(e) => {
                e.currentTarget.src = '/home/arena.webp';
              }}
            />
            <div className={s.headline}>
              <h1>{name}</h1>
              <p>
                <CalendarDays />
                {dates(t)}
              </p>
              <p>
                <MapPin />
                {[venue, address !== venue && address].filter(Boolean).join(', ') ||
                  (en ? 'Venue pending' : 'Chờ cập nhật địa điểm')}
              </p>
              <div className={s.state}>
                <strong data-live={live}>
                  {live && <Radio />}
                  {t.sample && open ? (en ? 'Sample event' : 'Giải minh họa') : status}
                </strong>
                {t.sample && (
                  <span>
                    {open
                      ? en
                        ? 'Practice only · No payment'
                        : 'Đăng ký thử · Không thu tiền'
                      : en
                        ? 'Sample data'
                        : 'Dữ liệu minh họa'}
                  </span>
                )}
              </div>
            </div>
          </section>
          <div className={s.columns}>
            <section className={s.content} ref={section}>
              <nav aria-label={en ? 'Tournament information' : 'Thông tin giải'} className={s.tabs}>
                {tabs.map(([key, label]) => (
                  <button key={key} aria-pressed={tab === key} onClick={() => choose(key)}>
                    {label}
                  </button>
                ))}
              </nav>
              {tab === 'events' && (
                <>
                  <h2>{en ? 'Competition events' : 'Nội dung thi đấu'}</h2>
                  {description && <p className={s.description}>{description}</p>}
                  {!t.events.length && (
                    <p>
                      {en
                        ? 'Events have not been announced.'
                        : 'Ban tổ chức chưa công bố nội dung thi đấu.'}
                    </p>
                  )}
                  {t.events.map((e) => {
                    const singles = ['ms', 'ws'].includes(e.eventType);
                    const tiered = tieredPairing(e);
                    const perPlayer = singles || tiered;
                    const Icon = singles ? UserRound : UsersRound;
                    const eventEntries = activity?.entries.filter((r) => r.event_id === e.id) ?? [];
                    const playerSlotsUsed = tiered
                      ? eventEntries.reduce(
                          (sum, r) => sum + (r.entry_kind === 'individual' ? 1 : 2),
                          0
                        )
                      : eventEntries.length;
                    const full =
                      e.maxEntries > 0 &&
                      (tiered
                        ? playerSlotsUsed >= e.maxEntries * 2
                        : playerSlotsUsed >= e.maxEntries);
                    return (
                      <article className={s.event} key={e.id}>
                        <div className={s.mark}>
                          <Icon />
                        </div>
                        <div>
                          <h3>{title(e.id)}</h3>
                          <p>
                            {[
                              e.format && formats[e.format],
                              tiered && (en ? 'Tiered pairing draw' : 'Chia trình ghép cặp'),
                              e.maxEntries > 0 &&
                                (tiered
                                  ? playerSlotsUsed > 0
                                    ? en
                                      ? `${playerSlotsUsed}/${e.maxEntries * 2} players (${e.maxEntries} pairs)`
                                      : `Đã duyệt ${playerSlotsUsed}/${e.maxEntries * 2} VĐV (${e.maxEntries} đôi)`
                                    : en
                                      ? `Up to ${e.maxEntries * 2} players (${e.maxEntries} pairs)`
                                      : `Tối đa ${e.maxEntries * 2} VĐV (${e.maxEntries} đôi)`
                                  : playerSlotsUsed > 0
                                    ? en
                                      ? `${playerSlotsUsed}/${e.maxEntries}\u00a0${singles ? 'players' : 'pairs'}`
                                      : `Đã duyệt ${playerSlotsUsed}/${e.maxEntries}\u00a0${singles ? 'VĐV' : 'đôi'}`
                                    : (en ? 'Up to ' : 'Tối đa ') +
                                      e.maxEntries +
                                      (singles
                                        ? en
                                          ? '\u00a0players'
                                          : '\u00a0VĐV'
                                        : en
                                          ? '\u00a0pairs'
                                          : '\u00a0đôi')),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                        <b>
                          {e.entryFee ? money(e.entryFee) : en ? 'Free' : 'Miễn phí'}
                          <small>
                            {perPlayer
                              ? en
                                ? 'per player'
                                : 'mỗi VĐV'
                              : en
                                ? 'per pair'
                                : 'mỗi đôi'}
                          </small>
                        </b>
                        {open && !full ? (
                          <Link
                            className={base.primary}
                            href={link + '/register?event=' + encodeURIComponent(e.id)}
                          >
                            {t.sample
                              ? en
                                ? 'Try registration'
                                : 'Đăng ký thử'
                              : en
                                ? 'Register'
                                : 'Đăng ký'}
                            <ArrowRight />
                          </Link>
                        ) : (
                          (() => {
                            const hasEventMatches = Boolean(
                              activity?.fixtures.some((f) => f.eventId === e.id) ||
                              board?.matches.some((m) => m.event === e.id)
                            );
                            return (
                              <button
                                className={s.eventLink}
                                onClick={() =>
                                  go(live || hasEventMatches ? 'matches' : 'entries', e.id)
                                }
                              >
                                {live || hasEventMatches
                                  ? en
                                    ? 'Schedule & diagram'
                                    : 'Xem lịch & sơ đồ'
                                  : full
                                    ? en
                                      ? 'Full'
                                      : 'Đã đủ'
                                    : en
                                      ? 'Players'
                                      : 'Xem VĐV'}
                                <ChevronRight />
                              </button>
                            );
                          })()
                        )}
                      </article>
                    );
                  })}
                </>
              )}
              {(tab === 'entries' || tab === 'matches') && (
                <>
                  <div className={s.line}>
                    <h2>
                      {tab === 'entries'
                        ? en
                          ? 'Confirmed entries'
                          : 'Danh sách VĐV'
                        : en
                          ? 'Schedule and results'
                          : 'Lịch thi đấu và tỷ số'}
                    </h2>
                    <select
                      aria-label={en ? 'Event' : 'Lọc nội dung'}
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      <option value="">{en ? 'All events' : 'Tất cả nội dung'}</option>
                      {t.events.map((e) => (
                        <option key={e.id} value={e.id}>
                          {title(e.id)}
                        </option>
                      ))}
                    </select>
                  </div>
                  {error ? (
                    <div role="alert">
                      {en ? 'Unable to load data.' : 'Chưa tải được dữ liệu.'}
                      <button className={base.action} onClick={() => setReload((n) => n + 1)}>
                        {en ? 'Retry' : 'Thử lại'}
                      </button>
                    </div>
                  ) : !activity ? (
                    <p role="status">{en ? 'Loading…' : 'Đang tải…'}</p>
                  ) : tab === 'entries' ? (
                    <>
                      <label className={s.find}>
                        <Search />
                        <input
                          type="search"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          placeholder={en ? 'Player or club' : 'Tìm tên VĐV hoặc câu lạc bộ'}
                          aria-label={en ? 'Player or club' : 'Tìm tên VĐV hoặc câu lạc bộ'}
                        />
                      </label>
                      {canManage && t.events.length > 0 && (
                        <>
                          <div
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              gap: 12,
                              alignItems: 'center',
                            }}
                          >
                            <button
                              type="button"
                              className={base.action}
                              onClick={() => {
                                setAdding(!adding);
                                setAddError('');
                              }}
                            >
                              <Plus />
                              {en ? 'Add player' : 'Thêm VĐV'}
                            </button>
                            {!isLocal(t) && (
                              <>
                                <Link
                                  className={base.action}
                                  href={
                                    '/admin/tournaments/' +
                                    encodeURIComponent(t.slug) +
                                    '/registrations?add=1' +
                                    (filter ? '&event=' + encodeURIComponent(filter) : '')
                                  }
                                >
                                  {en
                                    ? 'Bulk import (Excel / Zalo)'
                                    : 'Nhập hàng loạt (Excel / Zalo)'}
                                  <ArrowRight />
                                </Link>
                                <Link
                                  className={base.action}
                                  href={
                                    '/admin/tournaments/' +
                                    encodeURIComponent(t.slug) +
                                    '/registrations' +
                                    (filter ? '?event=' + encodeURIComponent(filter) : '')
                                  }
                                >
                                  {en ? 'Edit / Delete players' : 'Sửa / Xóa VĐV'}
                                  <ArrowRight />
                                </Link>
                              </>
                            )}
                          </div>
                          {adding && (
                            <form
                              className={s.add}
                              onSubmit={async (e) => {
                                e.preventDefault();
                                const formEl = e.currentTarget;
                                const form = new FormData(formEl);
                                const eventId = String(form.get('event'));
                                const athleteName = String(form.get('name') || '').trim();
                                const partnerName = addEventDoubles
                                  ? String(form.get('partner') || '').trim()
                                  : '';
                                const club = String(form.get('club') || '').trim();
                                const phone = String(form.get('phone') || '').trim();
                                const pairingTier = addEventMixedIndividual
                                  ? String(form.get('gender') || 'M') === 'F'
                                    ? 'F'
                                    : 'M'
                                  : undefined;
                                if (!athleteName || (addEventDoubles && !partnerName)) return;

                                setAddError('');
                                if (isLocal(t)) {
                                  await addManualAthlete({
                                    athleteName,
                                    tournamentId: t.id,
                                    tournamentSlug: t.slug,
                                    eventId,
                                    eventName: title(eventId),
                                    partnerName,
                                    club,
                                  });
                                  formEl.reset();
                                  setAdding(false);
                                  choose('entries', eventId);
                                  setReload((n) => n + 1);
                                  return;
                                }

                                setAddBusy(true);
                                try {
                                  const evObj = t.events.find((item) => item.id === eventId);
                                  const fee = Number(evObj?.entryFee || 0);
                                  await submitManualEntries({
                                    eventId,
                                    entries: [
                                      {
                                        athleteName,
                                        partnerName: addEventDoubles ? partnerName : undefined,
                                        club: club || undefined,
                                        phone: phone || undefined,
                                        pairingTier,
                                      },
                                    ],
                                    settlement: fee > 0 ? 'paid' : 'waived',
                                  });
                                  formEl.reset();
                                  setAdding(false);
                                  choose('entries', eventId);
                                  setReload((n) => n + 1);
                                } catch (err) {
                                  setAddError(mapReconciliationError(err, en));
                                } finally {
                                  setAddBusy(false);
                                }
                              }}
                            >
                              <select
                                name="event"
                                value={activeAddEventId}
                                onChange={(e) => {
                                  setAddEventId(e.target.value);
                                  setAddError('');
                                }}
                                aria-label={en ? 'Event' : 'Nội dung'}
                              >
                                {t.events.map((e) => (
                                  <option key={e.id} value={e.id}>
                                    {title(e.id)}
                                  </option>
                                ))}
                              </select>
                              <input
                                name="name"
                                placeholder={
                                  addEventDoubles
                                    ? en
                                      ? 'Player 1 *'
                                      : 'Tên VĐV 1 *'
                                    : en
                                      ? 'Player *'
                                      : 'Tên VĐV *'
                                }
                                required
                              />
                              {addEventMixedIndividual && (
                                <select
                                  name="gender"
                                  defaultValue="M"
                                  aria-label={en ? 'Gender' : 'Giới tính'}
                                >
                                  <option value="M">
                                    {en ? 'Gender: Male' : 'Giới tính: Nam'}
                                  </option>
                                  <option value="F">
                                    {en ? 'Gender: Female' : 'Giới tính: Nữ'}
                                  </option>
                                </select>
                              )}
                              {addEventDoubles && (
                                <input
                                  name="partner"
                                  placeholder={en ? 'Partner *' : 'Tên đồng đội *'}
                                  required
                                />
                              )}
                              <input name="club" placeholder={en ? 'Club' : 'CLB'} />
                              {!isLocal(t) && (
                                <input
                                  name="phone"
                                  type="tel"
                                  placeholder={en ? 'Phone (optional)' : 'Số điện thoại (tùy chọn)'}
                                />
                              )}
                              {addError && (
                                <p
                                  role="alert"
                                  style={{
                                    color: '#9e1c28',
                                    fontSize: 13,
                                    fontWeight: 600,
                                    margin: 0,
                                  }}
                                >
                                  {addError}
                                </p>
                              )}
                              <button type="submit" disabled={addBusy} className={base.primary}>
                                {addBusy
                                  ? en
                                    ? 'Saving…'
                                    : 'Đang lưu…'
                                  : isLocal(t)
                                    ? en
                                      ? 'Save'
                                      : 'Lưu'
                                    : en
                                      ? 'Add & Approve'
                                      : 'Lưu & Duyệt vào giải'}
                              </button>
                            </form>
                          )}
                        </>
                      )}
                      {rosterSections.map(({ event: sectionEvent, rows }, secIdx) => {
                        const teamRows = rows.filter((r) => r.entry_kind !== 'individual');
                        const indivRows = rows.filter((r) => r.entry_kind === 'individual');
                        const isMixedIndiv =
                          sectionEvent?.eventType === 'xd' && indivRows.length > 0;
                        const maleRows = isMixedIndiv
                          ? indivRows.filter((r) => r.gender === 'male')
                          : [];
                        const femaleRows = isMixedIndiv
                          ? indivRows.filter((r) => r.gender === 'female')
                          : [];
                        const unknownRows = isMixedIndiv
                          ? indivRows.filter((r) => r.gender !== 'male' && r.gender !== 'female')
                          : [];
                        const showGroupHeading =
                          !selectedFilterEvent && t.events.length > 1 && Boolean(sectionEvent);
                        const groupSummary = isMixedIndiv
                          ? en
                            ? `${maleRows.length} Male · ${femaleRows.length} Female` +
                              (unknownRows.length ? ` · ${unknownRows.length} unspecified` : '')
                            : `${maleRows.length} Nam · ${femaleRows.length} Nữ` +
                              (unknownRows.length
                                ? ` · ${unknownRows.length} chưa rõ giới tính`
                                : '')
                          : indivRows.length > 0
                            ? en
                              ? `${indivRows.length} awaiting pairing`
                              : `${indivRows.length} VĐV chờ ghép cặp`
                            : en
                              ? `${teamRows.length} confirmed pairs`
                              : `${teamRows.length} đôi`;

                        const showBannerNote =
                          indivRows.length > 0 &&
                          (Boolean(selectedFilterEvent) || t.events.length <= 1);
                        const bannerPrefix =
                          teamRows.length > 0
                            ? en
                              ? `${teamRows.length} confirmed pairs · `
                              : `${teamRows.length} đôi đã chốt · `
                            : '';
                        const bannerBody = isMixedIndiv
                          ? en
                            ? `${indivRows.length} approved players (${maleRows.length} Male · ${femaleRows.length} Female` +
                              (unknownRows.length ? ` · ${unknownRows.length} unspecified` : '') +
                              ') · Pairs will be formed in the tiered pairing draw'
                            : `${indivRows.length} VĐV đã duyệt (${maleRows.length} Nam · ${femaleRows.length} Nữ` +
                              (unknownRows.length
                                ? ` · ${unknownRows.length} chưa rõ giới tính`
                                : '') +
                              ') · Sẽ ghép đôi khi BTC bốc thăm chia trình'
                          : teamRows.length > 0
                            ? en
                              ? `${indivRows.length} approved players awaiting pairing draw`
                              : `${indivRows.length} VĐV đã duyệt đang chờ bốc thăm ghép cặp`
                            : en
                              ? `${indivRows.length} approved players · Pairs will be formed in the tiered pairing draw`
                              : `${indivRows.length} VĐV đã duyệt · Sẽ ghép đôi khi BTC bốc thăm chia trình`;

                        const content = (
                          <>
                            {showBannerNote && (
                              <p className={s.rosterNote}>{bannerPrefix + bannerBody}</p>
                            )}
                            {teamRows.map((r) => (
                              <div className={s.row} key={r.id}>
                                <div>
                                  <h3>{r.name}</h3>
                                  {r.club && <p>{r.club}</p>}
                                </div>
                                <div className={s.rowMeta}>
                                  <span>{title(r.event_id)}</span>
                                </div>
                              </div>
                            ))}
                            {isMixedIndiv ? (
                              <>
                                <div className={s.genderSplit}>
                                  <GenderColumn
                                    gender="male"
                                    heading={en ? 'Male players' : 'VĐV Nam'}
                                    emptyText={en ? 'No male players yet.' : 'Chưa có VĐV Nam.'}
                                    rows={maleRows}
                                    en={en}
                                  />
                                  <GenderColumn
                                    gender="female"
                                    heading={en ? 'Female players' : 'VĐV Nữ'}
                                    emptyText={en ? 'No female players yet.' : 'Chưa có VĐV Nữ.'}
                                    rows={femaleRows}
                                    en={en}
                                  />
                                </div>
                                {unknownRows.length > 0 && (
                                  <GenderColumn
                                    heading={en ? 'Gender not set' : 'Chưa cập nhật giới tính'}
                                    rows={unknownRows}
                                    en={en}
                                  />
                                )}
                              </>
                            ) : (
                              indivRows.map((r) => (
                                <div className={s.row} key={r.id}>
                                  <div>
                                    <h3>{r.name}</h3>
                                    {r.club && <p>{r.club}</p>}
                                  </div>
                                  <div className={s.rowMeta}>
                                    <em className={s.pendingPair}>
                                      {en ? 'Awaiting pairing' : 'Chờ ghép cặp'}
                                    </em>
                                    <span>{title(r.event_id)}</span>
                                  </div>
                                </div>
                              ))
                            )}
                          </>
                        );

                        return showGroupHeading && sectionEvent ? (
                          <section className={s.rosterGroup} key={sectionEvent.id}>
                            <div className={s.rosterGroupHead}>
                              <h3>{title(sectionEvent.id)}</h3>
                              <span>{groupSummary}</span>
                            </div>
                            {content}
                          </section>
                        ) : (
                          <div key={sectionEvent?.id || `sec-${secIdx}`}>{content}</div>
                        );
                      })}
                      {!roster.length && (
                        <p className={s.empty}>
                          {search
                            ? en
                              ? 'No results.'
                              : 'Không có kết quả phù hợp.'
                            : en
                              ? 'No confirmed entries published yet.'
                              : 'Chưa có VĐV được công bố cho nội dung này.'}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      {board && board.matches.length > 0 && (
                        <div className={s.publicVisuals}>
                          <ScheduleMatrixView
                            tour={t}
                            board={board}
                            currentEventId={activeDiagramEventId || t.events[0]?.id || ''}
                            en={en}
                            onSelectMatch={jumpToPublicMatch}
                          />

                          {!filter && eventsWithDiagram.length > 1 && (
                            <div
                              className={s.diagramPicker}
                              role="group"
                              aria-label={en ? 'Choose event diagram' : 'Chọn sơ đồ theo nội dung'}
                            >
                              <span>{en ? 'Event diagram' : 'Sơ đồ nội dung'}</span>
                              <div className={s.diagramPickerBtns}>
                                {eventsWithDiagram.map((ev) => (
                                  <button
                                    key={ev.id}
                                    type="button"
                                    aria-pressed={ev.id === activeDiagramEventId}
                                    onClick={() => setDiagramEventId(ev.id)}
                                  >
                                    {en ? ev.nameEn : ev.nameVi}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {activeDiagramEvent && (
                            <EventDiagramView
                              event={activeDiagramEvent}
                              teams={board.teams.filter((x) => x.event === activeDiagramEvent.id)}
                              matches={board.matches.filter(
                                (m) => m.event === activeDiagramEvent.id
                              )}
                              en={en}
                              onSelectMatch={(matchId) =>
                                jumpToPublicMatch(activeDiagramEvent.id, matchId)
                              }
                            />
                          )}
                        </div>
                      )}
                      {!matches.length && (!board || board.matches.length === 0) && (
                        <p className={s.empty}>
                          {en
                            ? 'The schedule has not been published.'
                            : 'Ban tổ chức chưa công bố lịch thi đấu.'}
                        </p>
                      )}
                      {scoreErr && (
                        <p role="alert" className={s.scoreAlert}>
                          {scoreErr}
                        </p>
                      )}
                      {matches.map((m) => {
                        const bm =
                          canManage && board && !board.published
                            ? board.matches.find((x) => x.id === m.id)
                            : undefined;
                        const ev = bm ? t.events.find((e) => e.id === bm.event) : undefined;
                        const canDirectEdit = Boolean(bm && ev && !bm.bye && bm.a && bm.b);
                        const showDirectEditor =
                          canDirectEdit && (bm!.status === 'ready' || editingFixtureId === bm!.id);

                        return (
                          <article
                            key={m.id}
                            id={`fixture-${m.id}`}
                            className={s.fixture}
                            data-live={m.status === 'in_progress'}
                            data-flash={flashMatchId === m.id ? 'true' : undefined}
                          >
                            <div>
                              <strong>
                                {m.status === 'in_progress'
                                  ? en
                                    ? 'Live'
                                    : 'Trực tiếp'
                                  : ['completed', 'retired', 'walkover'].includes(m.status)
                                    ? en
                                      ? 'Finished'
                                      : 'Đã kết thúc'
                                    : m.time
                                      ? dateTime(m.time)
                                      : en
                                        ? 'Upcoming'
                                        : 'Sắp đấu'}
                              </strong>
                              <span>
                                {[
                                  m.court && (en ? 'Court ' : 'Sân ') + m.court,
                                  en && t.sample ? 'Semi-final' : m.round,
                                  title(m.eventId),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </div>
                            {showDirectEditor ? (
                              <DirectScoreEditor
                                match={bm!}
                                teamAName={m.teams[0]}
                                teamBName={m.teams[1]}
                                config={rules(ev!, bm!)}
                                busy={scoreBusyId === bm!.id}
                                en={en}
                                dark={m.status === 'in_progress'}
                                allowClear={bm!.status !== 'ready' || bm!.games.length > 0}
                                onCancel={
                                  bm!.status !== 'ready'
                                    ? () => {
                                        setEditingFixtureId(null);
                                        setScoreErr('');
                                      }
                                    : undefined
                                }
                                onSave={async (games) => {
                                  setScoreBusyId(bm!.id);
                                  setScoreErr('');
                                  try {
                                    const updated = await save(t, ev!, {
                                      type: 'set_score',
                                      data: { id: bm!.id, version: bm!.version, games },
                                    });
                                    setBoard(updated);
                                    setEditingFixtureId(null);
                                    setReload((n) => n + 1);
                                  } catch (ex) {
                                    setScoreErr(scoreMessage(ex));
                                  } finally {
                                    setScoreBusyId(null);
                                  }
                                }}
                              />
                            ) : (
                              <>
                                <table>
                                  <tbody>
                                    {m.teams.map((team, i) => (
                                      <tr key={i}>
                                        <th scope="row">{team}</th>
                                        {m.games.map((g, j) => (
                                          <td key={j}>{i ? g.scoreB : g.scoreA}</td>
                                        ))}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                                {canDirectEdit && (
                                  <div
                                    className={s.fixtureEditBar}
                                    data-dark={m.status === 'in_progress' ? 'true' : undefined}
                                  >
                                    <button
                                      type="button"
                                      className={s.fixtureEditBtn}
                                      data-dark={m.status === 'in_progress' ? 'true' : undefined}
                                      disabled={scoreBusyId !== null}
                                      onClick={() => {
                                        setScoreErr('');
                                        setEditingFixtureId(bm!.id);
                                      }}
                                    >
                                      {m.status === 'in_progress'
                                        ? en
                                          ? 'Enter final score'
                                          : 'Nhập tỷ số kết thúc'
                                        : en
                                          ? 'Edit score'
                                          : 'Sửa tỷ số'}
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                          </article>
                        );
                      })}
                    </>
                  )}
                </>
              )}
              {tab === 'rules' && (
                <>
                  <div className={s.line}>
                    <h2>{en ? 'Tournament rules' : 'Điều lệ giải'}</h2>
                    <button className={base.action} onClick={() => window.print()}>
                      <Printer />
                      {en ? 'Print / PDF' : 'In / Lưu PDF'}
                    </button>
                  </div>
                  {regulations.length ? (
                    <ol>
                      {regulations.map((rule, i) => (
                        <li key={i}>{rule}</li>
                      ))}
                    </ol>
                  ) : (
                    <p>{en ? 'Rules have not been published.' : 'Chưa công bố điều lệ.'}</p>
                  )}
                  {t.totalPrizePool > 0 && (
                    <h3>
                      {en ? 'Prize pool' : 'Tổng giải thưởng'} · {money(t.totalPrizePool)}
                    </h3>
                  )}
                  {[
                    { id: 'all', prizes: t.prizeStructure },
                    ...t.events.map((e) => ({ id: e.id, prizes: e.prizeStructure })),
                  ].map((group) =>
                    group.prizes?.length ? (
                      <section key={group.id}>
                        <h2>{title(group.id) || (en ? 'Awards' : 'Giải thưởng')}</h2>
                        {group.prizes.map((p, i) => (
                          <div key={i} className={s.row}>
                            <strong>{en ? p.titleEn : p.titleVi}</strong>
                            {en ? p.rewardEn : p.rewardVi}
                          </div>
                        ))}
                      </section>
                    ) : null
                  )}
                </>
              )}
              {tab === 'podium' &&
                t.podium?.map((p, i) => (
                  <section key={i}>
                    <h2>{en ? p.eventEn : p.eventVi}</h2>
                    {[p.gold, p.silver, p.bronze].map((team, index) => (
                      <div key={index} className={s.row}>
                        <strong>
                          {index + 1}. {team.team}
                        </strong>
                        {en ? team.clubEn : team.clubVi}
                      </div>
                    ))}
                  </section>
                ))}
            </section>
            <aside className={s.aside}>
              <h2>{en ? 'Tournament information' : 'Thông tin giải'}</h2>
              <div>
                <Trophy />
                <p>
                  {en ? 'Organizer' : 'Ban tổ chức'}
                  <strong>{organizer}</strong>
                </p>
              </div>
              {t.registrationDeadline && (
                <div>
                  <Clock3 />
                  <p>
                    {en ? 'Registration deadline' : 'Hạn đăng ký'}
                    <strong>{dateTime(t.registrationDeadline)}</strong>
                  </p>
                </div>
              )}
              {!!t.courtsCount && (
                <div>
                  <MapPin />
                  <p>
                    {en ? 'Courts' : 'Quy mô sân'}
                    <strong>
                      {t.courtsCount} {en ? 'courts' : 'sân thi đấu'}
                    </strong>
                  </p>
                </div>
              )}
              {t.contactPhone && (
                <a href={'tel:' + t.contactPhone}>
                  <Phone />
                  {t.contactPhone}
                </a>
              )}
              {t.contactEmail && (
                <a href={'mailto:' + t.contactEmail}>
                  <Mail />
                  {t.contactEmail}
                </a>
              )}
              {t.startDate && Number.isFinite(Date.parse(t.endDate || t.startDate)) && (
                <a className={base.primary} download={t.slug + '.ics'} href={calendarFile(t, en)}>
                  <CalendarPlus />
                  {en ? 'Add to calendar' : 'Thêm vào lịch'}
                </a>
              )}
              {user && !t.sample && !isLocal(t) && (
                <Link href={link + '/register'}>
                  <FileCheck2 />
                  {en ? 'My registrations' : 'Hồ sơ của tôi'}
                </Link>
              )}
              <Link href={link + '/results'}>
                <Layers />
                {en ? 'Court schedule, diagrams & scores' : 'Lịch sân, Sơ đồ & Tỷ số'}
              </Link>
              {t.sample && (
                <Link href={link + '/registrations'}>
                  <FileCheck2 />
                  {en ? 'Organizer preview' : 'Thử quản lý giải'}
                </Link>
              )}
              {canManage && (
                <>
                  <Link
                    href={'/admin/tournaments/' + encodeURIComponent(t.slug) + '/registrations'}
                  >
                    <FileCheck2 />
                    {en ? 'Registrations & payments' : 'Đăng ký & đối soát'}
                  </Link>
                  <Link href={'/admin/tournaments/create?edit=' + encodeURIComponent(t.slug)}>
                    <Pencil />
                    {en ? 'Edit tournament' : 'Chỉnh sửa giải'}
                  </Link>
                  <Link href={'/admin/tournaments/' + encodeURIComponent(t.slug) + '/draw'}>
                    <Layers />
                    {en ? 'Draw' : 'Bốc thăm'}
                  </Link>
                </>
              )}
            </aside>
          </div>
        </div>
      </main>
    </PublicLayout>
  );
}
