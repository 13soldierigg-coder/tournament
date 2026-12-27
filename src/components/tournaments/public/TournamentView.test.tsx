import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TournamentView from './TournamentView';
import type { Board } from '@/components/competition/engine';
import type { Activity, Details } from './details';

const defaultBoard = {
  published: false,
  teams: [
    { id: 't1', event: 'ev-md', name: 'Thạnh / Phước (ĐĐ)', members: ['a1', 'a2'] },
    { id: 't2', event: 'ev-md', name: 'Lăng / Cường', members: ['a3', 'a4'] },
    { id: 't3', event: 'ev-xd', name: 'Thạnh / Huyền', members: ['a5', 'a6'] },
    { id: 't4', event: 'ev-xd', name: 'Cường / Vân', members: ['a7', 'a8'] },
  ],
  matches: [
    {
      id: 'm-md-1',
      event: 'ev-md',
      stage: 'group',
      round: 1,
      position: 0,
      number: 1,
      group: 'A',
      label: 'Bảng A · Vòng 1',
      a: 't1',
      b: 't2',
      games: [],
      pa: 0,
      pb: 0,
      version: 1,
      status: 'ready',
      bye: false,
      court: 1,
      time: '2026-12-27T14:00:00+07:00',
      minutes: 15,
    },
    {
      id: 'm-xd-1',
      event: 'ev-xd',
      stage: 'group',
      round: 1,
      position: 0,
      number: 1,
      group: 'A',
      label: 'Bảng A · Vòng 1',
      a: 't3',
      b: 't4',
      games: [],
      pa: 0,
      pb: 0,
      version: 1,
      status: 'ready',
      bye: false,
      court: 2,
      time: '2026-12-27T14:25:00+07:00',
      minutes: 15,
    },
  ],
} as Board;

const mocks = vi.hoisted(() => ({
  slug: 'giai-nhom-vt',
  tour: null as unknown as Details,
  activity: null as unknown as Activity,
  board: null as unknown as Board,
}));

const defaultTour = {
  id: 'tour-1',
  slug: 'giai-nhom-vt',
  nameVi: 'Giải Tổng Kết Cuối Năm - Nhóm VT',
  nameEn: 'Year-End VT Tournament',
  organizerVi: 'VT',
  organizerEn: 'VT',
  status: 'registration_closed',
  startDate: '2026-12-27',
  endDate: '2026-12-27',
  venueVi: 'Sân VT',
  venueEn: 'VT Arena',
  addressVi: 'VT',
  addressEn: 'VT',
  totalPrizePool: 0,
  descriptionVi: '',
  descriptionEn: '',
  regulationsVi: [],
  regulationsEn: [],
  prizeStructure: [],
  courtsCount: 4,
  events: [
    {
      id: 'ev-md',
      nameVi: 'Đôi Nam',
      nameEn: "Men's Doubles",
      eventType: 'md',
      entryFee: 100000,
      maxEntries: 8,
      currentEntries: 4,
      format: 'group_knockout',
    },
    {
      id: 'ev-xd',
      nameVi: 'Đôi Nam Nữ',
      nameEn: 'Mixed Doubles',
      eventType: 'xd',
      entryFee: 100000,
      maxEntries: 8,
      currentEntries: 4,
      format: 'group_knockout',
    },
  ],
} as Details;

const defaultActivity = {
  entries: [
    { id: 't1', event_id: 'ev-md', name: 'Thạnh / Phước (ĐĐ)', club: null },
    { id: 't2', event_id: 'ev-md', name: 'Lăng / Cường', club: null },
    { id: 't3', event_id: 'ev-xd', name: 'Thạnh / Huyền', club: null },
    { id: 't4', event_id: 'ev-xd', name: 'Cường / Vân', club: null },
  ],
  fixtures: [
    {
      id: 'm-md-1',
      eventId: 'ev-md',
      tournamentId: 'tour-1',
      time: '2026-12-27T14:00:00+07:00',
      status: 'ready',
      court: '1',
      round: 'Bảng A · Vòng 1',
      event: 'Đôi Nam',
      teams: ['Thạnh / Phước (ĐĐ)', 'Lăng / Cường'],
      games: [],
    },
  ],
} as Activity;

vi.mock('next/navigation', () => ({
  useParams: () => ({ slug: mocks.slug }),
}));

vi.mock('@/i18n', () => ({
  useLanguage: () => ({ locale: 'vi', setLocale: vi.fn() }),
}));

