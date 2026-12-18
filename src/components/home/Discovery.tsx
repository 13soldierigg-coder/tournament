import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  Grid2X2,
  List,
  MapPin,
  Radio,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useLanguage } from '@/i18n';
import { useAuth } from '@/lib/context/AuthContext';
import { Tournament, cover, detailUrl, dates, locationOf, normalize } from './tournaments';
import type { useHomeFeed } from './useHomeFeed';
import s from './home.module.css';

type Feed = ReturnType<typeof useHomeFeed>;
type SearchValues = { query: string; area: string; month: string };
export const blank: SearchValues = { query: '', area: '', month: '' };

export function SearchBar({
  tournaments,
  values,
  change,
  submit,
}: {
  tournaments: Tournament[];
  values: SearchValues;
  change: (next: SearchValues) => void;
  submit: () => void;
}) {
  const en = useLanguage().locale === 'en';
  const locations = Array.from(
    new Set(tournaments.map((t) => locationOf(t, en)).filter(Boolean))
  ).sort();
  const months = Array.from(
    new Set(tournaments.map((t) => t.startDate.slice(0, 7)).filter(Boolean))
  ).sort();
  const placeholder = en ? 'Tournament or club name' : 'Tên giải hoặc CLB';
  const search = en ? 'Search' : 'Tìm giải';
  return (
    <form
      role="search"
      className={s.search}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label className={s.query}>
        <Search />
        <input
          type="search"
          aria-label={placeholder}
          placeholder={placeholder}
          value={values.query}
          onChange={(e) => change({ ...values, query: e.target.value })}
        />
      </label>
      <label className={s.select}>
        <MapPin />
        <select
          aria-label={en ? 'Area' : 'Khu vực'}
          value={values.area}
          onChange={(e) => change({ ...values, area: e.target.value })}
        >
          <option value="">{en ? 'Area' : 'Khu vực'}</option>
          {locations.map((area) => (
            <option key={area}>{area}</option>
          ))}
        </select>
        <ChevronDown />
      </label>
      <label className={s.select}>
        <CalendarDays />
        <select
          aria-label={en ? 'Month' : 'Thời gian'}
          value={values.month}
          onChange={(e) => change({ ...values, month: e.target.value })}
        >
          <option value="">{en ? 'Date' : 'Thời gian'}</option>
          {months.map((month) => (
            <option key={month} value={month}>
              {month.split('-').reverse().join('/')}
            </option>
          ))}
        </select>
        <ChevronDown />
      </label>
      <button className={s.primary} aria-label={search}>
        <span>{search}</span>
        <ArrowRight />
      </button>
    </form>
  );
}

type Props = Pick<Feed, 'tournaments' | 'state' | 'reload' | 'preview'> & {
  applied: SearchValues;
  clear: () => void;
  showScores: (id: string) => void;
};

