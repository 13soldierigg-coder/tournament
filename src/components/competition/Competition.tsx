'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CalendarDays,
  Radio,
  Shuffle,
  Trophy,
  UsersRound,
  Check,
  RotateCcw,
  RotateCw,
  ChevronRight,
} from 'lucide-react';
import { PublicLayout } from '@/components/home/PublicLayout';
import { detailUrl } from '@/components/home/tournaments';
import { isLocal, type Details } from '@/components/tournaments/public/details';
import { useLanguage } from '@/i18n';
import { isDoublesEvent } from '@/components/organizer/manualEntries';
import { isTieredPairingEvent } from '@/components/organizer/tieredPairing';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/lib/context/AuthContext';
import {
  buildPlan,
  medals,
  tables,
  rules,
  type Action,
  type Board,
  type Match,
  type Plan,
} from './engine';
import { formatVnDateTime } from '@/lib/vnDateTime';
import type { BatchScheduleItem } from './autoSchedule';
import AutoSchedulePanel from './AutoSchedulePanel';
import CourtRefereePanel from './CourtRefereePanel';
import DirectScoreEditor from './DirectScoreEditor';
import EventDiagramView from './EventDiagramView';
import ScheduleMatrixView from './ScheduleMatrixView';
import { loadBoard, loadTour, resetCompetitionDraw, save, saveBatchSchedule } from './store';
import base from '@/components/home/home.module.css';
import s from './competition.module.css';

const errors: Record<string, string> = {
  REFEREE_NOT_FOUND: 'Cần dùng email của tài khoản đã xác minh.',
  INVALID_PIN_FORMAT: 'Mã PIN sân phải gồm từ 4 đến 6 chữ số.',
  PIN_REQUIRED: 'Vui lòng nhập mã PIN sân hợp lệ.',
  INVALID_PIN: 'Mã PIN sân không chính xác.',
  INVALID_SCORE: 'Tỷ số không hợp lệ với luật điểm của vòng đấu này.',
  INVALID_UNDO: 'Không còn điểm nào để hoàn tác ở trạng thái hiện tại.',
  NEXT_MATCH_STARTED: 'Trận vòng sau đã bắt đầu nên không thể mở lại trận này.',
  NEXT_STAGE_LOCKED: 'Vòng loại trực tiếp đã được bốc thăm nên không thể mở lại trận vòng bảng.',
  FORBIDDEN: 'Hãy đăng nhập bằng tài khoản quản lý giải này.',
  NOT_FOUND: 'Không tìm thấy giải đấu.',
  BAD_GROUPS: 'Mỗi bảng cần ít nhất hai đội.',
  BAD_SEEDS: 'Số hạt giống phải liên tiếp từ 1 và không trùng nhau.',
  INSUFFICIENT_ENTRIES: 'Có nội dung mới có một đội. Hãy bổ sung đội trước khi đóng đăng ký.',
  MIN_TEAMS: 'Cần ít nhất hai hồ sơ đã duyệt.',
  DRAW_EXISTS: 'Nội dung này đã bốc thăm.',
  ROSTER_CHANGED: 'Danh sách đã thay đổi. Hãy bốc lại.',
  PENDING_REGISTRATIONS: 'Giải còn hồ sơ đang chờ duyệt hoặc giữ chỗ. Hãy kiểm tra trang đăng ký.',
  VERSION_CONFLICT: 'Trận đã được cập nhật ở thiết bị khác. Kiểm tra tỷ số mới trước khi ghi điểm.',
  CONFLICT: 'Trùng sân hoặc có VĐV đang thi đấu trong khung giờ này.',
  INVALID_SCHEDULE: 'Kiểm tra ngày thi đấu, số sân và thời lượng.',
  NO_COURTS_SELECTED: 'Vui lòng chọn ít nhất một sân khả dụng.',
  INVALID_MATCH: 'Có trận không còn ở trạng thái sẵn sàng. Hãy làm mới trước khi xếp lại.',
  UNFINISHED: 'Hãy hoàn tất tất cả nội dung trước khi công bố.',
  LOCKED: 'Giải đã khóa kết quả.',
  TOURNAMENT_LOCKED: 'Giải đã khóa chỉnh sửa.',
  GROUPS_INCOMPLETE: 'Vòng bảng chưa hoàn tất.',
};
const localTime = (iso: string) =>
  new Date(Date.parse(iso) + 7 * 3600000).toISOString().slice(0, 16);
