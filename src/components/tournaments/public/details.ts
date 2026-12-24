import type { MockTournament, MockEvent } from '@/data/mockTournaments';
import { samples, sampleCourt, type Court } from '@/components/home/tournaments';
import { getStoredRegistrations } from '@/lib/services/registrationService';
import { createClient } from '@/lib/supabase/client';
import { isSupabaseConfigured } from '@/lib/services/tournamentService';
import type { MatchStatus, TournamentMatch } from '@/types/database';

export type Details = MockTournament & { sample?: boolean };
export type Entry = {
  id: string;
  event_id: string;
  name: string;
  club: string | null;
  entry_kind?: 'team' | 'individual';
  gender?: 'male' | 'female' | null;
};
export type Fixture = Court & { eventId: string; status: MatchStatus; time: string | null };
export type Activity = { entries: Entry[]; fixtures: Fixture[] };

export function previewDetails(slug: string): Details | undefined {
  if (process.env.NODE_ENV !== 'development') return;
  const t = samples.find((t) => t.slug === slug);
  if (!t) return;
  const venue =
    t.id === 'shuttle'
      ? 'Nhà thi đấu Phú Thọ'
      : t.id === 'doubles'
        ? 'Cung Thể thao Tiên Sơn'
        : 'Nhà thi đấu Cầu Giấy';
  const events: MockEvent[] = [
    {
      id: 'md',
      eventType: 'md',
      nameVi: 'Đôi nam',
      nameEn: 'Men’s doubles',
      entryFee: 500000,
      maxEntries: 32,
      currentEntries: 0,
      format: 'group_knockout',
    },
    {
      id: 'xd',
      eventType: 'xd',
      nameVi: 'Đôi nam nữ',
      nameEn: 'Mixed doubles',
      entryFee: 400000,
      maxEntries: 24,
      currentEntries: 0,
      format: 'group_knockout',
    },
    {
      id: 'ws',
      eventType: 'ws',
      nameVi: 'Đơn nữ',
      nameEn: 'Women’s singles',
      entryFee: 200000,
      maxEntries: 16,
      currentEntries: 0,
      format: 'knockout',
    },
  ];
  return {
    ...t,
    venueVi: venue,
    venueEn: venue,
    events,
    courtsCount: 8,
    totalPrizePool: 0,
    prizeStructure: [],
    registrationDeadline:
      t.id === 'shuttle' ? '2027-01-02' : t.id === 'doubles' ? '2027-01-16' : '2026-12-08',
    descriptionVi:
      'Giải cầu lông phong trào dành cho các câu lạc bộ và vận động viên tự do. Mỗi vận động viên được tham gia tối đa hai nội dung.',
    descriptionEn:
      'An amateur competition for clubs and independent players. Each player may enter up to two events.',
    regulationsVi: [
      'Có mặt tại sân trước giờ thi đấu 30 phút để điểm danh.',
      'Mỗi trận thi đấu tối đa 3 ván. Bên thắng 2 ván sẽ thắng trận.',
      'Mang giày đế không để lại vết trên mặt sân.',
    ],
    regulationsEn: [
      'Check in 30 minutes before your match.',
      'Matches are best of three games.',
      'Wear non-marking court shoes.',
    ],
  };
}

function previewActivity(t: Details): Activity {
  const pairs = ['Minh / Hoàng', 'Tuấn / Nam', 'An / Huy', 'Hà / Khánh'];
  const entries = pairs.map((name, i) => ({
    id: String(i),
    event_id: 'md',
    name,
    club: i % 2 ? 'CLB Sao Mai' : 'CLB Thanh Xuân',
  }));
  const fixtures: Fixture[] =
    t.status === 'in_progress'
      ? [
          { ...sampleCourt, status: 'in_progress', eventId: 'md', time: null },
          {
            ...sampleCourt,
            id: 'semi-2',
            court: '05',
            teams: [pairs[2], pairs[3]],
            games: [],
            status: 'ready',
            eventId: 'md',
            time: t.endDate + 'T09:00:00+07:00',
          },
        ]
      : [];
  return { entries, fixtures };
}

