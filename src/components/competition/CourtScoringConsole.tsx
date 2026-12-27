'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowLeftRight,
  CalendarClock,
  CheckCircle2,
  KeyRound,
  ListChecks,
  LogOut,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Undo2,
  Users,
} from 'lucide-react';
import { PublicLayout } from '@/components/home/PublicLayout';
import { isDoublesEvent } from '@/components/organizer/manualEntries';
import { SCORING_PRESETS, validateGameScore } from '@/engine';
import { useLanguage } from '@/i18n';
import {
  clearCourtPinSession,
  getCourtPinSession,
  saveCourtPinSession,
} from '@/lib/courtPinSession';
import { formatVnDateTime } from '@/lib/vnDateTime';
import { rules, type Action, type Match } from './engine';
import DirectScoreEditor from './DirectScoreEditor';
import {
  advanceServiceOnPoint,
  clearMatchServiceState,
  configureGameService,
  createInitialServiceState,
  deriveCourtView,
  extractPairNames,
  loadMatchServiceState,
  revertServiceOnUndo,
  saveMatchServiceState,
  swapTeamBoxes,
  switchServingSide,
  toggleFlippedEnds,
  type CourtCellView,
  type MatchServiceState,
  type PlayerIdx,
  type Side,
} from './serviceTracker';
import { loadCourtConsoleData, mutateCourtMatchScore, type CourtConsolePayload } from './store';
import base from '@/components/home/home.module.css';
import s from './courtScoring.module.css';

const CONSOLE_ERRORS: Record<string, { vi: string; en: string }> = {
  PIN_REQUIRED: {
    vi: 'Mã PIN không đúng hoặc sân chưa được cấp PIN. Vui lòng kiểm tra lại với Ban Tổ Chức.',
    en: 'Incorrect PIN or this court does not have an active PIN yet.',
  },
  INVALID_PIN: {
    vi: 'Mã PIN sân không chính xác. Vui lòng nhập lại.',
    en: 'Incorrect court PIN. Please try again.',
  },
  INVALID_SCORE: {
    vi: 'Tỷ số không hợp lệ với luật tính điểm của vòng đấu này.',
    en: 'Invalid score for this stage scoring rules.',
  },
  INVALID_PIN_FORMAT: {
    vi: 'Mã PIN sân phải gồm từ 4 đến 6 chữ số.',
    en: 'Court PIN must be 4 to 6 digits.',
  },
  FORBIDDEN: {
    vi: 'Phiên chấm điểm sân không còn hiệu lực. Vui lòng nhập lại mã PIN sân.',
    en: 'Your court session is no longer valid. Please re-enter the PIN.',
  },
  NOT_FOUND: {
    vi: 'Không tìm thấy giải đấu này.',
    en: 'Tournament not found.',
  },
  INVALID_SCHEDULE: {
    vi: 'Số sân không tồn tại trong cấu hình giải đấu.',
    en: 'Court number is outside the configured court count.',
  },
  VERSION_CONFLICT: {
    vi: 'Trận đấu vừa được cập nhật từ thiết bị khác. Hệ thống đã tải lại tỷ số mới nhất.',
    en: 'Match was updated from another device. Latest score reloaded.',
  },
  CONFLICT: {
    vi: 'Đang có trận khác thi đấu trên sân này hoặc VĐV đang đánh ở sân bên cạnh.',
    en: 'Another match is active on this court or a player is currently on another court.',
  },
  INVALID_UNDO: {
    vi: 'Không còn điểm hoặc ván nào để hoàn tác ở trạng thái hiện tại.',
    en: 'Nothing left to undo at the current score state.',
  },
  NEXT_MATCH_STARTED: {
    vi: 'Trận ở vòng tiếp theo đã bắt đầu nên không thể mở lại trận này.',
    en: 'The next round match has already started, so this match cannot be reopened.',
  },
  NEXT_STAGE_LOCKED: {
    vi: 'Vòng loại trực tiếp đã bốc thăm nên không thể mở lại trận vòng bảng.',
    en: 'Knockout stage has already been drawn, so group matches are locked.',
  },
  LOCKED: {
    vi: 'Giải đấu đã khóa hoặc đã công bố kết quả chính thức.',
    en: 'Tournament results are locked.',
  },
};