export function Discovery({
  tournaments,
  state,
  reload,
  preview,
  applied,
  clear,
  showScores,
}: Props) {
  const en = useLanguage().locale === 'en';
  const { user, isOrganizer, isAdmin, isLoading } = useAuth();
  const showCreate = isOrganizer || isAdmin || (!isLoading && !user);
  const [status, setStatus] = useState('all');
  const [view, setView] = useState<'auto' | 'list' | 'grid'>('auto');
  const [expanded, setExpanded] = useState(false);
  const [filters, setFilters] = useState(false);
  const [order, setOrder] = useState('default');
  const labels = {
    all: en ? 'All' : 'Tất cả',
    registration_open: en ? 'Open' : 'Mở đăng ký',
    in_progress: en ? 'Live' : 'Đang diễn ra',
    completed: en ? 'Finished' : 'Đã kết thúc',
    registration_closed: en ? 'Closed' : 'Đã đóng đăng ký',
  };
  const query = normalize(applied.query);
  const results = tournaments.filter((t) => {
    const text = [
      t.nameVi,
      t.nameEn,
      t.organizerVi,
      t.organizerEn,
      t.venueVi,
      t.venueEn,
      t.addressVi,
      t.addressEn,
    ].join(' ');
    return (
      (status === 'all' ||
        status === t.status ||
        (status === 'completed' && t.status === 'archived')) &&
      (!applied.area || locationOf(t, en) === applied.area) &&
      t.startDate.startsWith(applied.month) &&
      (!query || normalize(text).includes(query))
    );
  });
  if (order !== 'default') {
    results.sort((a, b) => a.startDate.localeCompare(b.startDate) * (order === 'asc' ? 1 : -1));
  }
  function reset() {
    setStatus('all');
    setOrder('default');
    setExpanded(false);
    clear();
  }
  const filterLabel = en ? 'Filters' : 'Bộ lọc';
  const hasFilters = Boolean(
    query || applied.area || applied.month || status !== 'all' || order !== 'default'
  );
  const listLabel = en ? 'List view' : 'Dạng danh sách';
  const gridLabel = en ? 'Grid view' : 'Dạng lưới';
  return (
    <section id="tournament-hub" className={s.discovery} aria-labelledby="discovery-title">
      <div className={s.sectionHead}>
        <h2 id="discovery-title">{en ? 'Explore tournaments' : 'Khám phá giải đấu'}</h2>
        <button
          className={s.filterButton}
          aria-label={filterLabel}
          aria-expanded={filters}
          onClick={() => setFilters(!filters)}
        >
          <SlidersHorizontal />
          <span>{filterLabel}</span>
        </button>
        <div className={s.toggle}>
          <button
            title={gridLabel}
            aria-label={gridLabel}
            aria-pressed={view !== 'list'}
            onClick={() => setView('grid')}
          >
            <Grid2X2 />
          </button>
          <button
            title={listLabel}
            aria-label={listLabel}
            aria-pressed={view === 'list'}
            onClick={() => setView('list')}
          >
            <List />
          </button>
        </div>
      </div>
      <div className={s.tabs}>
        {(['all', 'registration_open', 'in_progress', 'completed'] as const).map((key) => (
          <button
            key={key}
            aria-pressed={status === key}
            onClick={() => {
              setStatus(key);
              setExpanded(false);
            }}
          >
            {labels[key]}
          </button>
        ))}
      </div>
      {filters && (
        <div className={s.options}>
          <label>
            {en ? 'Status' : 'Trạng thái'}
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              {Object.entries(labels).map(([id, text]) => (
                <option value={id} key={id}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          <label>
            {en ? 'Order' : 'Sắp xếp'}
            <select value={order} onChange={(e) => setOrder(e.target.value)}>
              <option value="default">{en ? 'Default' : 'Mặc định'}</option>
              <option value="asc">{en ? 'Earliest first' : 'Ngày thi đấu tăng dần'}</option>
              <option value="desc">{en ? 'Latest first' : 'Ngày thi đấu giảm dần'}</option>
            </select>
          </label>
        </div>
      )}
      {preview && (
        <p className={s.note}>
          {en
            ? 'Sample tournaments · Registration is disabled'
            : 'Dữ liệu minh họa · Không nhận đăng ký'}
        </p>
      )}
      {hasFilters && (
        <div className={s.summary} role="status">
          <span>
            {[
              results.length + (en ? ' tournaments' : ' giải đấu'),
              applied.query,
              applied.area,
              applied.month,
              status === 'registration_closed' && labels.registration_closed,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <button onClick={reset}>
            <X />
            {en ? 'Clear filters' : 'Xóa bộ lọc'}
          </button>
        </div>
      )}
      {state !== 'ready' || !results.length ? (
        <div className={s.empty} role="status">
          {state === 'loading' ? (
            en ? (
              'Loading tournaments…'
            ) : (
              'Đang tải giải đấu…'
            )
          ) : state === 'error' ? (
            <>
              {en ? 'Cannot load tournaments.' : 'Chưa tải được danh sách giải.'}
              <button onClick={reload}>{en ? 'Retry' : 'Thử lại'}</button>
            </>
          ) : hasFilters ? (
            en ? (
              'No matches. Try another name, area or date.'
            ) : (
              'Không tìm thấy giải phù hợp. Hãy thử tên, khu vực hoặc tháng khác.'
            )
          ) : (
            <>
              {en ? 'No tournaments published yet.' : 'Chưa có giải đấu được công bố.'}
              {showCreate && (
                <Link href="/admin/tournaments/create">
                  {en ? 'Create tournament' : 'Tạo giải đấu'} <ArrowRight />
                </Link>
              )}
            </>
          )}
        </div>
      ) : (
        <div className={s.cards} data-view={view}>
          {results.slice(0, expanded ? undefined : 3).map((t) => {
            const live = t.status === 'in_progress';
            const open = !t.sample && t.status === 'registration_open';
            const name = en ? t.nameEn : t.nameVi;
            const url = detailUrl(t);
            const detail = en ? 'Details' : 'Chi tiết';
            return (
              <article key={t.id} className={s.card}>
                <div className={s.photo}>
                  <img
                    src={cover(t)}
                    alt=""
                    loading="lazy"
                    onError={(e) => {
                      e.currentTarget.src = '/home/arena.webp';
                    }}
                  />
                  <span data-status={t.status}>
                    {live && <Radio />}
                    {live
                      ? en
                        ? 'Live'
                        : 'Trực tiếp'
                      : labels[t.status === 'archived' ? 'completed' : t.status]}
                  </span>
                </div>
                <div className={s.cardBody}>
                  <h3>
                    <Link href={url}>{name}</Link>
                  </h3>
                  <p>
                    <CalendarDays />
                    {dates(t)}
                  </p>
                  <p>
                    <MapPin />
                    {locationOf(t, en) || (en ? 'Venue pending' : 'Chờ cập nhật địa điểm')}
                  </p>
                  {live ? (
                    <button className={s.action} onClick={() => showScores(t.id)}>
                      {en ? 'Live scores' : 'Xem tỷ số'}
                      <ArrowRight />
                    </button>
                  ) : (
                    <Link className={s.action} href={url + (open ? '/register' : '')}>
                      {open ? (en ? 'Register' : 'Đăng ký') : detail}
                      <ArrowRight />
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {results.length > 3 && (
        <button className={s.more} onClick={() => setExpanded(!expanded)}>
          {expanded
            ? en
              ? 'Show less'
              : 'Thu gọn'
            : en
              ? 'Show all tournaments'
              : 'Xem tất cả giải đấu'}
          <ArrowRight />
        </button>
      )}
    </section>
  );
}