type Props = { preview?: boolean; viewer?: boolean; dispatch?: boolean };
export default function Competition({ preview = false, viewer = false, dispatch = false }: Props) {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const en = useLanguage().locale === 'en';
  const tr = (v: string, e: string) => (en ? e : v);
  const [assigned, setAssigned] = useState<number[]>([]);
  const referee = assigned.length > 0;
  const [notice, setNotice] = useState('');
  const [tour, setTour] = useState<Details>();
  const [board, setBoard] = useState<Board>();
  const [id, setId] = useState('');
  const [seeds, setSeeds] = useState<Record<string, number>>({});
  const [groups, setGroups] = useState(2);
  const [plan, setPlan] = useState<Plan>();
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [editingScoreId, setEditingScoreId] = useState<string | null>(null);
  const [court, setCourt] = useState('');
  const [search, setSearch] = useState('');
  const [flashMatchId, setFlashMatchId] = useState<string | null>(null);
  const [refresh, reload] = useState(0);
  const revision = useRef(0);
  const flashTimer = useRef<number | null>(null);
  function handle(ex: unknown) {
    const msg = ex instanceof Error ? ex.message : '';
    setErr(
      en
        ? 'Unable to proceed. ' + (errors[msg] ? msg : 'Check your connection and permissions.')
        : errors[msg] || 'Không tải hoặc lưu được dữ liệu. Kiểm tra quyền truy cập và kết nối.'
    );
  }
  useEffect(() => {
    if (isLoading && !viewer && !preview) return;
    let active = true;
    setTour(undefined);
    setBoard(undefined);
    setPlan(undefined);
    setErr('');
    void (async () => {
      const t = await loadTour(slug, preview, viewer);
      if (
        !viewer &&
        !preview &&
        isLocal(t) &&
        (!user ||
          !['admin', 'organizer'].includes(user.role) ||
          (user.role !== 'admin' && t.organizerId && t.organizerId !== user.id))
      )
        throw Error('FORBIDDEN');
      const b = await loadBoard(t);
      if (!active) return;
      setAssigned(t.assigned);
      setTour(t);
      setBoard(b);
      setOffline(false);
      const requested = new URLSearchParams(window.location.search).get('event');
      setId(
        t.events.find((e) => e.id === requested)?.id ||
          b.matches.find((x) => x.status === 'in_progress')?.event ||
          t.events.find((e) => b.teams.some((x) => x.event === e.id))?.id ||
          t.events[0]?.id ||
          ''
      );
    })().catch((e) => {
      if (active) handle(e);
    });
    return () => {
      active = false;
    };
  }, [slug, preview, viewer, user?.id, isLoading, refresh]);
  const event = tour?.events.find((e) => e.id === id);
  const teams = board?.teams.filter((t) => t.event === id) || [];
  const matches = board?.matches.filter((m) => m.event === id) || [];
  const live = matches.filter((m) => m.status === 'in_progress');
  const done = matches.filter((m) => m.winner && !m.bye);
  const advance =
    event?.format === 'group_knockout' &&
    matches.length > 0 &&
    matches.every((m) => m.stage === 'group' && m.winner);
  const podium = event && board ? medals(board, event) : [];
  const underfilled =
    tour?.events.filter((e) => board?.teams.filter((t) => t.event === e.id).length === 1) || [];
  const unfinished =
    tour?.events.filter(
      (e) => board?.teams.some((t) => t.event === e.id) && !medals(board, e).length
    ) || [];
  const back = tour ? detailUrl(tour) : '/';
  const admin = preview ? back : '/admin/tournaments/' + encodeURIComponent(slug);
  const name = (team?: string) => teams.find((t) => t.id === team)?.name;
  useEffect(() => {
    setPlan(undefined);
    setSeeds({});
    setGroups(Math.min(event?.groupCount || 2, Math.max(1, Math.floor(teams.length / 2))));
    setConfirm(false);
    setResetOpen(false);
    setEditingScoreId(null);
    setCourt('');
    setSearch('');
  }, [id, event, teams.length]);
  useEffect(() => {
    if (!tour || busy || plan || board?.published) return;
    let active = true;
    async function sync() {
      const seq = ++revision.current;
      try {
        const data = await loadBoard(tour!);
        if (active && seq === revision.current) {
          setBoard(data);
          setOffline(false);
        }
      } catch {
        if (active && seq === revision.current) setOffline(true);
      }
    }
    const timer = setInterval(sync, viewer ? 4000 : 8000);
    window.addEventListener('storage', sync);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('storage', sync);
    };
  }, [tour, busy, viewer, plan, board?.published]);
  async function send(action: Action) {
    if (!tour || !event || busy || viewer) return;
    revision.current++;
    setBusy(true);
    setErr('');
    try {
      setBoard(await save(tour, event, action));
      setPlan(undefined);
      setConfirm(false);
    } catch (e) {
      handle(e);
      setPlan(undefined);
      try {
        setBoard(await loadBoard(tour));
      } catch {}
    } finally {
      setBusy(false);
    }
  }
  async function scheduleBatch(items: BatchScheduleItem[]) {
    if (!tour || busy || viewer) return;
    revision.current++;
    setBusy(true);
    setErr('');
    setNotice('');
    try {
      setBoard(await saveBatchSchedule(tour, items));
      setPlan(undefined);
      setNotice(
        en
          ? `Auto-scheduled ${items.length} matches across available courts.`
          : `Đã tự động chia giờ và sân cho ${items.length} trận.`
      );
    } catch (e) {
      handle(e);
      try {
        setBoard(await loadBoard(tour));
      } catch {}
    } finally {
      setBusy(false);
    }
  }
  function draw() {
    try {
      setErr('');
      setPlan(buildPlan(board!, event!, groups, seeds, advance));
    } catch (e) {
      handle(e);
    }
  }
  async function runReset(eventId?: string, unpairTiered = false) {
    if (!tour || busy || viewer || referee) return;
    revision.current++;
    setBusy(true);
    setErr('');
    setNotice('');
    try {
      const nextBoard = await resetCompetitionDraw(tour, { eventId, unpairTiered });
      setBoard(nextBoard);
      setPlan(undefined);
      setSeeds({});
      setConfirm(false);
      setResetOpen(false);
      setNotice(
        unpairTiered
          ? tr(
              'Đã reset toàn giải về trạng thái chờ ghép cặp & chia bảng chính thức. Toàn bộ VĐV đã duyệt vẫn được giữ nguyên.',
              'Reset the full tournament back to pre-pairing & pre-draw state. All approved athletes remain intact.'
            )
          : tr(
              'Đã xóa bảng đấu, lịch sân và điểm thử của nội dung đang chọn để sẵn sàng bốc thăm lại.',
              'Cleared the test draw, schedules, and scores for this event.'
            )
      );
    } catch (e) {
      handle(e);
    } finally {
      setBusy(false);
    }
  }
  function jumpToMatch(targetEventId: string, matchId: string) {
    if (flashTimer.current) {
      window.clearTimeout(flashTimer.current);
    }
    if (targetEventId !== id) {
      setId(targetEventId);
    }
    setCourt('');
    setFlashMatchId(matchId);
    window.setTimeout(() => {
      document.getElementById(`match-${matchId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 80);
    flashTimer.current = window.setTimeout(() => setFlashMatchId(null), 1900);
  }
  const fixture = (m: Match) => {
    const playing = m.status === 'in_progress';
    const labels = [name(m.a) || m.left || '—', name(m.b) || m.right || '—'];
    const config = rules(event!, m);
    const canScore =
      !viewer &&
      !plan &&
      !board?.published &&
      !m.bye &&
      Boolean(m.a && m.b) &&
      (!referee || assigned.includes(m.court || 0));
    const showDirectEditor = canScore && (m.status === 'ready' || editingScoreId === m.id);

    return (
      <article
        key={m.id}
        id={`match-${m.id}`}
        className={s.match}
        data-live={playing}
        data-flash={flashMatchId === m.id ? 'true' : undefined}
      >
        <div className={s.meta}>
          <span>
            #{m.number} · {m.label}
          </span>
          <strong>
            {m.bye
              ? tr('Miễn đấu', 'Bye')
              : playing
                ? tr('Trực tiếp', 'Live')
                : m.winner
                  ? tr('Kết thúc', 'Final')
                  : m.time
                    ? tr('Sân ', 'Court ') + m.court + ' · ' + formatVnDateTime(m.time)
                    : m.status === 'pending'
                      ? tr('Chờ kết quả', 'Pending')
                      : tr('Chưa xếp sân', 'Unscheduled')}
          </strong>
        </div>

        {showDirectEditor ? (
          <DirectScoreEditor
            match={m}
            teamAName={labels[0]}
            teamBName={labels[1]}
            config={config}
            busy={busy}
            en={en}
            allowClear={m.status !== 'ready' || m.games.length > 0}
            onCancel={m.status !== 'ready' ? () => setEditingScoreId(null) : undefined}
            onSave={async (games) => {
              await send({
                type: 'set_score',
                data: { id: m.id, version: m.version, games },
              });
              setEditingScoreId(null);
            }}
            extraActions={
              m.status === 'ready' && m.time ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => send({ type: 'start', data: { id: m.id, version: m.version } })}
                >
                  {tr('Chấm từng điểm (+1)', 'Live point (+1)')}
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            {labels.map((label, i) => (
              <div key={i} className={s.side} data-win={!!m.winner && m.winner === (i ? m.b : m.a)}>
                <span>{label}</span>
                {m.games.map((g, j) => (
                  <b key={j}>{i ? g.scoreB : g.scoreA}</b>
                ))}
                {playing && (
                  <>
                    <strong>{i ? m.pb : m.pa}</strong>
                    {canScore && (
                      <div className={s.pointBtns}>
                        <button
                          type="button"
                          className={s.undoBtn}
                          disabled={busy || (i ? m.pb : m.pa) === 0}
                          aria-label={tr('Trừ 1 điểm ', 'Undo point for ') + label}
                          onClick={() =>
                            send({
                              type: 'unpoint',
                              data: { id: m.id, version: m.version, side: i ? 'b' : 'a' },
                            })
                          }
                        >
                          -1
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={tr('Cộng điểm ', 'Point for ') + label}
                          onClick={() =>
                            send({
                              type: 'point',
                              data: { id: m.id, version: m.version, side: i ? 'b' : 'a' },
                            })
                          }
                        >
                          +1
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
            {playing && (
              <div className={s.liveFooter}>
                <p>
                  {tr('Sân ', 'Court ')}
                  {m.court} · {config.gamesPerMatch} {tr('ván', 'games')} × {config.pointsPerGame}{' '}
                  {tr('điểm', 'points')}
                </p>
                {canScore && (
                  <div className={s.pointBtns}>
                    {m.pa === 0 && m.pb === 0 && (
                      <button
                        type="button"
                        className={s.undoStageBtn}
                        disabled={busy}
                        onClick={() =>
                          void send({ type: 'undo_game', data: { id: m.id, version: m.version } })
                        }
                      >
                        {m.games.length === 0
                          ? tr('Thu hồi Bắt đầu', 'Revert Start')
                          : tr('Hoàn tác điểm chốt ván', 'Undo game-deciding point')}
                      </button>
                    )}
                    <button
                      type="button"
                      className={s.undoStageBtn}
                      disabled={busy}
                      onClick={() => setEditingScoreId(m.id)}
                    >
                      {tr('Nhập tỷ số kết thúc', 'Enter final score')}
                    </button>
                  </div>
                )}
              </div>
            )}
            {canScore && Boolean(m.winner) && (
              <div className={s.matchEditBar}>
                <button
                  type="button"
                  className={s.undoStageBtn}
                  disabled={busy}
                  onClick={() => setEditingScoreId(m.id)}
                >
                  {tr('Sửa tỷ số', 'Edit score')}
                </button>
              </div>
            )}
          </>
        )}

        {!viewer && !referee && !plan && m.status === 'ready' && (
          <details className={s.scheduleFold} open={!m.time}>
            <summary>
              {m.time
                ? tr('Đổi sân / giờ thi đấu', 'Change court / time')
                : tr('Xếp sân & giờ thi đấu', 'Assign court & time')}
            </summary>
            <form
              key={m.version}
              className={s.schedule}
              onSubmit={(ev) => {
                ev.preventDefault();
                const data = new FormData(ev.currentTarget);
                const time = new Date(String(data.get('date')) + '+07:00').toISOString();
                void send({
                  type: 'schedule',
                  data: {
                    id: m.id,
                    version: m.version,
                    time,
                    court: Number(data.get('court')),
                    minutes: Number(data.get('minutes')),
                  },
                });
              }}
            >
              <label>
                {tr('Sân', 'Court')}
                <input
                  type="number"
                  min={1}
                  max={tour?.courtsCount || 4}
                  name="court"
                  defaultValue={m.court || 1}
                  required
                />
              </label>
              <label>
                {tr('Giờ Việt Nam', 'Vietnam time')}
                <input
                  name="date"
                  type="datetime-local"
                  min={tour?.startDate + 'T00:00'}
                  max={tour?.endDate + 'T23:59'}
                  defaultValue={m.time ? localTime(m.time) : tour?.startDate + 'T08:00'}
                  required
                />
              </label>
              <label>
                {tr('Phút', 'Min')}
                <input
                  name="minutes"
                  type="number"
                  min={5}
                  max={240}
                  defaultValue={m.minutes}
                  required
                />
              </label>
              <button disabled={busy}>{tr('Lưu lịch', 'Schedule')}</button>
            </form>
          </details>
        )}
      </article>
    );
  };
  return (
    <PublicLayout onLive={() => router.push(back + '/results')} hasLive={!!live.length}>
      <main className={s.page}>
        <div className={base.wrap}>
          <div className={s.tools}>
            <Link href={back}>
              <ArrowLeft />
              {tr('Chi tiết giải', 'Event details')}
            </Link>
            {!viewer && !referee && (
              <>
                <Link href={admin + '/registrations'}>{tr('Đăng ký', 'Entries')}</Link>
                <Link href={back + '/results?event=' + id}>
                  {tr('Trang công khai', 'Public view')}
                  <ChevronRight />
                </Link>
              </>
            )}
            <button disabled={busy} onClick={() => reload((x) => x + 1)}>
              <RotateCw />
              {tr('Làm mới', 'Refresh')}
            </button>
          </div>
          {offline && board && (
            <p role="status" className={s.warning}>
              {tr('Mất kết nối. Đang thử lại…', 'Offline. Retrying…')}
            </p>
          )}
          {notice && (
            <div role="status" className={s.noticeBar}>
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice('')}>
                {tr('Đóng', 'Dismiss')}
              </button>
            </div>
          )}
          {err && (
            <div role="alert" className={s.warning}>
              {err}
              <button onClick={() => setErr('')}>{tr('Đóng', 'Dismiss')}</button>
            </div>
          )}
          {(!tour || !board) && !err && (
            <p role="status">{tr('Đang tải giải đấu…', 'Loading tournament…')}</p>
          )}
          {tour && board && (
            <>
              <header className={s.hero}>
                <div>
                  <small>
                    {preview ? tr('BẢN THỬ · CHỈ LƯU TRÊN MÁY', 'LOCAL PREVIEW') : tour.nameVi}
                  </small>
                  <h1>
                    {viewer
                      ? tour.nameVi
                      : dispatch
                        ? tr('Điều hành sân', 'Court control')
                        : tr('Bốc thăm & thi đấu', 'Draw & competition')}
                  </h1>
                  <p>
                    {viewer
                      ? tr('Lịch thi đấu, tỷ số và bảng xếp hạng', 'Fixtures, scores and standings')
                      : tour.nameVi}
                  </p>
                </div>
                <div className={s.counts}>
                  <span>
                    <UsersRound />
                    {teams.length} {tr('đội', 'entries')}
                  </span>
                  <span>
                    <Radio />
                    {live.length} {tr('đang đấu', 'live')}
                  </span>
                  <span>
                    <Check />
                    {done.length} {tr('đã xong', 'finished')}
                  </span>
                </div>
              </header>
              {referee && (
                <p>
                  {tr('Trọng tài sân ', 'Referee on court ')}
                  {assigned.join(', ')}
                </p>
              )}
              {!viewer && !referee && !board.published && (
                <CourtRefereePanel tour={tour} activeEventId={id} preview={preview} en={en} />
              )}
              <nav className={s.tabs}>
                {tour.events.map((e) => (
                  <button
                    key={e.id}
                    aria-pressed={e.id === id}
                    onClick={() => {
                      setId(e.id);
                      setErr('');
                    }}
                  >
                    {en ? e.nameEn : e.nameVi}{' '}
                    <b>{board.teams.filter((t) => t.event === e.id).length}</b>
                  </button>
                ))}
              </nav>
              {event && (
                <>
                  {!viewer && !referee && !matches.length && (
                    <section className={s.panel}>
                      <div className={s.tools}>
                        <h2>{tr('Danh sách chính thức', 'Confirmed entries')}</h2>
                        {!preview && (
                          <Link
                            className={base.outline}
                            href={admin + '/registrations?add=1&event=' + encodeURIComponent(id)}
                          >
                            {tr('+ Thêm VĐV / Đội', '+ Add players')}
                          </Link>
                        )}
                        {isDoublesEvent(event.eventType) && (
                          <Link
                            className={base.outline}
                            href={
                              (preview ? '/preview/' + encodeURIComponent(slug) : admin) +
                              '/registrations?tab=pairing&event=' +
                              encodeURIComponent(id)
                            }
                          >
                            {tr('Chia trình & Ghép cặp', 'Tiered pairing draw')}
                          </Link>
                        )}
                        <input
                          type="search"
                          value={search}
                          placeholder={tr('Tìm đội, CLB', 'Team, club')}
                          onChange={(e) => setSearch(e.target.value)}
                        />
                      </div>
                      {underfilled.length > 0 && (
                        <p role="status">
                          {tr(
                            'Cần thêm đội trước khi đóng đăng ký ở nội dung ',
                            'More entries needed before closing registration for '
                          )}
                          {underfilled.map((e) => (en ? e.nameEn : e.nameVi)).join(', ')}
                        </p>
                      )}
                      {!teams.length && (
                        <p>
                          {isTieredPairingEvent(event)
                            ? tr(
                                'Nội dung này dùng hình thức chia trình ghép cặp và chưa chốt danh sách đôi. Mở mục Chia trình & Ghép cặp để phân giỏ và bốc thăm ghép đôi trước khi xếp bảng.',
                                'This tiered pairing event has no committed pairs yet. Open Tiered pairing draw to assign tiers and draw pairs first.'
                              )
                            : tr('Chưa có VĐV được duyệt.', 'No confirmed players.')}
                        </p>
                      )}
                      <div className={s.roster}>
                        {teams
                          .filter((t) =>
                            (t.name + ' ' + (t.club || ''))
                              .toLowerCase()
                              .includes(search.trim().toLowerCase())
                          )
                          .map((t) => (
                            <label key={t.id}>
                              <span>
                                {t.name}
                                <small>{t.club || '—'}</small>
                              </span>
                              <select
                                disabled={!!plan}
                                aria-label={tr('Hạt giống ', 'Seed ') + t.name}
                                value={seeds[t.id] || 0}
                                onChange={(e) =>
                                  setSeeds({ ...seeds, [t.id]: Number(e.target.value) })
                                }
                              >
                                <option value={0}>{tr('Không xếp', 'Unseeded')}</option>
                                {teams.map((_, i) => (
                                  <option key={i} value={i + 1}>
                                    {tr('Hạt giống ', 'Seed ')}
                                    {i + 1}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ))}
                      </div>
                    </section>
                  )}
                  {!viewer && !referee && !board.published && (!matches.length || advance) && (
                    <section className={s.panel}>
                      <div className={s.tools}>
                        <h2>
                          <Shuffle />
                          {advance || event.format === 'knockout'
                            ? tr('Loại trực tiếp', 'Knockout')
                            : event.format === 'round_robin'
                              ? tr('Vòng tròn', 'Round robin')
                              : tr('Vòng bảng → Loại trực tiếp', 'Groups → Knockout')}
                        </h2>
                        {!advance && event.format === 'group_knockout' && (
                          <label>
                            {tr('Số bảng ', 'Groups ')}
                            <input
                              disabled={!!plan}
                              type="number"
                              min={1}
                              max={Math.floor(teams.length / 2)}
                              value={groups}
                              onChange={(e) => setGroups(Number(e.target.value))}
                            />
                          </label>
                        )}
                        {plan && (
                          <button onClick={() => setPlan(undefined)} disabled={busy}>
                            {tr('Hủy bản nháp', 'Discard')}
                          </button>
                        )}
                        <button
                          className={s.green}
                          disabled={busy || teams.length < 2}
                          onClick={draw}
                        >
                          {plan
                            ? tr('Bốc lại', 'Redraw')
                            : advance
                              ? tr('Xếp nhánh từ kết quả bảng', 'Advance qualifiers')
                              : tr('Bốc thăm thử', 'Preview draw')}
                        </button>
                      </div>
                      {plan && (
                        <>
                          <p>
                            {tr(
                              'Kiểm tra các cặp đấu bên dưới. Sau khi công bố, giải sẽ đóng đăng ký và khóa sơ đồ.',
                              'Review the pairings below. Publishing closes registration and locks the draw.'
                            )}
                          </p>
                          <button
                            className={s.green}
                            disabled={busy || (!advance && underfilled.length > 0)}
                            onClick={() => send({ type: advance ? 'advance' : 'draw', data: plan })}
                          >
                            {tr('Công bố sơ đồ', 'Publish draw')}
                          </button>
                        </>
                      )}
                    </section>
                  )}
                  {podium.length > 0 && (
                    <section className={s.panel}>
                      <h2>
                        <Trophy />
                        {board.published
                          ? tr('Kết quả chính thức', 'Official results')
                          : tr('Kết quả tạm thời', 'Provisional results')}
                      </h2>
                      {podium.map((x) => (
                        <div className={s.place} key={x.id}>
                          <b>{['', '01', '02', '03'][x.place]}</b>
                          {name(x.id)}
                        </div>
                      ))}
                      <p>
                        {done.length} {tr('trận', 'matches')} ·{' '}
                        {done.reduce((n, m) => n + m.games.length, 0)} {tr('ván', 'games')} ·{' '}
                        {done.flatMap((m) => m.games).reduce((n, g) => n + g.scoreA + g.scoreB, 0)}{' '}
                        {tr('điểm', 'points')}
                      </p>
                      {!viewer &&
                        !referee &&
                        !board.published &&
                        (unfinished.length ? (
                          <p>
                            {tr('Còn nội dung chưa xong', 'Still to complete')} ·{' '}
                            {unfinished.map((e) => e.nameVi).join(', ')}
                          </p>
                        ) : confirm ? (
                          <div className={s.tools}>
                            <strong>
                              {tr('Khóa kết quả toàn giải?', 'Lock the entire tournament?')}
                            </strong>
                            <button onClick={() => setConfirm(false)}>{tr('Hủy', 'Cancel')}</button>
                            <button
                              className={s.green}
                              disabled={busy}
                              onClick={() =>
                                send({
                                  type: 'publish',
                                  data: { medals: tour.events.flatMap((e) => medals(board, e)) },
                                })
                              }
                            >
                              {tr('Xác nhận công bố', 'Confirm publication')}
                            </button>
                          </div>
                        ) : (
                          <button
                            disabled={busy}
                            className={s.green}
                            onClick={() => setConfirm(true)}
                          >
                            {tr('Công bố kết quả giải', 'Publish results')}
                          </button>
                        ))}
                    </section>
                  )}
                  {!viewer &&
                    !referee &&
                    !board.published &&
                    !plan &&
                    board.matches.some((m) => m.status === 'ready' && !m.bye && m.a && m.b) && (
                      <AutoSchedulePanel
                        tour={tour}
                        board={board}
                        currentEvent={event}
                        en={en}
                        busy={busy}
                        onApply={scheduleBatch}
                      />
                    )}
                  {!plan && (
                    <ScheduleMatrixView
                      tour={tour}
                      board={board}
                      currentEventId={event.id}
                      en={en}
                      onSelectMatch={jumpToMatch}
                    />
                  )}
                  {(plan ? plan.matches : matches).length > 0 && (
                    <EventDiagramView
                      event={event}
                      teams={plan ? plan.entries : teams}
                      matches={plan ? plan.matches : matches}
                      isDraftPlan={Boolean(plan)}
                      en={en}
                      onSelectMatch={(matchId) => jumpToMatch(event.id, matchId)}
                    />
                  )}
                  <div className={s.layout}>
                    <section>
                      <div className={s.tools}>
                        <h2>
                          <CalendarDays />
                          {plan
                            ? tr('Sơ đồ dự kiến', 'Draw preview')
                            : tr('Lịch & tỷ số', 'Fixtures & scores')}
                        </h2>
                        {!plan && (
                          <select
                            aria-label={tr('Lọc sân', 'Filter courts')}
                            value={court}
                            onChange={(e) => setCourt(e.target.value)}
                          >
                            <option value="">{tr('Tất cả sân', 'All courts')}</option>
                            {Array.from({ length: tour.courtsCount || 4 }, (_, i) => (
                              <option key={i} value={i + 1}>
                                {tr('Sân ', 'Court ')}
                                {i + 1}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      {plan ? (
                        plan.matches.map(fixture)
                      ) : matches.length ? (
                        matches
                          .filter((m) => !court || m.court === Number(court))
                          .sort(
                            (a, b) =>
                              Number(b.status === 'in_progress') -
                                Number(a.status === 'in_progress') ||
                              Number(!!a.winner) - Number(!!b.winner) ||
                              (a.time || 'z').localeCompare(b.time || 'z') ||
                              a.number - b.number
                          )
                          .map(fixture)
                      ) : (
                        <p>{tr('Chưa công bố lịch thi đấu.', 'No fixtures published yet.')}</p>
                      )}
                    </section>
                    <aside>
                      {tables(board, id).map(({ group, rows }) => (
                        <section className={s.panel} key={group}>
                          <h2>
                            {tr('Bảng ', 'Group ')}
                            {group}
                          </h2>
                          <table>
                            <thead>
                              <tr>
                                <th>{tr('Đội', 'Team')}</th>
                                <th>{tr('Trận', 'P')}</th>
                                <th>{tr('Thắng', 'W')}</th>
                                <th>+/-</th>
                              </tr>
                            </thead>
                            <tbody>
                              {rows.map((r) => (
                                <tr key={r.entryId}>
                                  <td>
                                    {r.rank}. {r.entryName}
                                  </td>
                                  <td>{r.matchesPlayed}</td>
                                  <td>{r.matchesWon}</td>
                                  <td>{r.pointDifference}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </section>
                      ))}
                      <section className={s.panel}>
                        <h2>{tr('Thành tích', 'Performance')}</h2>
                        {teams.map((t) => {
                          const played = done.filter((m) => m.a === t.id || m.b === t.id);
                          return (
                            <div key={t.id} className={s.place}>
                              <span>
                                {t.seed ? '#' + t.seed + ' · ' : ''}
                                {t.name}
                              </span>
                              <strong>
                                {played.filter((m) => m.winner === t.id).length}/{played.length}
                              </strong>
                            </div>
                          );
                        })}
                        <small>{tr('Số trận thắng / số trận đã chơi', 'Wins / played')}</small>
                      </section>
                    </aside>
                  </div>
                  {!viewer &&
                    !referee &&
                    !board.published &&
                    (board.matches.length > 0 ||
                      board.teams.some((tm) =>
                        tour.events.some((ev) => ev.id === tm.event && isTieredPairingEvent(ev))
                      )) && (
                      <section className={s.resetWrap}>
                        {!resetOpen ? (
                          <button
                            type="button"
                            className={s.resetTrigger}
                            disabled={busy}
                            onClick={() => setResetOpen(true)}
                          >
                            <RotateCcw />
                            {tr('Đặt lại bốc thăm / chạy thử', 'Reset test draw & scores')}
                          </button>
                        ) : (
                          <div
                            className={s.resetPanel}
                            role="region"
                            aria-label={tr('Đặt lại chạy thử', 'Reset test run')}
                          >
                            <p>
                              {tr(
                                'Xóa bảng đấu, lịch sân và điểm chạy thử để chờ bốc thăm chính thức. Toàn bộ danh sách VĐV đã duyệt, bậc trình/giới tính và phân công trọng tài sân vẫn được giữ nguyên.',
                                'Clears test groups, schedules, and scores so you can wait for the official draw. Approved athletes, tiers/genders, and court referee assignments stay intact.'
                              )}
                            </p>
                            <div className={s.resetActions}>
                              {matches.length > 0 && (
                                <button
                                  type="button"
                                  className={s.resetSecondary}
                                  disabled={busy}
                                  onClick={() => void runReset(event.id, false)}
                                >
                                  {tr(
                                    `Xóa bảng & điểm thử nội dung này (${event.nameVi})`,
                                    `Reset this event draw (${event.nameEn})`
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                className={s.resetDanger}
                                disabled={busy}
                                onClick={() => void runReset(undefined, true)}
                              >
                                {tr(
                                  'Reset toàn giải về trước lúc ghép cặp & chia bảng',
                                  'Reset entire tournament before pairing & draw'
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setResetOpen(false)}
                              >
                                {tr('Hủy', 'Cancel')}
                              </button>
                            </div>
                          </div>
                        )}
                      </section>
                    )}
                </>
              )}
            </>
          )}
        </div>
      </main>
    </PublicLayout>
  );
}