export default function CourtScoringConsole({ preview = false }: { preview?: boolean }) {
  const params = useParams<{ slug: string; courtNumber: string }>();
  const router = useRouter();
  const en = useLanguage().locale === 'en';
  const tr = useCallback((vi: string, eng: string) => (en ? eng : vi), [en]);

  const slug = decodeURIComponent(params.slug || '');
  const courtNumber = Number(params.courtNumber || 0);
  const validCourtParam = Number.isInteger(courtNumber) && courtNumber >= 1;

  const [activePin, setActivePin] = useState<string | null>(() =>
    validCourtParam && typeof window !== 'undefined'
      ? getCourtPinSession(slug, courtNumber)?.pin || null
      : null
  );
  const [pinInput, setPinInput] = useState('');
  const [needsPin, setNeedsPin] = useState(false);
  const [payload, setPayload] = useState<CourtConsolePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [offline, setOffline] = useState(false);
  const [reopenConfirmId, setReopenConfirmId] = useState<string | null>(null);
  const [showQueueOverlay, setShowQueueOverlay] = useState(false);
  const [directScoreMatchId, setDirectScoreMatchId] = useState<string | null>(null);
  const [serviceState, setServiceState] = useState<MatchServiceState | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftServingSide, setDraftServingSide] = useState<Side>('a');
  const [draftServerIdx, setDraftServerIdx] = useState<PlayerIdx>(0);
  const [draftReceiverIdx, setDraftReceiverIdx] = useState<PlayerIdx>(0);
  const revision = useRef(0);

  const mapError = useCallback(
    (ex: unknown): string => {
      const code = ex instanceof Error ? ex.message : '';
      const mapped = CONSOLE_ERRORS[code];
      if (mapped) return en ? mapped.en : mapped.vi;
      return tr(
        'Không thể tải hoặc lưu dữ liệu sân. Vui lòng thử lại.',
        'Unable to load or update court data. Please try again.'
      );
    },
    [en, tr]
  );

  const loadBoardData = useCallback(
    async (pinToUse: string | null, silent = false) => {
      if (!validCourtParam) {
        setErr(tr('Đường dẫn số sân không hợp lệ.', 'Invalid court number in URL.'));
        setLoading(false);
        return;
      }
      if (!silent) {
        setLoading(true);
      }
      const seq = ++revision.current;
      try {
        const data = await loadCourtConsoleData(slug, courtNumber, pinToUse, preview);
        if (seq !== revision.current) return;
        setPayload(data);
        setNeedsPin(false);
        setOffline(false);
        setErr('');
      } catch (ex) {
        if (seq !== revision.current) return;
        const code = ex instanceof Error ? ex.message : '';
        if (code === 'PIN_REQUIRED' || code === 'INVALID_PIN' || code === 'FORBIDDEN') {
          clearCourtPinSession(slug, courtNumber);
          setActivePin(null);
          setPayload(null);
          setNeedsPin(true);
          if (silent) {
            setErr(
              tr(
                'Mã PIN sân đã thay đổi hoặc bị gỡ. Vui lòng nhập mã PIN mới.',
                'Court PIN was updated or removed. Enter the new PIN.'
              )
            );
          } else if (pinToUse) {
            setErr(mapError(ex));
          } else {
            setErr('');
          }
        } else if (silent && payload) {
          setOffline(true);
        } else {
          setErr(mapError(ex));
        }
      } finally {
        if (seq === revision.current) {
          setLoading(false);
        }
      }
    },
    [courtNumber, mapError, payload, preview, slug, tr, validCourtParam]
  );

  useEffect(() => {
    const cached =
      validCourtParam && typeof window !== 'undefined'
        ? getCourtPinSession(slug, courtNumber)?.pin || null
        : null;
    setActivePin(cached);
    setPayload(null);
    setNeedsPin(false);
    setReopenConfirmId(null);
    setShowQueueOverlay(false);
    void loadBoardData(cached, false);
    // Intentional trigger on route param changes only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, courtNumber, preview, validCourtParam]);

  useEffect(() => {
    if (!payload || needsPin || busy || payload.board.published) return;
    const timer = window.setInterval(() => {
      void loadBoardData(activePin, true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [activePin, busy, loadBoardData, needsPin, payload]);

  const eventMap = useMemo(
    () => new Map((payload?.tour.events || []).map((ev) => [ev.id, ev])),
    [payload]
  );
  const teamMap = useMemo(
    () => new Map((payload?.board.teams || []).map((tm) => [tm.id, tm])),
    [payload]
  );

  const courtMatches = useMemo(
    () =>
      (payload?.board.matches || []).filter(
        (m) => m.court === courtNumber && !m.bye && Boolean(m.a && m.b)
      ),
    [courtNumber, payload]
  );

  const liveMatches = useMemo(
    () =>
      courtMatches.filter((m) => m.status === 'in_progress').sort((a, b) => a.number - b.number),
    [courtMatches]
  );

  const readyMatches = useMemo(
    () =>
      courtMatches
        .filter((m) => m.status === 'ready')
        .sort((a, b) => (a.time || 'z').localeCompare(b.time || 'z') || a.number - b.number),
    [courtMatches]
  );

  const completedMatches = useMemo(
    () =>
      courtMatches
        .filter((m) => m.status === 'completed' && m.winner)
        .sort((a, b) => b.number - a.number),
    [courtMatches]
  );

  const activeLiveMatch = liveMatches[0] ?? null;

  useEffect(() => {
    if (!activeLiveMatch) {
      setServiceState(null);
      setPickerOpen(false);
      setShowQueueOverlay(false);
      return;
    }
    const ev = eventMap.get(activeLiveMatch.event);
    const isDoubles = isDoublesEvent(ev?.eventType);
    const loaded = loadMatchServiceState(activeLiveMatch.id, isDoubles);
    setServiceState(loaded);

    const needsSetup = loaded.configuredGameIndex !== activeLiveMatch.games.length;
    setPickerOpen(needsSetup);
    setDraftServingSide(loaded.servingSide);
    const serveScore = loaded.servingSide === 'a' ? activeLiveMatch.pa : activeLiveMatch.pb;
    const activeBox = serveScore % 2 === 0 ? 'right' : 'left';
    if (isDoubles) {
      const sIdx =
        loaded.servingSide === 'a'
          ? activeBox === 'right'
            ? loaded.rightA
            : loaded.leftA
          : activeBox === 'right'
            ? loaded.rightB
            : loaded.leftB;
      const rIdx =
        loaded.servingSide === 'a'
          ? activeBox === 'right'
            ? loaded.rightB
            : loaded.leftB
          : activeBox === 'right'
            ? loaded.rightA
            : loaded.leftA;
      setDraftServerIdx(sIdx);
      setDraftReceiverIdx(rIdx);
    } else {
      setDraftServerIdx(0);
      setDraftReceiverIdx(0);
    }
  }, [activeLiveMatch?.id, activeLiveMatch?.games.length, eventMap]);

  async function handleUnlockWithPin(ev: FormEvent) {
    ev.preventDefault();
    const cleanPin = pinInput.trim();
    if (!/^[0-9]{4,6}$/.test(cleanPin)) {
      setErr(tr('Mã PIN sân phải gồm từ 4 đến 6 chữ số.', 'PIN must be 4 to 6 digits.'));
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const data = await loadCourtConsoleData(slug, courtNumber, cleanPin, preview);
      saveCourtPinSession({
        tournamentId: data.tour.id,
        tournamentSlug: data.tour.slug,
        tournamentName: data.tour.nameVi,
        courtNumber,
        courtsCount: data.tour.courtsCount,
        pin: cleanPin,
        refereeName: data.refereeName,
      });
      setActivePin(cleanPin);
      setPinInput('');
      setPayload(data);
      setNeedsPin(false);
      setOffline(false);
    } catch (ex) {
      clearCourtPinSession(slug, courtNumber);
      setErr(mapError(ex));
    } finally {
      setBusy(false);
    }
  }

  function updateService(updater: (prev: MatchServiceState) => MatchServiceState) {
    setServiceState((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      saveMatchServiceState(next);
      return next;
    });
  }

  async function mutateScore(
    m: Match,
    action: Extract<Action, { type: 'start' | 'point' | 'unpoint' | 'undo_game' | 'set_score' }>
  ) {
    if (!payload || busy || payload.board.published) return;
    const ev = payload.tour.events.find((x) => x.id === m.event);
    if (!ev) return;

    const isDoubles = isDoublesEvent(ev.eventType);
    const cfg = rules(ev, m);
    revision.current += 1;
    setBusy(true);
    setErr('');
    setNotice('');
    setReopenConfirmId(null);

    try {
      const nextBoard = await mutateCourtMatchScore({
        tour: payload.tour,
        event: ev,
        action,
        courtNumber,
        pin: activePin,
        preview,
      });
      setPayload((prev) => (prev ? { ...prev, board: nextBoard } : prev));
      setOffline(false);

      if (action.type === 'start') {
        setDirectScoreMatchId(null);
        setShowQueueOverlay(false);
      } else if (action.type === 'set_score') {
        setDirectScoreMatchId(null);
        clearMatchServiceState(m.id);
        setServiceState(null);
        setShowQueueOverlay(false);
      } else if (action.type === 'point') {
        const nextPa = action.data.side === 'a' ? m.pa + 1 : m.pa;
        const nextPb = action.data.side === 'b' ? m.pb + 1 : m.pb;
        const didGameEnd = Boolean(validateGameScore(nextPa, nextPb, cfg).winner);
        const updatedMatch = nextBoard.matches.find((item) => item.id === m.id);
        const baseSvc =
          serviceState && serviceState.matchId === m.id
            ? serviceState
            : loadMatchServiceState(m.id, isDoubles);
        const nextSvc = advanceServiceOnPoint(baseSvc, {
          winnerSide: action.data.side,
          prevPa: m.pa,
          prevPb: m.pb,
          prevGamesCount: m.games.length,
          didGameEnd,
        });
        saveMatchServiceState(nextSvc);
        setServiceState(nextSvc);
        if (updatedMatch?.status !== 'in_progress') {
          setShowQueueOverlay(false);
        }
      } else if (action.type === 'unpoint') {
        const baseSvc =
          serviceState && serviceState.matchId === m.id
            ? serviceState
            : loadMatchServiceState(m.id, isDoubles);
        const reverted = revertServiceOnUndo(baseSvc);
        saveMatchServiceState(reverted);
        setServiceState(reverted);
      } else if (action.type === 'undo_game') {
        if (m.games.length === 0 && m.pa === 0 && m.pb === 0) {
          clearMatchServiceState(m.id);
          setServiceState(null);
          setShowQueueOverlay(false);
        } else {
          const baseSvc =
            serviceState && serviceState.matchId === m.id
              ? serviceState
              : loadMatchServiceState(m.id, isDoubles);
          const reverted = revertServiceOnUndo(baseSvc);
          saveMatchServiceState(reverted);
          setServiceState(reverted);
          setShowQueueOverlay(false);
        }
      }
    } catch (ex) {
      const code = ex instanceof Error ? ex.message : '';
      if (code === 'FORBIDDEN' || code === 'PIN_REQUIRED') {
        clearCourtPinSession(slug, courtNumber);
        setActivePin(null);
        setPayload(null);
        setNeedsPin(true);
      } else {
        try {
          const refreshed = await loadCourtConsoleData(slug, courtNumber, activePin, preview);
          setPayload(refreshed);
        } catch {
          // Keep current state on transient reload failure
        }
      }
      setErr(mapError(ex));
    } finally {
      setBusy(false);
    }
  }

  function handleExitPin() {
    clearCourtPinSession(slug, courtNumber);
    setActivePin(null);
    setShowQueueOverlay(false);
    if (preview) {
      setPayload(null);
      setNeedsPin(true);
      return;
    }
    router.push(
      `/login?tab=referee&slug=${encodeURIComponent(slug)}&court=${encodeURIComponent(
        String(courtNumber)
      )}`
    );
  }

  const backHref = preview
    ? `/preview/${encodeURIComponent(slug)}`
    : `/tournaments/${encodeURIComponent(slug)}`;

  const renderMatchHeader = (m: Match, badgeText: string, live = false) => {
    const ev = eventMap.get(m.event);
    return (
      <div className={s.matchHead}>
        <div className={s.matchTags}>
          <span className={s.eventTag}>{ev ? (en ? ev.nameEn : ev.nameVi) : ''}</span>
          <span className={s.matchMetaText}>
            {tr('Trận', 'Match')} #{m.number} · {m.label}
          </span>
        </div>
        <div className={s.matchRightMeta}>
          {m.time && (
            <span className={s.timeText}>
              <CalendarClock />
              {formatVnDateTime(m.time)}
            </span>
          )}
          <span className={s.statusBadge} data-live={live ? 'true' : undefined}>
            {badgeText}
          </span>
        </div>
      </div>
    );
  };

  const renderCourtCell = (cell: CourtCellView) => {
    const isEmpty = !cell.playerName;
    const roleLabel =
      cell.role === 'server'
        ? tr('GIAO CẦU', 'SERVING')
        : cell.role === 'receiver'
          ? tr('NHẬN CẦU', 'RECEIVING')
          : '';
    return (
      <div
        className={s.courtCell}
        data-box={cell.box}
        data-role={cell.role}
        data-empty={isEmpty ? 'true' : undefined}
      >
        <div className={s.cellTopLine}>
          <span className={s.cellBoxTag}>{en ? cell.boxLabelEn : cell.boxLabelVi}</span>
          {roleLabel && (
            <span className={s.cellRoleTag} data-role={cell.role}>
              {roleLabel}
            </span>
          )}
        </div>
        <strong className={s.cellPlayerName}>{cell.playerName || '—'}</strong>
      </div>
    );
  };

  const dedicatedLiveMode = Boolean(payload && activeLiveMatch && !showQueueOverlay);

  if (dedicatedLiveMode && payload && activeLiveMatch) {
    const m = activeLiveMatch;
    const ev = eventMap.get(m.event);
    const isDoubles = isDoublesEvent(ev?.eventType);
    const teamA = m.a ? teamMap.get(m.a) : undefined;
    const teamB = m.b ? teamMap.get(m.b) : undefined;
    const namesA = extractPairNames(teamA?.name || m.left || 'Đội A', teamA?.memberNames);
    const namesB = extractPairNames(teamB?.name || m.right || 'Đội B', teamB?.memberNames);
    const cfg = ev ? rules(ev, m) : SCORING_PRESETS.bwf_standard_21_30;
    const setsA = m.games.filter((g) => g.scoreA > g.scoreB).length;
    const setsB = m.games.length - setsA;

    const currentSvc =
      serviceState && serviceState.matchId === m.id
        ? serviceState
        : createInitialServiceState(m.id, isDoubles);
    const view = deriveCourtView(currentSvc, m.pa, m.pb, namesA, namesB);
    const topTeamName = view.topSide === 'a' ? teamA?.name || 'Đội 1' : teamB?.name || 'Đội 2';
    const bottomTeamName =
      view.bottomSide === 'a' ? teamA?.name || 'Đội 1' : teamB?.name || 'Đội 2';
    const showPicker = pickerOpen || currentSvc.configuredGameIndex !== m.games.length;
    const receiverPairNames = draftServingSide === 'a' ? namesB : namesA;
    const servingTeamLabel =
      draftServingSide === 'a' ? teamA?.name || 'Đội 1' : teamB?.name || 'Đội 2';
    const receivingTeamLabel =
      draftServingSide === 'a' ? teamB?.name || 'Đội 2' : teamA?.name || 'Đội 1';

    const scoreSideRows: Side[] = [view.topSide, view.bottomSide];

    return (
      <main className={s.dedicatedPage}>
        <header className={s.dedTopBar}>
          <div className={s.dedBarInner}>
            <div className={s.dedIdentity}>
              <span className={s.dedCourtPill}>
                {tr('Sân ', 'Court ')}
                {courtNumber}
              </span>
              <div className={s.dedTitleStack}>
                <strong>{ev ? (en ? ev.nameEn : ev.nameVi) : ''}</strong>
                <span>
                  {tr('Trận', 'Match')} #{m.number} · {m.label}
                </span>
              </div>
            </div>

            <div className={s.dedTopActions}>
              <button
                type="button"
                className={s.dedGhostBtn}
                onClick={() => setShowQueueOverlay(true)}
              >
                <ListChecks />
                {tr(`Hàng đợi (${readyMatches.length})`, `Queue (${readyMatches.length})`)}
              </button>
              <button
                type="button"
                className={s.dedIconBtn}
                disabled={busy}
                aria-label={tr('Làm mới', 'Refresh')}
                onClick={() => void loadBoardData(activePin, false)}
              >
                <RotateCw />
              </button>
            </div>
          </div>
        </header>

        <div className={s.dedWrap}>
          {offline && (
            <p role="status" className={s.warningBanner}>
              {tr(
                'Mất kết nối mạng. Đang tự động đồng bộ lại…',
                'Offline. Retrying sync automatically…'
              )}
            </p>
          )}
          {err && (
            <div role="alert" className={s.errorBanner}>
              <span>{err}</span>
              <button type="button" onClick={() => setErr('')}>
                {tr('Đóng', 'Dismiss')}
              </button>
            </div>
          )}

          {showPicker && !payload.board.published && (
            <section
              className={s.servicePicker}
              aria-label={tr('Chọn người giao cầu và nhận cầu', 'Select server and receiver')}
            >
              <div className={s.pickerHeader}>
                <div className={s.pickerTitle}>
                  <Users />
                  <strong>
                    {isDoubles
                      ? tr(
                          `Thiết lập giao / nhận cầu (${m.pa}–${m.pb})`,
                          `Set server & receiver (${m.pa}–${m.pb})`
                        )
                      : tr('Chọn người giao cầu trước', 'Select first server')}
                  </strong>
                </div>
                {currentSvc.configuredGameIndex === m.games.length && (
                  <button
                    type="button"
                    className={s.smallInlineBtn}
                    onClick={() => setPickerOpen(false)}
                  >
                    {tr('Thu gọn', 'Collapse')}
                  </button>
                )}
              </div>

              <div className={s.pickerBlock}>
                <span className={s.pickerLabel}>
                  {tr('1. Ai GIAO CẦU lượt này?', '1. Who is SERVING?')}
                </span>
                {isDoubles ? (
                  <div className={s.pickerSideGroups}>
                    <div className={s.pickerTeamGroup}>
                      <small>{teamA?.name || 'Đội 1'}</small>
                      <div className={s.chipRow}>
                        {namesA.map((playerName, idx) => {
                          const pIdx = idx as PlayerIdx;
                          const selected = draftServingSide === 'a' && draftServerIdx === pIdx;
                          return (
                            <button
                              key={`srv-a-${pIdx}`}
                              type="button"
                              className={s.chipBtn}
                              aria-pressed={selected}
                              onClick={() => {
                                setDraftServingSide('a');
                                setDraftServerIdx(pIdx);
                              }}
                            >
                              {playerName}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className={s.pickerTeamGroup}>
                      <small>{teamB?.name || 'Đội 2'}</small>
                      <div className={s.chipRow}>
                        {namesB.map((playerName, idx) => {
                          const pIdx = idx as PlayerIdx;
                          const selected = draftServingSide === 'b' && draftServerIdx === pIdx;
                          return (
                            <button
                              key={`srv-b-${pIdx}`}
                              type="button"
                              className={s.chipBtn}
                              aria-pressed={selected}
                              onClick={() => {
                                setDraftServingSide('b');
                                setDraftServerIdx(pIdx);
                              }}
                            >
                              {playerName}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className={s.chipRow}>
                    {(
                      [
                        { side: 'a' as const, label: namesA[0] },
                        { side: 'b' as const, label: namesB[0] },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={`srv-s-${opt.side}`}
                        type="button"
                        className={s.chipBtn}
                        aria-pressed={draftServingSide === opt.side}
                        onClick={() => {
                          setDraftServingSide(opt.side);
                          setDraftServerIdx(0);
                          setDraftReceiverIdx(0);
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {isDoubles && (
                <div className={s.pickerBlock}>
                  <span className={s.pickerLabel}>
                    {tr(
                      `2. Ai NHẬN CẦU ở đội đối thủ (${receivingTeamLabel})?`,
                      `2. Who is RECEIVING (${receivingTeamLabel})?`
                    )}
                  </span>
                  <div className={s.chipRow}>
                    {receiverPairNames.map((playerName, idx) => {
                      const pIdx = idx as PlayerIdx;
                      return (
                        <button
                          key={`rcv-${draftServingSide}-${pIdx}`}
                          type="button"
                          className={s.chipBtn}
                          aria-pressed={draftReceiverIdx === pIdx}
                          onClick={() => setDraftReceiverIdx(pIdx)}
                        >
                          {playerName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className={s.pickerFooter}>
                <span className={s.pickerPreviewHint}>
                  {servingTeamLabel}:{' '}
                  <b>
                    {draftServingSide === 'a' ? namesA[draftServerIdx] : namesB[draftServerIdx]}
                  </b>{' '}
                  {tr('giao → ', 'serves → ')}
                  <b>{receiverPairNames[isDoubles ? draftReceiverIdx : 0]}</b>{' '}
                  {tr('nhận', 'receives')}
                </span>
                <button
                  type="button"
                  className={s.primaryBtn}
                  onClick={() => {
                    updateService((prev) =>
                      configureGameService(prev, {
                        gameIndex: m.games.length,
                        servingSide: draftServingSide,
                        serverIdx: isDoubles ? draftServerIdx : 0,
                        receiverIdx: isDoubles ? draftReceiverIdx : 0,
                        pa: m.pa,
                        pb: m.pb,
                      })
                    );
                    setPickerOpen(false);
                  }}
                >
                  {tr('Áp dụng vị trí đứng', 'Apply court positions')}
                </button>
              </div>
            </section>
          )}

          {/* 2D BADMINTON COURT STANDING DIAGRAM */}
          <section
            className={s.courtSection}
            aria-label={tr('Sơ đồ vị trí đứng trên sân', 'Badminton court standing diagram')}
          >
            <div className={s.courtToolbar}>
              <div className={s.courtEndMeta}>
                <strong>{topTeamName}</strong>
                {isDoubles && (
                  <button
                    type="button"
                    className={s.smallInlineBtn}
                    onClick={() => updateService((prev) => swapTeamBoxes(prev, view.topSide))}
                  >
                    <ArrowLeftRight />
                    {tr('Đổi ô', 'Swap box')}
                  </button>
                )}
              </div>

              <div className={s.courtGlobalBtns}>
                <button
                  type="button"
                  className={s.smallInlineBtn}
                  onClick={() => setPickerOpen((open) => !open)}
                >
                  {tr('Chọn giao / nhận', 'Server / Receiver')}
                </button>
                <button
                  type="button"
                  className={s.smallInlineBtn}
                  onClick={() => updateService((prev) => toggleFlippedEnds(prev))}
                >
                  <RefreshCw />
                  {tr('Đảo chiều sân', 'Flip ends')}
                </button>
              </div>
            </div>

            <div className={s.courtSurface}>
              <div className={s.courtHalfGrid}>
                {renderCourtCell(view.topLeftCell)}
                {renderCourtCell(view.topRightCell)}
              </div>

              <div className={s.netBar}>
                <span className={s.netLabel}>{tr('LƯỚI', 'NET')}</span>
                <span className={s.serveCallout}>
                  <strong>{view.serverName}</strong> (
                  {en ? view.activeBoxLabelEn : view.activeBoxLabelVi}) {tr('giao → ', 'serves → ')}
                  <strong>{view.receiverName}</strong> {tr('nhận', 'receives')}
                </span>
              </div>

              <div className={s.courtHalfGrid}>
                {renderCourtCell(view.bottomLeftCell)}
                {renderCourtCell(view.bottomRightCell)}
              </div>
            </div>

            <div className={s.courtToolbarBottom}>
              <strong>{bottomTeamName}</strong>
              {isDoubles && (
                <button
                  type="button"
                  className={s.smallInlineBtn}
                  onClick={() => updateService((prev) => swapTeamBoxes(prev, view.bottomSide))}
                >
                  <ArrowLeftRight />
                  {tr('Đổi ô', 'Swap box')}
                </button>
              )}
            </div>
          </section>

          {/* DEDICATED TOUCH SCORING CONTROLS */}
          <section
            className={s.dedScoreSection}
            aria-label={tr('Bảng ghi điểm trực tiếp', 'Live scoring controls')}
          >
            <div className={s.dedRuleHeader}>
              <div className={s.ruleMetaLeft}>
                <span>
                  {cfg.gamesPerMatch} {tr('ván', 'games')} · {cfg.pointsPerGame} {tr('điểm', 'pts')}
                  {cfg.isSuddenDeath
                    ? tr(' (chạm thắng)', ' (sudden death)')
                    : tr(
                        ` (trần ${cfg.maxCapPoints ?? cfg.pointsPerGame + 9})`,
                        ` (cap ${cfg.maxCapPoints ?? cfg.pointsPerGame + 9})`
                      )}
                </span>
                {m.games.length > 0 && (
                  <div className={s.gameHistoryPills}>
                    {m.games.map((g, idx) => (
                      <span key={idx} className={s.setScorePill}>
                        V{idx + 1}: {g.scoreA}–{g.scoreB}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className={s.dedRuleActions}>
                <button
                  type="button"
                  className={s.smallInlineBtn}
                  onClick={() => updateService((prev) => switchServingSide(prev))}
                >
                  <ArrowLeftRight />
                  {tr('Đổi bên giao', 'Switch serve')}
                </button>
                {!payload.board.published && (
                  <button
                    type="button"
                    className={s.smallInlineBtn}
                    onClick={() => setDirectScoreMatchId((cur) => (cur === m.id ? null : m.id))}
                  >
                    {directScoreMatchId === m.id
                      ? tr('Chấm +1', 'Point +1')
                      : tr('Nhập tỷ số', 'Enter score')}
                  </button>
                )}
              </div>
            </div>

            {directScoreMatchId === m.id && !payload.board.published ? (
              <div className={s.directInlineWrap}>
                <DirectScoreEditor
                  match={m}
                  teamAName={teamA?.name || m.left || '—'}
                  teamBName={teamB?.name || m.right || '—'}
                  config={cfg}
                  busy={busy}
                  en={en}
                  allowClear={m.games.length > 0 || m.pa > 0 || m.pb > 0}
                  onCancel={() => setDirectScoreMatchId(null)}
                  onSave={async (games) => {
                    await mutateScore(m, {
                      type: 'set_score',
                      data: { id: m.id, version: m.version, games },
                    });
                  }}
                />
              </div>
            ) : (
              <div>
                {scoreSideRows.map((sideKey) => {
                  const isA = sideKey === 'a';
                  const teamObj = isA ? teamA : teamB;
                  const displayName = teamObj?.name || (isA ? m.left : m.right) || '—';
                  const displayClub = teamObj?.club || '';
                  const pts = isA ? m.pa : m.pb;
                  const sets = isA ? setsA : setsB;
                  const isServing = view.serverSide === sideKey;

                  return (
                    <div
                      key={sideKey}
                      className={s.dedScoreRow}
                      data-serving={isServing ? 'true' : undefined}
                    >
                      <div className={s.playerInfo}>
                        <div className={s.teamRoleRow}>
                          <strong>{displayName}</strong>
                          <span
                            className={s.teamServicePill}
                            data-serving={isServing ? 'true' : undefined}
                          >
                            {isServing
                              ? tr(`Giao: ${view.serverName}`, `Serving: ${view.serverName}`)
                              : tr(`Nhận: ${view.receiverName}`, `Receiving: ${view.receiverName}`)}
                          </span>
                        </div>
                        <div className={s.playerSubRow}>
                          {displayClub && <span>{displayClub}</span>}
                          {cfg.gamesPerMatch > 1 && (
                            <span className={s.setsBadge}>
                              {sets} {tr('ván thắng', 'games won')}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className={s.scoreControls}>
                        <span className={s.bigScore}>{pts}</span>
                        {!payload.board.published && (
                          <div className={s.scoreActionPair}>
                            <button
                              type="button"
                              className={s.minusBtn}
                              disabled={busy || pts <= 0}
                              aria-label={tr(
                                `Trừ 1 điểm ${displayName}`,
                                `Subtract 1 for ${displayName}`
                              )}
                              onClick={() =>
                                void mutateScore(m, {
                                  type: 'unpoint',
                                  data: { id: m.id, version: m.version, side: sideKey },
                                })
                              }
                            >
                              -1
                            </button>
                            <button
                              type="button"
                              className={s.plusBtn}
                              disabled={busy}
                              aria-label={tr(
                                `Cộng 1 điểm ${displayName}`,
                                `Add 1 for ${displayName}`
                              )}
                              onClick={() =>
                                void mutateScore(m, {
                                  type: 'point',
                                  data: { id: m.id, version: m.version, side: sideKey },
                                })
                              }
                            >
                              +1
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {m.pa === 0 && m.pb === 0 && !payload.board.published && (
              <div className={s.dedUndoBar}>
                <button
                  type="button"
                  className={s.outlineBtn}
                  disabled={busy}
                  onClick={() =>
                    void mutateScore(m, {
                      type: 'undo_game',
                      data: { id: m.id, version: m.version },
                    })
                  }
                >
                  <Undo2 />
                  {m.games.length === 0
                    ? tr('Thu hồi Bắt đầu (trả về chờ đấu)', 'Revert start (back to queue)')
                    : tr('Hoàn tác điểm chốt ván vừa rồi', 'Undo previous game-winning point')}
                </button>
              </div>
            )}
          </section>
        </div>
      </main>
    );
  }

  return (
    <PublicLayout
      activeNav="none"
      onLive={() => router.push(`${backHref}/results`)}
      hasLive={liveMatches.length > 0}
    >
      <main className={s.page}>
        <div className={base.wrap}>
          <div className={s.topNav}>
            <Link href={backHref} className={s.navLink}>
              <ArrowLeft />
              {tr('Trang giải đấu', 'Tournament page')}
            </Link>
            <div className={s.navActions}>
              <Link href={`${backHref}/results`} className={s.navLink}>
                {tr('Xem bảng tỷ số chung', 'Public results')}
              </Link>
              {payload && (
                <button
                  type="button"
                  className={s.outlineBtn}
                  disabled={busy}
                  onClick={() => void loadBoardData(activePin, false)}
                >
                  <RotateCw />
                  {tr('Làm mới', 'Refresh')}
                </button>
              )}
            </div>
          </div>

          {activeLiveMatch && showQueueOverlay && (
            <div className={s.resumeLiveBar}>
              <span>
                {tr(
                  `Trận #${activeLiveMatch.number} đang diễn ra trên Sân ${courtNumber}`,
                  `Match #${activeLiveMatch.number} is live on Court ${courtNumber}`
                )}
              </span>
              <button
                type="button"
                className={s.primaryBtn}
                onClick={() => setShowQueueOverlay(false)}
              >
                <Radio />
                {tr(
                  `Quay lại chấm điểm Trận #${activeLiveMatch.number}`,
                  `Return to scoring Match #${activeLiveMatch.number}`
                )}
              </button>
            </div>
          )}

          {offline && payload && (
            <p role="status" className={s.warningBanner}>
              {tr(
                'Đang mất kết nối mạng. Hệ thống sẽ tự đồng bộ lại sau vài giây…',
                'Connection interrupted. Retrying sync automatically…'
              )}
            </p>
          )}
          {notice && (
            <p role="status" className={s.noticeBanner}>
              {notice}
            </p>
          )}
          {err && (
            <div role="alert" className={s.errorBanner}>
              <span>{err}</span>
              <button type="button" onClick={() => setErr('')}>
                {tr('Đóng', 'Dismiss')}
              </button>
            </div>
          )}

          {loading && !payload && !needsPin && (
            <section className={s.lockCard}>
              <p role="status">
                {tr('Đang tải bảng chấm điểm sân…', 'Loading court scoring console…')}
              </p>
            </section>
          )}

          {needsPin && validCourtParam && (
            <section
              className={s.lockCard}
              aria-label={tr('Mở khóa sân bằng mã PIN', 'Unlock court with PIN')}
            >
              <div className={s.lockHead}>
                <div className={s.lockIcon}>
                  <KeyRound />
                </div>
                <div>
                  <h1>
                    {tr(
                      `Mở Bảng Chấm Điểm Sân ${courtNumber}`,
                      `Unlock Court ${courtNumber} Scoring`
                    )}
                  </h1>
                  <p>
                    {tr(
                      'Nhập mã PIN do Ban Tổ Chức cung cấp để bắt đầu trận và ghi điểm trực tiếp tại sân.',
                      'Enter the court PIN issued by the organizer to start matches and keep live score.'
                    )}
                  </p>
                </div>
              </div>

              <form onSubmit={handleUnlockWithPin} className={s.lockForm}>
                <label className={s.pinLabel}>
                  <span>{tr(`Mã PIN Sân ${courtNumber}`, `Court ${courtNumber} PIN`)}</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]*"
                    maxLength={6}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D+/g, ''))}
                    placeholder="••••"
                    autoFocus
                    className={s.pinFieldInput}
                  />
                </label>

                <button type="submit" className={s.primaryBtn} disabled={busy}>
                  <Radio />
                  {busy
                    ? tr('Đang xác thực…', 'Verifying…')
                    : tr(`Vào Sân ${courtNumber}`, `Open Court ${courtNumber}`)}
                </button>
              </form>

              <div className={s.lockFoot}>
                <Link
                  href={
                    preview
                      ? `/preview/${encodeURIComponent(slug)}/draw`
                      : `/login?tab=referee&slug=${encodeURIComponent(slug)}`
                  }
                  className={s.navLink}
                >
                  {preview
                    ? tr('Quay lại tạo PIN ở bản thử', 'Set a PIN in preview draw')
                    : tr('Chọn sân hoặc giải đấu khác', 'Choose another court or tournament')}
                </Link>
              </div>
            </section>
          )}

          {payload && (
            <>
              <header className={s.hero}>
                <div className={s.heroLeft}>
                  <div className={s.heroCourtRow}>
                    <span className={s.courtBadge}>
                      {tr('Sân ', 'Court ')}
                      {courtNumber}
                    </span>
                    <span className={s.authChip}>
                      <ShieldCheck />
                      {payload.refereeName}
                    </span>
                  </div>
                  <h1>{en ? payload.tour.nameEn : payload.tour.nameVi}</h1>
                  <p className={s.heroCounters}>
                    <span>
                      {liveMatches.length} {tr('đang đấu', 'live')}
                    </span>
                    <span>
                      {readyMatches.length} {tr('chờ đấu', 'upcoming')}
                    </span>
                    <span>
                      {completedMatches.length} {tr('hoàn tất', 'completed')}
                    </span>
                  </p>
                </div>

                <div className={s.heroActions}>
                  {payload.authMode === 'manager' && (
                    <div
                      className={s.courtSwitcher}
                      aria-label={tr('Chuyển sân nhanh', 'Switch court')}
                    >
                      {Array.from(
                        { length: payload.tour.courtsCount || 4 },
                        (_, idx) => idx + 1
                      ).map((num) => (
                        <Link
                          key={num}
                          href={
                            preview
                              ? `/preview/${encodeURIComponent(slug)}/court/${num}`
                              : `/tournaments/${encodeURIComponent(slug)}/court/${num}`
                          }
                          className={s.switchCourtChip}
                          data-current={num === courtNumber ? 'true' : undefined}
                        >
                          {tr('Sân ', 'C')}
                          {num}
                        </Link>
                      ))}
                    </div>
                  )}

                  {payload.authMode === 'pin_referee' && (
                    <button type="button" className={s.exitPinBtn} onClick={handleExitPin}>
                      <LogOut />
                      {tr('Đổi sân / Thoát PIN', 'Switch court / Exit PIN')}
                    </button>
                  )}
                </div>
              </header>

              {payload.board.published && (
                <p role="status" className={s.noticeBanner}>
                  {tr(
                    'Giải đấu đã công bố kết quả chính thức. Bảng chấm điểm đang ở chế độ chỉ đọc.',
                    'Tournament results are published. Scoring console is read-only.'
                  )}
                </p>
              )}

              {/* UPCOMING READY MATCHES ON THIS COURT */}
              <section className={s.sectionBlock} aria-labelledby="queue-heading">
                <div className={s.sectionHead}>
                  <h2 id="queue-heading">
                    <CalendarClock />
                    {tr(`Sắp thi đấu trên Sân ${courtNumber}`, `Queue for Court ${courtNumber}`)}
                  </h2>
                </div>

                {readyMatches.length === 0 ? (
                  <p className={s.emptyNote}>
                    {tr(
                      `Chưa có trận nào đang chờ trên Sân ${courtNumber}. Ban Tổ Chức có thể chia lịch hoặc gán sân ở trang Bốc thăm.`,
                      `No queued matches assigned to Court ${courtNumber} yet.`
                    )}
                  </p>
                ) : (
                  <div className={s.queueGrid}>
                    {readyMatches.map((m) => {
                      const ev = eventMap.get(m.event);
                      const teamA = m.a ? teamMap.get(m.a) : undefined;
                      const teamB = m.b ? teamMap.get(m.b) : undefined;
                      const blockedByLive = liveMatches.length > 0;
                      const missingTime = !m.time;
                      const cfg = ev ? rules(ev, m) : SCORING_PRESETS.bwf_standard_21_30;
                      const directOpen = directScoreMatchId === m.id;

                      return (
                        <article key={m.id} className={s.queueCard}>
                          {renderMatchHeader(m, tr('Sẵn sàng', 'Ready'))}

                          {directOpen && !payload.board.published ? (
                            <DirectScoreEditor
                              match={m}
                              teamAName={teamA?.name || m.left || '—'}
                              teamBName={teamB?.name || m.right || '—'}
                              config={cfg}
                              busy={busy}
                              en={en}
                              onCancel={() => setDirectScoreMatchId(null)}
                              onSave={async (games) => {
                                await mutateScore(m, {
                                  type: 'set_score',
                                  data: { id: m.id, version: m.version, games },
                                });
                              }}
                            />
                          ) : (
                            <>
                              <div className={s.matchupBlock}>
                                <div className={s.teamLine}>
                                  <strong>{teamA?.name || m.left || '—'}</strong>
                                  {teamA?.club && <span>{teamA.club}</span>}
                                </div>
                                <span className={s.vsText}>vs</span>
                                <div className={s.teamLine}>
                                  <strong>{teamB?.name || m.right || '—'}</strong>
                                  {teamB?.club && <span>{teamB.club}</span>}
                                </div>
                              </div>

                              {!payload.board.published && (
                                <div className={s.queueActions}>
                                  <div className={s.queueBtnRow}>
                                    <button
                                      type="button"
                                      className={s.primaryBtn}
                                      disabled={busy || blockedByLive || missingTime}
                                      onClick={() =>
                                        void mutateScore(m, {
                                          type: 'start',
                                          data: { id: m.id, version: m.version },
                                        })
                                      }
                                    >
                                      <Play />
                                      {tr('Bắt đầu trận', 'Start match')}
                                    </button>
                                    <button
                                      type="button"
                                      className={s.outlineBtn}
                                      disabled={busy}
                                      onClick={() => setDirectScoreMatchId(m.id)}
                                    >
                                      {tr('Nhập tỷ số nhanh', 'Enter score')}
                                    </button>
                                  </div>
                                  {blockedByLive && (
                                    <span className={s.queueHint}>
                                      {tr(
                                        'Hoàn tất trận đang đấu trên sân này trước khi bắt đầu trận mới.',
                                        'Finish the active match on this court first.'
                                      )}
                                    </span>
                                  )}
                                  {!blockedByLive && missingTime && (
                                    <span className={s.queueHint}>
                                      {tr(
                                        'Trận chưa được BTC xếp khung giờ thi đấu.',
                                        'Waiting for organizer to set match start time.'
                                      )}
                                    </span>
                                  )}
                                </div>
                              )}
                            </>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* COMPLETED MATCHES ON THIS COURT */}
              <section className={s.sectionBlock} aria-labelledby="done-heading">
                <div className={s.sectionHead}>
                  <h2 id="done-heading">
                    <CheckCircle2 />
                    {tr(`Đã kết thúc trên Sân ${courtNumber}`, `Completed on Court ${courtNumber}`)}
                  </h2>
                </div>

                {completedMatches.length === 0 ? (
                  <p className={s.emptyNote}>
                    {tr(
                      `Chưa có trận nào hoàn tất trên Sân ${courtNumber}.`,
                      `No finished matches on Court ${courtNumber} yet.`
                    )}
                  </p>
                ) : (
                  <div className={s.doneList}>
                    {completedMatches.map((m, idx) => {
                      const ev = eventMap.get(m.event);
                      const teamA = m.a ? teamMap.get(m.a) : undefined;
                      const teamB = m.b ? teamMap.get(m.b) : undefined;
                      const cfg = ev ? rules(ev, m) : SCORING_PRESETS.bwf_standard_21_30;
                      const canReopen =
                        idx === 0 &&
                        !payload.board.published &&
                        liveMatches.length === 0 &&
                        m.games.length > 0;
                      const confirming = reopenConfirmId === m.id;
                      const directOpen = directScoreMatchId === m.id;

                      return (
                        <article key={m.id} className={s.doneCard}>
                          {renderMatchHeader(m, tr('Kết thúc', 'Final'))}

                          {directOpen && !payload.board.published ? (
                            <DirectScoreEditor
                              match={m}
                              teamAName={teamA?.name || '—'}
                              teamBName={teamB?.name || '—'}
                              config={cfg}
                              busy={busy}
                              en={en}
                              allowClear
                              onCancel={() => setDirectScoreMatchId(null)}
                              onSave={async (games) => {
                                await mutateScore(m, {
                                  type: 'set_score',
                                  data: { id: m.id, version: m.version, games },
                                });
                              }}
                            />
                          ) : (
                            <>
                              <div className={s.doneBody}>
                                <div className={s.doneTeams}>
                                  <span data-win={m.winner === m.a ? 'true' : undefined}>
                                    {teamA?.name || '—'}
                                  </span>
                                  <span className={s.doneVs}>·</span>
                                  <span data-win={m.winner === m.b ? 'true' : undefined}>
                                    {teamB?.name || '—'}
                                  </span>
                                </div>

                                <div className={s.gameHistoryPills}>
                                  {m.games.map((g, gIdx) => (
                                    <span key={gIdx} className={s.setScorePill}>
                                      {g.scoreA}–{g.scoreB}
                                    </span>
                                  ))}
                                </div>
                              </div>

                              {!payload.board.published && (
                                <div className={s.reopenBar}>
                                  {!confirming ? (
                                    <div className={s.queueBtnRow}>
                                      <button
                                        type="button"
                                        className={s.outlineBtn}
                                        disabled={busy}
                                        onClick={() => setDirectScoreMatchId(m.id)}
                                      >
                                        {tr('Sửa tỷ số', 'Edit score')}
                                      </button>
                                      {canReopen && (
                                        <button
                                          type="button"
                                          className={s.outlineBtn}
                                          disabled={busy}
                                          onClick={() => setReopenConfirmId(m.id)}
                                        >
                                          <RotateCcw />
                                          {tr(
                                            'Hoàn tác điểm cuối (mở lại trận)',
                                            'Undo match point (reopen)'
                                          )}
                                        </button>
                                      )}
                                    </div>
                                  ) : (
                                    <div className={s.confirmReopenRow}>
                                      <span>
                                        {tr(
                                          'Mở lại trận này và trừ 1 điểm cuối vừa bấm?',
                                          'Reopen this match and revert the final point?'
                                        )}
                                      </span>
                                      <button
                                        type="button"
                                        className={s.dangerBtn}
                                        disabled={busy}
                                        onClick={() =>
                                          void mutateScore(m, {
                                            type: 'undo_game',
                                            data: { id: m.id, version: m.version },
                                          })
                                        }
                                      >
                                        {tr('Xác nhận mở lại', 'Confirm reopen')}
                                      </button>
                                      <button
                                        type="button"
                                        className={s.outlineBtn}
                                        disabled={busy}
                                        onClick={() => setReopenConfirmId(null)}
                                      >
                                        {tr('Hủy', 'Cancel')}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </main>
    </PublicLayout>
  );
}