async function fetchPublicEntries(
  db: ReturnType<typeof createClient>,
  tournamentId: string
): Promise<{ data: Entry[] | null; error: unknown }> {
  const rpcRes = await db.rpc('list_public_vt_entries', { p_tournament: tournamentId });
  if (!rpcRes.error) {
    const rows = ([...(rpcRes.data ?? [])] as Entry[]).sort((a, b) => {
      const rankA = a.entry_kind === 'individual' ? 1 : 0;
      const rankB = b.entry_kind === 'individual' ? 1 : 0;
      if (rankA !== rankB) return rankA - rankB;
      return a.name.localeCompare(b.name, 'vi');
    });
    return { data: rows, error: null };
  }
  const rpcCode =
    typeof rpcRes.error === 'object' && rpcRes.error && 'code' in rpcRes.error
      ? String((rpcRes.error as { code?: unknown }).code || '')
      : '';
  if (rpcCode !== 'PGRST202') {
    return { data: null, error: rpcRes.error };
  }
  return db
    .from('tournament_entries')
    .select('id,event_id,name,club')
    .eq('tournament_id', tournamentId)
    .eq('status', 'confirmed')
    .order('name')
    .returns<Entry[]>();
}

export const isLocal = (t: Details) => !isSupabaseConfigured() || t.id.startsWith('tour-');
export async function loadActivity(t: Details): Promise<Activity> {
  if (t.sample) return previewActivity(t);
  if (isLocal(t)) {
    const entries = getStoredRegistrations()
      .filter((r) => r.tournamentId === t.id && r.status === 'confirmed')
      .map((r) => ({ id: r.id, event_id: r.eventId, name: r.teamName, club: r.club ?? null }));
    return { entries, fixtures: [] };
  }
  const db = createClient();
  type Row = Pick<
    TournamentMatch,
    | 'id'
    | 'event_id'
    | 'status'
    | 'court_info'
    | 'match_time'
    | 'round_name'
    | 'entry1_id'
    | 'entry2_id'
    | 'placeholder_entry1'
    | 'placeholder_entry2'
    | 'game_scores'
    | 'points_a'
    | 'points_b'
  >;
  const [roster, games] = await Promise.all([
    fetchPublicEntries(db, t.id),
    db
      .from('tournament_matches')
      .select(
        'id,event_id,status,court_info,match_time,round_name,entry1_id,entry2_id,placeholder_entry1,placeholder_entry2,game_scores,points_a,points_b'
      )
      .eq('tournament_id', t.id)
      .neq('status', 'cancelled')
      .order('match_number')
      .returns<Row[]>(),
  ]);
  if (roster.error || games.error) throw roster.error || games.error;
  const entries = roster.data ?? [];
  const names = new Map(
    entries.filter((e) => e.entry_kind !== 'individual').map((e) => [e.id, e.name])
  );
  const fixtures = (games.data ?? []).map((m): Fixture => ({
    id: m.id,
    eventId: m.event_id,
    tournamentId: t.id,
    time: m.match_time,
    status: m.status,
    court: (m.court_info || '').replace(/^(sân|court)\s*/i, ''),
    round: m.round_name || '',
    event: t.events.find((e) => e.id === m.event_id)?.nameVi || '',
    teams: [
      names.get(m.entry1_id || '') || m.placeholder_entry1 || '—',
      names.get(m.entry2_id || '') || m.placeholder_entry2 || '—',
    ],
    games: [
      ...(m.game_scores ?? []),
      ...(m.status === 'in_progress' ? [{ scoreA: m.points_a, scoreB: m.points_b }] : []),
    ],
  }));
  return { entries, fixtures };
}

export function calendarFile(t: Details, en: boolean) {
  const escape = (text: string) =>
    text
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/([,;])/g, '\\$1');
  const end = new Date((t.endDate || t.startDate).slice(0, 10) + 'T00:00:00Z');
  end.setUTCDate(end.getUTCDate() + 1);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//VT Badminton//Tournaments//VI',
    'BEGIN:VEVENT',
    'UID:' + escape(t.id) + '@vtbadminton',
    'DTSTAMP:' + stamp,
    'DTSTART;VALUE=DATE:' + t.startDate.slice(0, 10).replaceAll('-', ''),
    'DTEND;VALUE=DATE:' + end.toISOString().slice(0, 10).replaceAll('-', ''),
    'SUMMARY:' +
      (t.sample ? (en ? '[Demo] ' : '[Minh họa] ') : '') +
      escape(en ? t.nameEn : t.nameVi),
    'LOCATION:' + escape(en ? t.venueEn : t.venueVi),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ];
  return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(lines.join('\r\n'));
}