vi.mock('@/lib/context/AuthContext', () => ({
  useAuth: () => ({ user: null, isAdmin: false, isOrganizer: false }),
}));

vi.mock('@/components/home/PublicLayout', () => ({
  PublicLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/lib/services/tournamentService', () => ({
  isSupabaseConfigured: () => true,
  getOrganizerProfileIdForUser: vi.fn(async () => null),
  getTournamentBySlug: vi.fn(async () => mocks.tour),
}));

vi.mock('@/lib/services/scoringService', () => ({
  subscribeToTournamentMatches: vi.fn(() => () => {}),
}));

vi.mock('@/components/competition/store', () => ({
  loadBoard: vi.fn(async () => mocks.board),
}));

vi.mock('./details', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./details')>();
  return {
    ...actual,
    loadActivity: vi.fn(async () => mocks.activity),
  };
});

describe('TournamentView fixtures & diagram integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.tour = defaultTour;
    mocks.activity = defaultActivity;
    mocks.board = defaultBoard;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows master schedule matrix, per-event diagram, and clear sidebar CTA to athletes in Lịch & tỷ số', async () => {
    render(<TournamentView />);

    expect(
      await screen.findByRole('link', { name: 'Lịch sân, Sơ đồ & Tỷ số' })
    ).toBeInTheDocument();

    const scheduleButtons = await screen.findAllByRole('button', { name: /Xem lịch & sơ đồ/i });
    expect(scheduleButtons).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Lịch & tỷ số' }));

    expect(await screen.findByText('Bảng tổng thể lịch sân & khung giờ')).toBeInTheDocument();
    expect(screen.getByText('Sơ đồ thi đấu · Đôi Nam')).toBeInTheDocument();

    const xdSwitcher = screen.getByRole('group', { name: 'Chọn sơ đồ theo nội dung' });
    fireEvent.click(
      Array.from(xdSwitcher.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Đôi Nam Nữ')
      )!
    );
    expect(screen.getByText('Sơ đồ thi đấu · Đôi Nam Nữ')).toBeInTheDocument();
  });

  it('splits approved unpaired Mixed Doubles athletes into VĐV Nam and VĐV Nữ columns and formats deadline DD/MM/YYYY HH:mm', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-26T10:00:00+07:00'));
    mocks.tour = {
      ...defaultTour,
      status: 'registration_open',
      registrationDeadline: '2026-12-26 16:59:59.999+00',
      events: [
        {
          id: 'ev-xd',
          nameVi: 'Đôi Nam - Nữ',
          nameEn: 'Mixed Doubles',
          eventType: 'xd',
          entryFee: 100000,
          maxEntries: 16,
          currentEntries: 0,
          format: 'group_knockout',
          pairingMode: 'draw_tiered',
          pairingPreset: 'xd_4_tier',
        },
      ],
    };
    mocks.activity = {
      entries: Array.from({ length: 16 }, (_, idx) => ({
        id: `reg-${idx + 1}`,
        event_id: 'ev-xd',
        name: `VĐV ${idx + 1}`,
        club: 'CLB VT',
        entry_kind: 'individual' as const,
        gender: idx < 8 ? ('male' as const) : ('female' as const),
      })),
      fixtures: [],
    };
    mocks.board = { published: false, teams: [], matches: [] };

    render(<TournamentView />);

    expect(await screen.findByText(/Đã duyệt 16\/32 VĐV \(16 đôi\)/)).toBeInTheDocument();
    expect(screen.getByText('26/12/2026 23:59')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đăng ký' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'VĐV' }));

    expect(
      await screen.findByText(
        '16 VĐV đã duyệt (8 Nam · 8 Nữ) · Sẽ ghép đôi khi BTC bốc thăm chia trình'
      )
    ).toBeInTheDocument();
    const maleHeading = screen.getByText('VĐV Nam');
    const femaleHeading = screen.getByText('VĐV Nữ');
    expect(within(maleHeading.parentElement!).getByText('8')).toBeInTheDocument();
    expect(within(femaleHeading.parentElement!).getByText('8')).toBeInTheDocument();
    expect(screen.getByText('VĐV 1')).toBeInTheDocument();
    expect(screen.getByText('VĐV 16')).toBeInTheDocument();
    expect(screen.getAllByText('Chờ ghép cặp')).toHaveLength(16);
  });
});
