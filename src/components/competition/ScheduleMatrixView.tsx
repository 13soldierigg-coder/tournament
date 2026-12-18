'use client';

import { useMemo, useState } from 'react';
import { CalendarRange, ChevronDown, ChevronUp } from 'lucide-react';
import type { MockEvent } from '@/data/mockTournaments';
import type { Details } from '@/components/tournaments/public/details';
import type { Board } from './engine';
import { buildLiveScheduleMatrix } from './diagram';
import s from './competition.module.css';

type Props = {
  tour: Details;
  board: Board;
  currentEventId: string;
  en: boolean;
  onSelectMatch: (eventId: string, matchId: string) => void;
};

export default function ScheduleMatrixView({
  tour,
  board,
  currentEventId,
  en,
  onSelectMatch,
}: Props) {
  const tr = (vi: string, eng: string) => (en ? eng : vi);
  const [open, setOpen] = useState(true);
  const [scopeFilter, setScopeFilter] = useState<'all' | 'current'>('all');

  const matrix = useMemo(
    () =>
      buildLiveScheduleMatrix({
        board,
        events: tour.events,
        filterEventId: scopeFilter === 'current' ? currentEventId : null,
      }),
    [board, tour.events, scopeFilter, currentEventId]
  );

  if (!matrix || matrix.allScheduledCount === 0) {
    return null;
  }

  const currentEv = tour.events.find((e) => e.id === currentEventId);
  const isMultiDay =
    Boolean(matrix.firstStartVn && matrix.lastEndVn) &&
    matrix.firstStartVn!.slice(0, 10) !== matrix.lastEndVn!.slice(0, 10);

  const rangeText =
    matrix.firstStartVn && matrix.lastEndVn
      ? isMultiDay
        ? `${matrix.firstStartVn.replace('T', ' ')} – ${matrix.lastEndVn.replace('T', ' ')}`
        : `${matrix.firstStartVn.slice(11, 16)} – ${matrix.lastEndVn.slice(11, 16)} (${matrix.firstStartVn.slice(0, 10)})`
      : '';

  const statusTag = (status: string, label: string) => {
    if (status === 'in_progress') return tr('Trực tiếp', 'Live');
    if (status === 'completed') return tr('Đã xong', 'Final');
    return label;
  };

  return (
    <section
      className={s.panel}
      aria-label={tr('Bảng tổng thể lịch sân và khung giờ', 'Master court & time schedule')}
    >
      <div className={s.autoHead}>
        <div>
          <h2>
            <CalendarRange size={18} />
            <span>{tr('Bảng tổng thể lịch sân & khung giờ', 'Master Court & Time Schedule')}</span>
          </h2>
          <p className={s.autoSub}>
            {matrix.filteredScheduledCount > 0
              ? tr(
                  `${matrix.filteredScheduledCount} trận đã xếp trên ${matrix.usedCourts.length} sân · ${rangeText} · ${matrix.completedCount}/${matrix.filteredScheduledCount} đã xong${matrix.liveCount > 0 ? ` · ${matrix.liveCount} đang đấu` : ''}`,
                  `${matrix.filteredScheduledCount} scheduled across ${matrix.usedCourts.length} courts · ${rangeText} · ${matrix.completedCount}/${matrix.filteredScheduledCount} completed${matrix.liveCount > 0 ? ` · ${matrix.liveCount} live` : ''}`
                )
              : tr(
                  `Chưa có trận nào được xếp giờ cho nội dung ${currentEv?.nameVi || ''}.`,
                  `No matches scheduled yet for ${currentEv?.nameEn || ''}.`
                )}
          </p>
        </div>

        <div className={s.matrixHeaderActions}>
          {tour.events.length > 1 && (
            <div
              className={s.scopeTabs}
              role="group"
              aria-label={tr('Lọc phạm vi bảng lịch sân', 'Filter schedule overview')}
            >
              <button
                type="button"
                aria-pressed={scopeFilter === 'all'}
                onClick={() => setScopeFilter('all')}
              >
                {tr(`Toàn giải (${matrix.allScheduledCount})`, `All (${matrix.allScheduledCount})`)}
              </button>
              <button
                type="button"
                aria-pressed={scopeFilter === 'current'}
                onClick={() => setScopeFilter('current')}
              >
                {en ? currentEv?.nameEn || currentEventId : currentEv?.nameVi || currentEventId}
              </button>
            </div>
          )}

          <button
            type="button"
            className={s.autoToggleBtn}
            aria-expanded={open}
            onClick={() => setOpen((prev) => !prev)}
          >
            <span>{open ? tr('Thu gọn bảng', 'Collapse') : tr('Mở bảng lịch', 'Expand')}</span>
            {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
      </div>

      {open && matrix.rows.length > 0 && (
        <div className={s.matrixBody}>
          <div className={s.matrixWrap}>
            <table className={s.matrixTable}>
              <thead>
                <tr>
                  <th>{tr('Khung giờ', 'Time')}</th>
                  {matrix.usedCourts.map((c) => (
                    <th key={c}>
                      {tr('Sân ', 'Court ')}
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.rows.map((slot) => (
                  <tr key={slot.vnDateTime}>
                    <td className={s.matrixTimeCell}>
                      <strong>
                        {slot.vnDateTime.slice(11, 16)}–{slot.endVnTime}
                      </strong>
                      {isMultiDay && <small>{slot.vnDateTime.slice(5, 10)}</small>}
                    </td>
                    {matrix.usedCourts.map((c) => {
                      const items = slot.byCourt[c];
                      if (!items || items.length === 0) {
                        return (
                          <td key={c} className={s.matrixEmpty}>
                            —
                          </td>
                        );
                      }
                      return (
                        <td key={c} className={s.matrixTd}>
                          <div className={s.matrixStack}>
                            {items.map((cell) => (
                              <button
                                key={cell.id}
                                type="button"
                                className={s.matrixCellBtn}
                                data-status={cell.status}
                                onClick={() => onSelectMatch(cell.eventId, cell.id)}
                                title={tr(
                                  'Bấm để nhảy tới trận đấu này bên dưới',
                                  'Jump to this match below'
                                )}
                              >
                                <span className={s.matrixCellTop}>
                                  <b>
                                    {en ? cell.eventNameEn : cell.eventNameVi} · #{cell.matchNumber}
                                  </b>
                                  {cell.status === 'in_progress' && (
                                    <em className={s.matrixLiveTag}>{tr('Trực tiếp', 'Live')}</em>
                                  )}
                                  {cell.status === 'completed' && (
                                    <em className={s.matrixDoneTag}>{tr('Xong', 'Final')}</em>
                                  )}
                                </span>

                                <div className={s.matrixTeams}>
                                  <span data-win={cell.winnerSide === 'a' ? 'true' : undefined}>
                                    {cell.teamAName}
                                  </span>
                                  <small className={s.matrixVs}>vs</small>
                                  <span data-win={cell.winnerSide === 'b' ? 'true' : undefined}>
                                    {cell.teamBName}
                                  </span>
                                </div>

                                <span className={s.matrixCellMeta}>
                                  {cell.scoreText
                                    ? `${statusTag(cell.status, cell.label)} · ${cell.scoreText}`
                                    : cell.label}
                                </span>
                              </button>
                            ))}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
