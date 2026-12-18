import type { MockTournament } from '@/data/mockTournaments';
import type { GameScore, TournamentMatch } from '@/types/database';
import { createClient } from '@/lib/supabase/client';
import { isSupabaseConfigured } from '@/lib/services/tournamentService';

export type Tournament = Pick<
  MockTournament,
  | 'id'
  | 'slug'
  | 'nameVi'
  | 'nameEn'
  | 'organizerVi'
  | 'organizerEn'
  | 'status'
  | 'venueVi'
  | 'venueEn'
  | 'addressVi'
  | 'addressEn'
  | 'startDate'
  | 'endDate'
  | 'bannerUrl'
> & { sample?: boolean };

export type Court = {
  id: string;
  tournamentId: string;
  court: string;
  round: string;
  event: string;
  teams: [string, string];
  games: GameScore[];
};

function example(
  name: string,
  city: string,
  status: Tournament['status'],
  start: string,
  end: string,
  photo: string
): Tournament {
  return {
    id: photo,
    slug: 'demo-' + normalize(name).replace(/ /g, '-'),
    sample: true,
    status,
    startDate: start,
    endDate: end,
    nameVi: name,
    nameEn: name,
    venueVi: city,
    venueEn: city,
    addressVi: city,
    addressEn: city,
    organizerVi: 'CLB ' + city,
    organizerEn: city + ' Club',
    bannerUrl: '/home/' + photo + '.webp',
  };
}

export const samples = [
  example(
    'Sài Gòn Cup 2027',
    'TP. Hồ Chí Minh',
    'registration_open',
    '2027-01-09',
    '2027-01-10',
    'shuttle'
  ),
  example(
    'Đà Nẵng Masters 2027',
    'Đà Nẵng',
    'registration_open',
    '2027-01-23',
    '2027-01-24',
    'doubles'
  ),
  example('Hà Nội Open 2026', 'Hà Nội', 'in_progress', '2026-12-15', '2026-12-16', 'arena'),
];

export const sampleCourt: Court = {
  id: 'preview',
  tournamentId: 'arena',
  court: '04',
  round: 'Bán kết',
  event: 'Đôi nam',
  teams: ['Minh / Hoàng', 'Tuấn / Nam'],
  games: [
    { scoreA: 21, scoreB: 19 },
    { scoreA: 18, scoreB: 21 },
    { scoreA: 17, scoreB: 15 },
  ],
};

export function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

export function cover(tour: Tournament) {
  if (tour.bannerUrl) return tour.bannerUrl;
  const index = Array.from(tour.slug).reduce((n, c) => n + c.charCodeAt(0), 0) % 3;
  return '/home/' + ['doubles', 'shuttle', 'arena'][index] + '.webp';
}

export function detailUrl(tour: Tournament) {
  return (tour.sample ? '/preview/' : '/tournaments/') + encodeURIComponent(tour.slug);
}

export function locationOf(tour: Tournament, en: boolean) {
  const address = en ? tour.addressEn : tour.addressVi;
  const venue = en ? tour.venueEn : tour.venueVi;
  return address && !['viet nam', 'vietnam'].includes(normalize(address))
    ? address
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
        .at(-1) || venue
    : venue;
}

export function dates(tour: Tournament) {
  const start = tour.startDate.slice(0, 10);
  const end = (tour.endDate || tour.startDate).slice(0, 10);
  const format = (day: string) => day.split('-').reverse().join('/');
  if (!start || start === end) return format(start);
  return (
    (start.slice(0, 7) === end.slice(0, 7) ? start.slice(-2) : format(start)) + '–' + format(end)
  );
}

type MatchRow = Pick<
  TournamentMatch,
  | 'id'
  | 'tournament_id'
  | 'court_info'
  | 'round_name'
  | 'game_scores'
  | 'sets_a'
  | 'sets_b'
  | 'points_a'
  | 'points_b'
  | 'placeholder_entry1'
  | 'placeholder_entry2'
> & {
  first: { name: string } | null;
  second: { name: string } | null;
  event: { name: string } | null;
};

// The draw editor supplies demo matches when empty. The public feed must only show active matches.
export async function loadCourts(ids: string[]): Promise<Court[]> {
  if (!ids.length || !isSupabaseConfigured()) return [];
  const { data, error } = await createClient()
    .from('tournament_matches')
    .select(
      `id, tournament_id, court_info, round_name, game_scores, sets_a, sets_b,
      points_a, points_b, placeholder_entry1, placeholder_entry2,
      first:tournament_entries!entry1_id(name), second:tournament_entries!entry2_id(name),
      event:tournament_events(name)`
    )
    .in('tournament_id', ids)
    .eq('status', 'in_progress')
    .order('court_info')
    .order('id')
    .returns<MatchRow[]>();
  if (error) throw error;
  return (data ?? []).map((row): Court => ({
    id: row.id,
    tournamentId: row.tournament_id,
    court: (row.court_info || '').replace(/^(sân|court)\s*/i, ''),
    round: row.round_name || '',
    event: row.event?.name || '',
    teams: [
      row.first?.name || row.placeholder_entry1 || 'A',
      row.second?.name || row.placeholder_entry2 || 'B',
    ],
    games: [
      ...(row.game_scores || []).slice(0, row.sets_a + row.sets_b),
      { scoreA: row.points_a, scoreB: row.points_b },
    ],
  }));
}
