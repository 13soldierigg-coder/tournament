import { createClient } from '@/lib/supabase/client';
import { getTournamentBySlug } from '@/lib/services/tournamentService';
import { isLocal, previewDetails, type Details } from '@/components/tournaments/public/details';
import { getStoredRegistrations } from '@/lib/services/registrationService';
import {
  buildSampleRegistrations,
  type RegistrationRow,
} from '@/components/organizer/reconciliation';
import { isTieredPairingEvent, type CommittedPairItem } from '@/components/organizer/tieredPairing';
import {
  applyAction,
  applyBatchSchedule,
  applyResetDraw,
  type Action,
  type Board,
  type Match,
  type Team,
} from './engine';
import type { TournamentMatch } from '@/types/database';
import type { MockEvent } from '@/data/mockTournaments';

export const key = (t: Details) => 'vt-board:' + t.id + ':' + t.slug;
export async function loadTour(slug: string, preview: boolean, viewer: boolean) {
  let t: Details | undefined = preview
    ? previewDetails(slug)
    : await getTournamentBySlug(slug, { publicOnly: viewer });
  if (!t) throw Error('NOT_FOUND');
  if (preview && t.sample && typeof window !== 'undefined') {
    try {
      const overrides = JSON.parse(
        localStorage.getItem('vt-preview-events:v1:' + t.slug) || 'null'
      ) as Record<
        string,
        {
          pairing_mode?: 'fixed_pair' | 'draw_tiered';
          pairing_preset?: string;
          avoid_same_club?: boolean;
        }
      > | null;
      if (overrides) {
        t = {
          ...t,
          events: t.events.map((ev) => {
            const ov = overrides[ev.id];
            if (!ov) return ev;
            return {
              ...ev,
              pairingMode: ov.pairing_mode ?? ev.pairingMode,
              pairingPreset: ov.pairing_preset ?? ev.pairingPreset,
              avoidSameClub: ov.avoid_same_club ?? ev.avoidSameClub,
              stageConfigs: { ...(ev.stageConfigs ?? {}), ...ov },
            };
          }),
        };
      }
    } catch {
      // ignore malformed local preview storage
    }
  }
  let assigned: number[] = [];
  if (!viewer && !preview && !isLocal(t)) {
    const { data, error } = await createClient().rpc('can_manage_tournament', {
      p_tournament_id: t.id,
    });
    if (error) throw Error('FORBIDDEN');
    if (!data) {
      const assignments = await createClient()
        .from('vt_referees')
        .select('court')
        .eq('tournament_id', t.id);
      assigned = assignments.data?.map((r) => r.court) ?? [];
      if (!assigned.length) throw Error('FORBIDDEN');
    }
  }
  return { ...t, assigned };
}
export async function loadBoard(t: Details): Promise<Board> {
  if (t.sample || isLocal(t)) {
    const saved = localStorage.getItem(key(t));
    const board: Board = saved ? JSON.parse(saved) : { teams: [], matches: [], published: false };
    const sample: RegistrationRow[] = t.sample
      ? (JSON.parse(localStorage.getItem('vt-preview-reg:v2:' + t.slug) || 'null') ??
        buildSampleRegistrations(t.slug)?.rows ??
        [])
      : [];
    const previewCommitted: Record<string, CommittedPairItem[]> =
      t.sample && typeof window !== 'undefined'
        ? (() => {
            try {
              return (
                JSON.parse(localStorage.getItem('vt-preview-entries:v1:' + t.slug) || 'null') ?? {}
              );
            } catch {
              return {};
            }
          })()
        : {};
    const tieredEventIds = new Set(
      t.events.filter((ev) => isTieredPairingEvent(ev)).map((ev) => ev.id)
    );
    const fixedSampleRoster: Team[] = t.sample
      ? sample
          .filter((r) => r.status === 'approved' && !tieredEventIds.has(r.event_id))
          .map((r) => ({
            id: r.id,
            event: r.event_id,
            name: r.team_name,
            club: r.club,
            members: [r.athlete_id, ...(r.partner_id ? [r.partner_id] : [])],
          }))
      : getStoredRegistrations()
          .filter((r) => r.tournamentId === t.id && r.status === 'confirmed')
          .map((r) => ({
            id: r.id,
            event: r.eventId,
            name: r.teamName,
            club: r.club,
            members: [r.id],
          }));
    const tieredSampleRoster: Team[] = t.sample
      ? Array.from(tieredEventIds).flatMap((eventId) =>
          (previewCommitted[eventId] ?? []).map((entry) => ({
            id: entry.id,
            event: eventId,
            name: entry.name,
            club: entry.club,
            members: entry.athleteIds,
          }))
        )
      : [];
    const roster: Team[] = [...fixedSampleRoster, ...tieredSampleRoster];
    const locked = new Set(board.matches.map((m) => m.event));
    board.teams = [
      ...board.teams.filter((x) => locked.has(x.event)),
      ...roster.filter((x) => !locked.has(x.event)),
    ];
    return board;
  }
  const db = createClient();
  const [roster, games, meta] = await Promise.all([
    db
      .from('tournament_entries')
      .select('id,event_id,name,club,seed_number,medal,tournament_entry_members(athlete_id)')
      .eq('tournament_id', t.id)
      .eq('status', 'confirmed')
      .order('name')
      .returns<
        {
          id: string;
          event_id: string;
          name: string;
          club: string | null;
          seed_number: number;
          medal: number;
          tournament_entry_members: { athlete_id: string }[];
        }[]
      >(),
    db
      .from('tournament_matches')
      .select(
        'id,event_id,stage,round,bracket_position,match_number,round_name,entry1_id,entry2_id,placeholder_entry1,placeholder_entry2,winner_id,game_scores,points_a,points_b,version,status,result_type,match_time,court_info,duration_minutes'
      )
      .eq('tournament_id', t.id)
      .neq('status', 'cancelled')
      .order('match_number')
      .returns<(TournamentMatch & { duration_minutes: number })[]>(),
    db.from('tournaments').select('status').eq('id', t.id).single(),
  ]);
  if (roster.error || games.error || meta.error) throw Error('LOAD');
  return {
    published: meta.data.status === 'completed',
    teams: roster.data.map((x) => ({
      id: x.id,
      event: x.event_id,
      name: x.name,
      club: x.club,
      seed: x.seed_number || undefined,
      medal: x.medal || undefined,
      members: x.tournament_entry_members.map((p) => p.athlete_id),
    })),
    matches: games.data.map((m) => ({
      id: m.id,
      event: m.event_id,
      stage: m.stage,
      round: m.round || 1,
      position: m.bracket_position || 0,
      number: m.match_number || 1,
      group: m.stage === 'group' ? m.round_name?.split(' ')[1] : undefined,
      label: m.round_name || '',
      a: m.entry1_id || undefined,
      b: m.entry2_id || undefined,
      left: m.placeholder_entry1 || undefined,
      right: m.placeholder_entry2 || undefined,
      winner: m.winner_id || undefined,
      games: m.game_scores || [],
      pa: m.points_a || 0,
      pb: m.points_b || 0,
      version: m.version,
      status: m.status as Match['status'],
      bye: m.result_type === 'bye',
      time: m.match_time || undefined,
      court: Number(m.court_info) || undefined,
      minutes: m.duration_minutes,
    })),
  };
}
export async function save(t: Details, e: MockEvent, action: Action) {
  if (t.sample || isLocal(t)) {
    const updated = applyAction(await loadBoard(t), e, action);
    localStorage.setItem(key(t), JSON.stringify(updated));
    return updated;
  }
  const { error } = await createClient().rpc('vt_compete', {
    p_event: e.id,
    p_action: action.type,
    p_data: action.data,
  });
  if (error) throw Error(error.message);
  return loadBoard(t);
}

