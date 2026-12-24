import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registrationOpen } from '@/lib/registrationWindow';
import {
  buildVnDeadlineIso,
  ddMmYyyyToIso,
  extractVnDeadlineParts,
  formatVnDateTime,
  isoToDdMmYyyy,
  shiftIsoDate,
} from '@/lib/vnDateTime';
import { calendarFile, loadActivity, previewDetails, type Details } from './details';
import { samples, detailUrl } from '@/components/home/tournaments';

const dbMocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  entriesReturns: vi.fn(),
  matchesReturns: vi.fn(),
}));

vi.mock('@/lib/services/tournamentService', () => ({
  isSupabaseConfigured: () => true,
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    rpc: dbMocks.rpc,
    from: (table: string) => {
      if (table === 'tournament_entries') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  returns: dbMocks.entriesReturns,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'tournament_matches') {
        return {
          select: () => ({
            eq: () => ({
              neq: () => ({
                order: () => ({
                  returns: dbMocks.matchesReturns,
                }),
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  }),
}));

describe('Public tournament view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.matchesReturns.mockResolvedValue({ data: [], error: null });
  });

  it('treats date-only deadlines as inclusive in Vietnam', () => {
    const tour = { status: 'registration_open' as const, registrationDeadline: '2027-01-02' };
    expect(registrationOpen(tour, Date.parse('2027-01-02T16:59:59Z'))).toBe(true);
    expect(registrationOpen(tour, Date.parse('2027-01-02T17:00:00Z'))).toBe(false);
  });
  it('honors timestamps and closed states', () => {
    const deadline = '2027-01-02T13:15:00+07:00';
    expect(
      registrationOpen(
        { status: 'registration_open', registrationDeadline: deadline },
        Date.parse(deadline) + 1
      )
    ).toBe(false);
    expect(registrationOpen({ status: 'registration_closed' })).toBe(false);
    expect(registrationOpen({ status: 'registration_open' })).toBe(true);
    expect(registrationOpen({ status: 'registration_open', registrationDeadline: 'invalid' })).toBe(
      false
    );
  });
  it('keeps preview links separate and disables preview data outside development', () => {
    for (const sample of samples) {
      expect(detailUrl(sample)).toBe('/preview/' + sample.slug);
      expect(previewDetails(sample.slug)).toBeUndefined();
      expect(detailUrl({ ...sample, sample: false })).toBe('/tournaments/' + sample.slug);
    }
  });
  it('exports inclusive tournament days using an exclusive iCalendar end date', () => {
    const t = { ...samples[0], venueVi: 'Sân 1, khu A\nSảnh B', endDate: '2027-01-31' } as Details;
    const ics = decodeURIComponent(calendarFile(t, false));
    expect(ics).toContain('DTSTART;VALUE=DATE:20270109\r\nDTEND;VALUE=DATE:20270201');
    expect(ics).toContain('LOCATION:Sân 1\\, khu A\\nSảnh B');
    expect(ics).toContain('SUMMARY:[Minh họa]');
  });

  function makeTourDetails(id: string, events: Details['events'] = []): Details {
    return {
      id,
      slug: 'giai-test',
      nameVi: 'Giải Test',
      nameEn: 'Test Open',
      organizerVi: 'VT',
      organizerEn: 'VT',
      status: 'registration_open',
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
      events,
      courtsCount: 4,
      sample: false,
    };
  }

  it('loads approved tiered individual athletes alongside confirmed pairs and scopes match names to confirmed pairs', async () => {
    dbMocks.rpc.mockResolvedValue({
      data: [
        {
          id: 'reg-2',
          event_id: 'ev-xd',
          name: 'Vân',
          club: 'Tự do',
          entry_kind: 'individual',
          gender: 'female',
        },
        {
          id: 'pair-1',
          event_id: 'ev-md',
          name: 'Thạnh / Phước',
          club: 'VT',
          entry_kind: 'team',
          gender: null,
        },
        {
          id: 'reg-1',
          event_id: 'ev-xd',
          name: 'Ân',
          club: 'VT',
          entry_kind: 'individual',
          gender: 'male',
        },
      ],
      error: null,
    });
    dbMocks.matchesReturns.mockResolvedValue({
      data: [
        {
          id: 'match-1',
          event_id: 'ev-md',
          status: 'ready',
          court_info: 'Sân 1',
          match_time: null,
          round_name: 'Bảng A',
          entry1_id: 'pair-1',
          entry2_id: 'reg-1',
          placeholder_entry1: null,
          placeholder_entry2: 'Chờ cặp',
          game_scores: [],
          points_a: 0,
          points_b: 0,
        },
      ],
      error: null,
    });

    const tour = makeTourDetails('11111111-1111-1111-1111-111111111111', [
      {
        id: 'ev-md',
        nameVi: 'Đôi Nam',
        nameEn: 'Men Doubles',
        eventType: 'md',
        entryFee: 0,
        maxEntries: 16,
        currentEntries: 0,
        format: 'knockout',
      },
    ]);

    const activity = await loadActivity(tour);
    expect(dbMocks.rpc).toHaveBeenCalledWith('list_public_vt_entries', {
      p_tournament: '11111111-1111-1111-1111-111111111111',
    });
    expect(activity.entries.map((e) => e.id)).toEqual(['pair-1', 'reg-1', 'reg-2']);
    expect(activity.entries.map((e) => e.gender)).toEqual([null, 'male', 'female']);
    expect(activity.fixtures[0].teams).toEqual(['Thạnh / Phước', 'Chờ cặp']);
  });

  it('formats Vietnam deadlines deterministically as DD/MM/YYYY HH:mm and shifts default cutoff 1 day before start', () => {
    expect(formatVnDateTime('2026-12-26 16:59:59.999+00')).toBe('26/12/2026 23:59');
    expect(formatVnDateTime('2026-12-27')).toBe('27/12/2026');
    expect(isoToDdMmYyyy('2026-12-26')).toBe('26/12/2026');
    expect(ddMmYyyyToIso('26/12/2026')).toBe('2026-12-26');
    expect(ddMmYyyyToIso('31/02/2026')).toBeNull();
    expect(shiftIsoDate('2026-12-27', -1)).toBe('2026-12-26');
    expect(extractVnDeadlineParts('2026-12-26 16:59:59.999+00', '2026-12-27')).toEqual({
      date: '2026-12-26',
      time: '23:59',
    });
    expect(extractVnDeadlineParts(undefined, '2026-12-27')).toEqual({
      date: '2026-12-26',
      time: '23:59',
    });
    expect(buildVnDeadlineIso('2026-12-26', '23:59')).toBe('2026-12-26T23:59:59.999+07:00');
  });

  it('falls back to tournament_entries when list_public_vt_entries RPC is unavailable (PGRST202)', async () => {
    dbMocks.rpc.mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'Function not found' },
    });
    dbMocks.entriesReturns.mockResolvedValue({
      data: [{ id: 'pair-1', event_id: 'ev-md', name: 'A / B', club: 'VT' }],
      error: null,
    });

    const tour = makeTourDetails('22222222-2222-2222-2222-222222222222');

    const activity = await loadActivity(tour);
    expect(dbMocks.entriesReturns).toHaveBeenCalledTimes(1);
    expect(activity.entries).toEqual([
      { id: 'pair-1', event_id: 'ev-md', name: 'A / B', club: 'VT' },
    ]);
  });
});
