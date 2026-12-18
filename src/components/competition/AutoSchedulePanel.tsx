'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Check, ChevronDown, ChevronUp, TriangleAlert } from 'lucide-react';
import type { MockEvent } from '@/data/mockTournaments';
import type { Details } from '@/components/tournaments/public/details';
import type { Board } from './engine';
import {
  computeAutoSchedule,
  countCrossEventSharedPlayers,
  type AutoScheduleMode,
  type AutoScheduleResult,
  type AutoScheduleScope,
  type BatchScheduleItem,
} from './autoSchedule';
import s from './competition.module.css';

type Props = {
  tour: Details;
  board: Board;
  currentEvent: MockEvent;
  en: boolean;
  busy: boolean;
  onApply: (items: BatchScheduleItem[]) => Promise<void>;
};

export default function AutoSchedulePanel({ tour, board, currentEvent, en, busy, onApply }: Props) {
  const tr = (vi: string, eng: string) => (en ? eng : vi);
  const maxCourts = Math.max(1, tour.courtsCount || 4);

  const readyMatchesAll = useMemo(
    () => board.matches.filter((m) => m.status === 'ready' && !m.bye && m.a && m.b),
    [board.matches]
  );
  const unscheduledReadyAll = useMemo(
    () => readyMatchesAll.filter((m) => !m.time || !m.court),
    [readyMatchesAll]
  );

  const [open, setOpen] = useState(() => unscheduledReadyAll.length > 0);
  const prevUnscheduledCountRef = useRef(unscheduledReadyAll.length);
  useEffect(() => {
    if (prevUnscheduledCountRef.current === 0 && unscheduledReadyAll.length > 0) {
      setOpen(true);
    }
    prevUnscheduledCountRef.current = unscheduledReadyAll.length;
  }, [unscheduledReadyAll.length]);

  const [scope, setScope] = useState<AutoScheduleScope>(() =>
    tour.events.length > 1 ? 'all_events' : 'current_event'
  );
  const [mode, setMode] = useState<AutoScheduleMode>(() =>
    unscheduledReadyAll.length > 0 ? 'unscheduled_only' : 'overwrite_ready'
  );
  const [date, setDate] = useState(() => tour.startDate || '');
  const [startTime, setStartTime] = useState('08:00');
  const [courts, setCourts] = useState<number[]>(() =>
    Array.from({ length: maxCourts }, (_, i) => i + 1)
  );
  const [matchMinutes, setMatchMinutes] = useState(25);
  const [turnaroundMinutes, setTurnaroundMinutes] = useState(5);
  const [restMinutes, setRestMinutes] = useState(15);
  const [matchPlayerNames, setMatchPlayerNames] = useState(true);
  const [breakEnabled, setBreakEnabled] = useState(false);
  const [breakStart, setBreakStart] = useState('11:30');
  const [breakEnd, setBreakEnd] = useState('13:30');
  const [draft, setDraft] = useState<AutoScheduleResult | null>(null);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    setDate(tour.startDate || '');
    setCourts(Array.from({ length: maxCourts }, (_, i) => i + 1));
    setDraft(null);
  }, [tour.id, tour.startDate, maxCourts]);

  useEffect(() => {
    setDraft(null);
    setLocalError('');
  }, [
    scope,
    mode,
    date,
    startTime,
    courts,
    matchMinutes,
    turnaroundMinutes,
    restMinutes,
    matchPlayerNames,
    breakEnabled,
    breakStart,
    breakEnd,
    currentEvent.id,
    board.matches.length,
  ]);

  const scopedReadyCount = useMemo(
    () =>
      readyMatchesAll.filter((m) => scope === 'all_events' || m.event === currentEvent.id).length,
    [readyMatchesAll, scope, currentEvent.id]
  );

  const scopedUnscheduledCount = useMemo(
    () =>
      unscheduledReadyAll.filter((m) => scope === 'all_events' || m.event === currentEvent.id)
        .length,
    [unscheduledReadyAll, scope, currentEvent.id]
  );

  const sharedPlayersCount = useMemo(
    () => countCrossEventSharedPlayers(board.teams, matchPlayerNames),
    [board.teams, matchPlayerNames]
  );

  const timeSlots = useMemo(() => {
    if (!draft || !draft.assignments.length) return [];
    const slotMap = new Map<
      string,
      {
        vnDateTime: string;
        endVnTime: string;
        byCourt: Map<number, AutoScheduleResult['assignments'][number]>;
      }
    >();
    for (const item of draft.assignments) {
      let row = slotMap.get(item.vnDateTime);
      if (!row) {
        row = {
          vnDateTime: item.vnDateTime,
          endVnTime: item.endVnTime,
          byCourt: new Map(),
        };
        slotMap.set(item.vnDateTime, row);
      }
      row.byCourt.set(item.court, item);
    }
    return Array.from(slotMap.values()).sort((a, b) => a.vnDateTime.localeCompare(b.vnDateTime));
  }, [draft]);

  function toggleCourt(courtNumber: number) {
    setCourts((prev) =>
      prev.includes(courtNumber)
        ? prev.filter((c) => c !== courtNumber)
        : [...prev, courtNumber].sort((a, b) => a - b)
    );
  }

  function handlePreview(overrideMode?: AutoScheduleMode) {
    setLocalError('');
    try {
      const effectiveMode = overrideMode ?? mode;
      if (overrideMode) {
        setMode(overrideMode);
      }
      const res = computeAutoSchedule({
        board,
        events: tour.events,
        tournamentStartDate: tour.startDate,
        tournamentEndDate: tour.endDate,
        courtsCount: maxCourts,
        scope,
        currentEventId: currentEvent.id,
        mode: effectiveMode,
        date,
        startTime,
        courts,
        matchMinutes,
        turnaroundMinutes,
        restMinutes,
        matchPlayerNames,
        breakEnabled,
        breakStart,
        breakEnd,
      });
      setDraft(res);
    } catch (ex) {
      const code = ex instanceof Error ? ex.message : '';
      if (code === 'NO_COURTS_SELECTED') {
        setLocalError(tr('Vui lòng chọn ít nhất một sân khả dụng.', 'Select at least one court.'));
      } else {
        setLocalError(
          tr(
            'Kiểm tra lại ngày bắt đầu (trong phạm vi ngày giải), giờ bắt đầu và thời lượng trận.',
            'Check start date (within tournament dates), start time, and match duration.'
          )
        );
      }
    }
  }

  async function handleApply() {
    if (!draft || !draft.assignments.length || busy) return;
    setLocalError('');
    await onApply(
      draft.assignments.map((item) => ({
        id: item.id,
        court: item.court,
        time: item.time,
        minutes: item.minutes,
      }))
    );
    setDraft(null);
    setOpen(false);
  }

  const formatRangeLabel = (startVn: string | null, endVn: string | null) => {
    if (!startVn || !endVn) return '';
    const d1 = startVn.slice(0, 10);
    const d2 = endVn.slice(0, 10);
    if (d1 === d2) {
      return `${startVn.slice(11, 16)} – ${endVn.slice(11, 16)} (${d1})`;
    }
    return `${startVn.replace('T', ' ')} – ${endVn.replace('T', ' ')}`;
  };

  return (
    <section
      className={s.panel}
      aria-label={tr('Tự động chia giờ và chia sân', 'Automatic time & court scheduling')}
    >
      <div className={s.autoHead}>
        <div>
          <h2>
            <CalendarClock size={18} />
            <span>{tr('Tự động chia giờ & chia sân', 'Auto Schedule Courts & Times')}</span>
          </h2>
          <p className={s.autoSub}>
            {tr(
              `${readyMatchesAll.length} trận sẵn sàng toàn giải · ${unscheduledReadyAll.length} trận chưa xếp sân`,
              `${readyMatchesAll.length} ready matches across tournament · ${unscheduledReadyAll.length} unscheduled`
            )}
          </p>
        </div>

        <button
          type="button"
          className={s.autoToggleBtn}
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          <span>{open ? tr('Thu gọn', 'Collapse') : tr('Mở cài đặt chia lịch', 'Configure')}</span>
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </div>

      {open && (
        <div className={s.autoBody}>
          <div className={s.autoGrid}>
            <label className={s.autoField}>
              <span>{tr('Phạm vi xếp lịch', 'Scope')}</span>
              <select value={scope} onChange={(e) => setScope(e.target.value as AutoScheduleScope)}>
                <option value="all_events">
                  {tr(
                    `Toàn giải (${tour.events.length} nội dung)`,
                    `All events (${tour.events.length})`
                  )}
                </option>
                <option value="current_event">
                  {tr(
                    `Chỉ nội dung ${currentEvent.nameVi}`,
                    `Current event (${currentEvent.nameEn})`
                  )}
                </option>
              </select>
            </label>

            <label className={s.autoField}>
              <span>{tr('Trận áp dụng', 'Matches to schedule')}</span>
              <select value={mode} onChange={(e) => setMode(e.target.value as AutoScheduleMode)}>
                <option value="unscheduled_only">
                  {tr(
                    `Chỉ trận chưa xếp sân (${scopedUnscheduledCount})`,
                    `Unscheduled only (${scopedUnscheduledCount})`
                  )}
                </option>
                <option value="overwrite_ready">
                  {tr(
                    `Xếp lại tất cả trận sẵn sàng (${scopedReadyCount})`,
                    `Reschedule all ready (${scopedReadyCount})`
                  )}
                </option>
              </select>
            </label>

            <label className={s.autoField}>
              <span>{tr('Ngày bắt đầu', 'Start date')}</span>
              <input
                type="date"
                min={tour.startDate}
                max={tour.endDate}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>

            <label className={s.autoField}>
              <span>{tr('Giờ bắt đầu (VN)', 'Start time (VN)')}</span>
              <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </label>

            <label className={s.autoField}>
              <span>{tr('Thời lượng / trận (phút)', 'Match duration (min)')}</span>
              <input
                type="number"
                min={5}
                max={240}
                value={matchMinutes}
                onChange={(e) =>
                  setMatchMinutes(Math.max(5, Math.min(240, Number(e.target.value) || 25)))
                }
              />
            </label>

            <label className={s.autoField}>
              <span>{tr('Giãn cách sân (phút)', 'Court buffer (min)')}</span>
              <input
                type="number"
                min={0}
                max={60}
                value={turnaroundMinutes}
                onChange={(e) =>
                  setTurnaroundMinutes(Math.max(0, Math.min(60, Number(e.target.value) || 0)))
                }
              />
            </label>

            <label className={s.autoField}>
              <span>{tr('Nghỉ giữa 2 trận VĐV (phút)', 'Player rest (min)')}</span>
              <input
                type="number"
                min={0}
                max={120}
                value={restMinutes}
                onChange={(e) =>
                  setRestMinutes(Math.max(0, Math.min(120, Number(e.target.value) || 0)))
                }
              />
            </label>
          </div>

          <div className={s.courtPickerRow}>
            <div className={s.courtPickerHead}>
              <strong>
                {tr(
                  `Sân khả dụng (${courts.length}/${maxCourts} sân)`,
                  `Available courts (${courts.length}/${maxCourts})`
                )}
              </strong>
              {courts.length < maxCourts && (
                <button
                  type="button"
                  className={s.textActionBtn}
                  onClick={() => setCourts(Array.from({ length: maxCourts }, (_, i) => i + 1))}
                >
                  {tr('Chọn tất cả sân', 'Select all courts')}
                </button>
              )}
            </div>
            <div
              className={s.courtChips}
              role="group"
              aria-label={tr('Chọn sân khả dụng', 'Available courts')}
            >
              {Array.from({ length: maxCourts }, (_, i) => i + 1).map((courtNum) => {
                const active = courts.includes(courtNum);
                return (
                  <button
                    key={courtNum}
                    type="button"
                    className={s.courtChip}
                    aria-pressed={active}
                    onClick={() => toggleCourt(courtNum)}
                  >
                    {tr(`Sân ${courtNum}`, `Court ${courtNum}`)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={s.autoChecks}>
            <label className={s.autoCheck}>
              <input
                type="checkbox"
                checked={matchPlayerNames}
                onChange={(e) => setMatchPlayerNames(e.target.checked)}
              />
              <span>
                {tr(
                  'Chống trùng giờ VĐV đánh kiêm nhiều nội dung (so khớp mã VĐV và họ tên)',
                  'Avoid overlapping matches for cross-event athletes (by ID and name)'
                )}
              </span>
              {sharedPlayersCount > 0 && (
                <b className={s.sharedTag}>
                  {tr(
                    `${sharedPlayersCount} VĐV kiêm nội dung`,
                    `${sharedPlayersCount} cross-event athletes`
                  )}
                </b>
              )}
            </label>

            <div className={s.autoBreakRow}>
              <label className={s.autoCheck}>
                <input
                  type="checkbox"
                  checked={breakEnabled}
                  onChange={(e) => setBreakEnabled(e.target.checked)}
                />
                <span>{tr('Nghỉ giữa buổi (nghỉ trưa)', 'Mid-day break window')}</span>
              </label>

              {breakEnabled && (
                <div className={s.breakInputs}>
                  <label>
                    <span>{tr('Từ', 'From')}</span>
                    <input
                      type="time"
                      value={breakStart}
                      onChange={(e) => setBreakStart(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>{tr('đến', 'to')}</span>
                    <input
                      type="time"
                      value={breakEnd}
                      onChange={(e) => setBreakEnd(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </div>
          </div>

          {localError && (
            <p role="alert" className={s.autoAlert}>
              <TriangleAlert size={16} />
              <span>{localError}</span>
            </p>
          )}

          <div className={s.autoActions}>
            <button
              type="button"
              className={s.green}
              disabled={busy || courts.length === 0}
              onClick={() => handlePreview()}
            >
              <CalendarClock size={16} />
              <span>{tr('Xem trước lịch tự động', 'Preview auto schedule')}</span>
            </button>
          </div>

          {draft && (
            <div className={s.autoPreviewBox}>
              {draft.assignments.length === 0 ? (
                <div className={s.autoEmptyNote}>
                  <span>
                    {tr(
                      'Không có trận nào phù hợp với bộ lọc hiện tại.',
                      'No matches qualify under current settings.'
                    )}
                  </span>
                  {mode === 'unscheduled_only' && scopedReadyCount > 0 && (
                    <button type="button" onClick={() => handlePreview('overwrite_ready')}>
                      {tr(
                        `Xếp lại cả ${scopedReadyCount} trận đã lên lịch`,
                        `Reschedule all ${scopedReadyCount} ready matches`
                      )}
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className={s.autoSummary}>
                    <strong>
                      {tr(
                        `Dự kiến xếp ${draft.assignments.length} trận trên ${draft.usedCourts.length} sân`,
                        `Planned ${draft.assignments.length} matches across ${draft.usedCourts.length} courts`
                      )}
                      {' · '}
                      {formatRangeLabel(draft.firstStartVn, draft.lastEndVn)}
                    </strong>
                    {draft.crossEventSharedPlayersCount > 0 && (
                      <span>
                        {tr(
                          `Bảo vệ ${draft.crossEventSharedPlayersCount} VĐV kiêm nội dung (nghỉ tối thiểu ${restMinutes} phút).`,
                          `Protected ${draft.crossEventSharedPlayersCount} cross-event athletes (${restMinutes}m min rest).`
                        )}
                      </span>
                    )}
                  </div>

                  {draft.overflowMatches.length > 0 && (
                    <p role="alert" className={s.autoAlert}>
                      <TriangleAlert size={16} />
                      <span>
                        {tr(
                          `${draft.overflowMatches.length} trận vượt quá ngày kết thúc giải (${tour.endDate}). Hãy mở thêm sân, giảm thời lượng hoặc nới ngày kết thúc.`,
                          `${draft.overflowMatches.length} matches exceed tournament end date (${tour.endDate}). Enable more courts or extend dates.`
                        )}
                      </span>
                    </p>
                  )}

                  <div className={s.matrixWrap}>
                    <table className={s.matrixTable}>
                      <thead>
                        <tr>
                          <th>{tr('Khung giờ', 'Time')}</th>
                          {draft.usedCourts.map((c) => (
                            <th key={c}>
                              {tr('Sân ', 'Court ')}
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {timeSlots.map((slot) => (
                          <tr key={slot.vnDateTime}>
                            <td className={s.matrixTimeCell}>
                              <strong>
                                {slot.vnDateTime.slice(11, 16)}–{slot.endVnTime}
                              </strong>
                              {draft.firstStartVn?.slice(0, 10) !==
                                draft.lastEndVn?.slice(0, 10) && (
                                <small>{slot.vnDateTime.slice(5, 10)}</small>
                              )}
                            </td>
                            {draft.usedCourts.map((c) => {
                              const item = slot.byCourt.get(c);
                              if (!item) {
                                return (
                                  <td key={c} className={s.matrixEmpty}>
                                    —
                                  </td>
                                );
                              }
                              return (
                                <td key={c}>
                                  <div className={s.matrixCell}>
                                    <span>
                                      {en ? item.eventNameEn : item.eventNameVi} · #
                                      {item.matchNumber}
                                    </span>
                                    <strong>
                                      {item.teamAName} vs {item.teamBName}
                                    </strong>
                                    <small>{item.label}</small>
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className={s.autoActions}>
                    <button type="button" disabled={busy} onClick={() => setDraft(null)}>
                      {tr('Hủy xem trước', 'Discard preview')}
                    </button>
                    <button
                      type="button"
                      className={s.green}
                      disabled={busy}
                      onClick={() => void handleApply()}
                    >
                      <Check size={16} />
                      <span>
                        {tr(
                          `Áp dụng lịch cho ${draft.assignments.length} trận`,
                          `Apply schedule for ${draft.assignments.length} matches`
                        )}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