export async function saveBatchSchedule(
  t: Details,
  items: { id: string; court: number; time: string; minutes: number }[]
): Promise<Board> {
  if (t.sample || isLocal(t)) {
    const updated = applyBatchSchedule(await loadBoard(t), items);
    localStorage.setItem(key(t), JSON.stringify(updated));
    return updated;
  }
  const { error } = await createClient().rpc('batch_schedule_vt_matches', {
    p_tournament: t.id,
    p_items: items,
  });
  if (error) throw Error(error.message);
  return loadBoard(t);
}

export async function resetCompetitionDraw(
  t: Details,
  options?: { eventId?: string; unpairTiered?: boolean }
): Promise<Board> {
  if (t.sample || isLocal(t)) {
    const unpairEventIds = options?.unpairTiered
      ? t.events
          .filter(
            (ev) => (!options.eventId || ev.id === options.eventId) && isTieredPairingEvent(ev)
          )
          .map((ev) => ev.id)
      : [];
    const updated = applyResetDraw(await loadBoard(t), {
      eventId: options?.eventId,
      unpairEventIds,
    });
    localStorage.setItem(key(t), JSON.stringify(updated));
    if (t.sample && unpairEventIds.length && typeof window !== 'undefined') {
      try {
        const storageKey = 'vt-preview-entries:v1:' + t.slug;
        const stored = JSON.parse(localStorage.getItem(storageKey) || 'null') as Record<
          string,
          CommittedPairItem[]
        > | null;
        if (stored) {
          for (const evId of unpairEventIds) {
            delete stored[evId];
          }
          localStorage.setItem(storageKey, JSON.stringify(stored));
        }
      } catch {
        // ignore malformed local preview storage
      }
    }
    return loadBoard(t);
  }

  const { error } = await createClient().rpc('reset_vt_competition_draw', {
    p_tournament: t.id,
    p_event: options?.eventId ?? null,
    p_unpair_tiered: Boolean(options?.unpairTiered),
  });
  if (error) throw Error(error.message);
  return loadBoard(t);
}
