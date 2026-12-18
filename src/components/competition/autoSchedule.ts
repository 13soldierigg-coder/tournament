import type { MockEvent } from '@/data/mockTournaments';
import type { Board, Match, Team } from './engine';

export type BatchScheduleItem = {
  id: string;
  court: number;
  time: string;
  minutes: number;
};

export type AutoScheduleScope = 'all_events' | 'current_event';
export type AutoScheduleMode = 'unscheduled_only' | 'overwrite_ready';

export type AutoScheduleParams = {
  board: Board;
  events: MockEvent[];
  tournamentStartDate: string;
  tournamentEndDate: string;
  courtsCount: number;
  scope: AutoScheduleScope;
  currentEventId: string;
  mode: AutoScheduleMode;
  date: string;
  startTime: string;
  courts: number[];
  matchMinutes: number;
  turnaroundMinutes: number;
  restMinutes: number;
  matchPlayerNames: boolean;
  breakEnabled: boolean;
  breakStart: string;
  breakEnd: string;
  dayEndTime?: string;
};

export type ScheduledAssignment = BatchScheduleItem & {
  eventId: string;
  eventNameVi: string;
  eventNameEn: string;
  matchNumber: number;
  label: string;
  teamAName: string;
  teamBName: string;
  vnDateTime: string;
  endVnTime: string;
};

export type AutoScheduleResult = {
  assignments: ScheduledAssignment[];
  overflowMatches: { id: string; eventId: string; matchNumber: number; label: string }[];
  firstStartVn: string | null;
  lastEndVn: string | null;
  usedCourts: number[];
  crossEventSharedPlayersCount: number;
};

type Interval = { start: number; end: number };

const VN_OFFSET_MS = 7 * 3600000;
const MINUTE_MS = 60000;
const DAY_MS = 24 * 3600000;

export function vnDateTimeToMs(date: string, hhmm: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(hhmm)) {
    return Number.NaN;
  }
  return Date.parse(`${date}T${hhmm}:00+07:00`);
}

export function msToVnLocal(ms: number): string {
  return new Date(ms + VN_OFFSET_MS).toISOString().slice(0, 16);
}

export function addDaysYmd(date: string, days: number): string {
  const base = Date.parse(`${date}T00:00:00Z`);
  return new Date(base + days * DAY_MS).toISOString().slice(0, 10);
}

export function extractTeamParticipants(
  team: Team | undefined,
  matchPlayerNames: boolean
): string[] {
  if (!team) return [];
  const tokens = new Set<string>([`entry:${team.id}`]);
  for (const memberId of team.members) {
    if (memberId) tokens.add(`ath:${memberId}`);
  }
  if (matchPlayerNames && team.name) {
    for (const part of team.name.split(/\s*\/\s*/)) {
      const cleaned = part.trim().toLowerCase().replace(/\s+/g, ' ');
      if (cleaned && cleaned !== '—' && cleaned !== 'tbd') {
        tokens.add(`name:${cleaned}`);
      }
    }
  }
  return Array.from(tokens);
}

export function countCrossEventSharedPlayers(teams: Team[], matchPlayerNames: boolean): number {
  const eventsByPerson = new Map<string, Set<string>>();
  for (const team of teams) {
    for (const token of extractTeamParticipants(team, matchPlayerNames)) {
      if (token.startsWith('entry:')) continue;
      let set = eventsByPerson.get(token);
      if (!set) {
        set = new Set<string>();
        eventsByPerson.set(token, set);
      }
      set.add(team.event);
    }
  }
  let shared = 0;
  for (const set of eventsByPerson.values()) {
    if (set.size > 1) shared += 1;
  }
  return shared;
}

function buildMatchParticipants(
  match: Match,
  teamsById: Map<string, Team>,
  matchPlayerNames: boolean
): string[] {
  const set = new Set<string>();
  if (match.a) {
    for (const token of extractTeamParticipants(teamsById.get(match.a), matchPlayerNames)) {
      set.add(token);
    }
  }
  if (match.b) {
    for (const token of extractTeamParticipants(teamsById.get(match.b), matchPlayerNames)) {
      set.add(token);
    }
  }
  return Array.from(set);
}

function orderMatchesFairly(matches: Match[], events: MockEvent[]): Match[] {
  const eventOrder = new Map(events.map((ev, idx) => [ev.id, idx]));
  const buckets = new Map<string, Match[]>();

  for (const match of matches) {
    const stageOrder = match.stage === 'group' ? 0 : 1;
    const key = `${stageOrder}:${String(match.round).padStart(4, '0')}`;
    const list = buckets.get(key);
    if (list) list.push(match);
    else buckets.set(key, [match]);
  }

  const ordered: Match[] = [];
  for (const bucketKey of Array.from(buckets.keys()).sort()) {
    const groupMatches = buckets.get(bucketKey) ?? [];
    const byEvent = new Map<string, Match[]>();
    for (const match of groupMatches) {
      const list = byEvent.get(match.event);
      if (list) list.push(match);
      else byEvent.set(match.event, [match]);
    }
    const sortedEventIds = Array.from(byEvent.keys()).sort(
      (a, b) => (eventOrder.get(a) ?? 999) - (eventOrder.get(b) ?? 999)
    );
    for (const evId of sortedEventIds) {
      byEvent.get(evId)!.sort((a, b) => a.number - b.number || a.position - b.position);
    }
    let idx = 0;
    let added = true;
    while (added) {
      added = false;
      for (const evId of sortedEventIds) {
        const list = byEvent.get(evId)!;
        if (idx < list.length) {
          ordered.push(list[idx]);
          added = true;
        }
      }
      idx += 1;
    }
  }

  return ordered;
}

export function computeAutoSchedule(params: AutoScheduleParams): AutoScheduleResult {
  const maxCourts = Math.max(1, Math.floor(params.courtsCount || 1));
  const courts = Array.from(
    new Set(
      params.courts
        .map((c) => Math.floor(c))
        .filter((c) => Number.isInteger(c) && c >= 1 && c <= maxCourts)
    )
  ).sort((a, b) => a - b);

  if (courts.length === 0) {
    throw new Error('NO_COURTS_SELECTED');
  }

  const matchMinutes = Math.round(params.matchMinutes);
  const turnaroundMinutes = Math.round(params.turnaroundMinutes);
  const restMinutes = Math.round(params.restMinutes);
  if (
    !Number.isFinite(matchMinutes) ||
    matchMinutes < 5 ||
    matchMinutes > 240 ||
    !Number.isFinite(turnaroundMinutes) ||
    turnaroundMinutes < 0 ||
    turnaroundMinutes > 120 ||
    !Number.isFinite(restMinutes) ||
    restMinutes < 0 ||
    restMinutes > 240
  ) {
    throw new Error('INVALID_SCHEDULE');
  }

  if (
    !params.tournamentStartDate ||
    !params.tournamentEndDate ||
    params.date < params.tournamentStartDate ||
    params.date > params.tournamentEndDate
  ) {
    throw new Error('INVALID_SCHEDULE');
  }

  const baseStartMs = vnDateTimeToMs(params.date, params.startTime);
  if (!Number.isFinite(baseStartMs)) {
    throw new Error('INVALID_SCHEDULE');
  }

  const effectiveDayEndTime =
    params.dayEndTime && params.dayEndTime > params.startTime
      ? params.dayEndTime
      : params.startTime < '22:00'
        ? '22:00'
        : '23:59';

  const teamsById = new Map(params.board.teams.map((t) => [t.id, t]));
  const eventsById = new Map(params.events.map((e) => [e.id, e]));

  const targetMatches = params.board.matches.filter((m) => {
    if (m.status !== 'ready' || m.bye || !m.a || !m.b) return false;
    if (params.scope === 'current_event' && m.event !== params.currentEventId) return false;
    if (params.mode === 'unscheduled_only' && m.time && m.court) return false;
    return true;
  });

  const targetIdSet = new Set(targetMatches.map((m) => m.id));
  const fixedMatches = params.board.matches.filter(
    (m) =>
      m.status !== 'completed' && !m.bye && Boolean(m.time && m.court) && !targetIdSet.has(m.id)
  );

  const courtIntervals = new Map<number, Interval[]>();
  for (const c of courts) {
    courtIntervals.set(c, []);
  }
  const participantIntervals = new Map<string, Interval[]>();

  const pushInterval = (
    map: Map<string, Interval[]> | Map<number, Interval[]>,
    key: string | number,
    item: Interval
  ) => {
    const arr = (map as Map<string | number, Interval[]>).get(key);
    if (arr) arr.push(item);
    else (map as Map<string | number, Interval[]>).set(key, [item]);
  };

  for (const fm of fixedMatches) {
    const s = Date.parse(fm.time!);
    if (!Number.isFinite(s) || !fm.court) continue;
    const interval = { start: s, end: s + Math.max(5, fm.minutes || matchMinutes) * MINUTE_MS };
    pushInterval(courtIntervals, fm.court, interval);
    for (const token of buildMatchParticipants(fm, teamsById, params.matchPlayerNames)) {
      pushInterval(participantIntervals, token, interval);
    }
  }

  const matchMs = matchMinutes * MINUTE_MS;
  const turnaroundMs = turnaroundMinutes * MINUTE_MS;
  const restMs = restMinutes * MINUTE_MS;

  const findEarliestStartOnCourt = (participants: string[], court: number): number => {
    let t = baseStartMs;
    const cList = courtIntervals.get(court) ?? [];
    for (let iter = 0; iter < 500; iter += 1) {
      let advanced = false;
      const ymd = msToVnLocal(t).slice(0, 10);
      if (ymd > params.tournamentEndDate) {
        return Number.POSITIVE_INFINITY;
      }

      const dayEndMs = vnDateTimeToMs(ymd, effectiveDayEndTime);
      if (
        ymd < params.tournamentEndDate &&
        Number.isFinite(dayEndMs) &&
        dayEndMs > vnDateTimeToMs(ymd, params.startTime) &&
        t + matchMs > dayEndMs
      ) {
        const nextDayStart = vnDateTimeToMs(addDaysYmd(ymd, 1), params.startTime);
        if (Number.isFinite(nextDayStart) && nextDayStart > t) {
          t = nextDayStart;
          continue;
        }
      }

      if (params.breakEnabled) {
        const bStart = vnDateTimeToMs(ymd, params.breakStart);
        const bEnd = vnDateTimeToMs(ymd, params.breakEnd);
        if (Number.isFinite(bStart) && Number.isFinite(bEnd) && bEnd > bStart) {
          if (t < bEnd && bStart < t + matchMs) {
            t = bEnd;
            continue;
          }
        }
      }

      for (const iv of cList) {
        if (t < iv.end + turnaroundMs && iv.start < t + matchMs + turnaroundMs) {
          const next = iv.end + turnaroundMs;
          if (next > t) {
            t = next;
            advanced = true;
          }
        }
      }
      if (advanced) continue;

      for (const token of participants) {
        const pList = participantIntervals.get(token);
        if (!pList) continue;
        for (const iv of pList) {
          if (t < iv.end + restMs && iv.start < t + matchMs + restMs) {
            const next = iv.end + restMs;
            if (next > t) {
              t = next;
              advanced = true;
            }
          }
        }
      }
      if (advanced) continue;

      const finalYmd = msToVnLocal(t).slice(0, 10);
      if (finalYmd < params.tournamentStartDate || finalYmd > params.tournamentEndDate) {
        return Number.POSITIVE_INFINITY;
      }
      return t;
    }
    return Number.POSITIVE_INFINITY;
  };

  const ordered = orderMatchesFairly(targetMatches, params.events);
  const remaining = ordered.map((match, priorityIndex) => ({
    match,
    priorityIndex,
    stageOrder: match.stage === 'group' ? 0 : 1,
    participants: buildMatchParticipants(match, teamsById, params.matchPlayerNames),
  }));

  const assignments: ScheduledAssignment[] = [];
  const overflowMatches: AutoScheduleResult['overflowMatches'] = [];

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestCourt = courts[0];
    let bestStart = Number.POSITIVE_INFINITY;

    for (let i = 0; i < remaining.length; i += 1) {
      const candidate = remaining[i];
      let candidateCourt = courts[0];
      let candidateStart = Number.POSITIVE_INFINITY;

      for (const court of courts) {
        const start = findEarliestStartOnCourt(candidate.participants, court);
        if (start < candidateStart) {
          candidateStart = start;
          candidateCourt = court;
        }
      }

      if (i === 0) {
        bestIdx = 0;
        bestCourt = candidateCourt;
        bestStart = candidateStart;
        continue;
      }

      const bestItem = remaining[bestIdx];
      const compare =
        candidate.stageOrder - bestItem.stageOrder ||
        candidateStart - bestStart ||
        candidate.match.round - bestItem.match.round ||
        candidate.priorityIndex - bestItem.priorityIndex ||
        candidateCourt - bestCourt;

      if (compare < 0) {
        bestIdx = i;
        bestCourt = candidateCourt;
        bestStart = candidateStart;
      }
    }

    const [chosen] = remaining.splice(bestIdx, 1);
    if (!Number.isFinite(bestStart)) {
      overflowMatches.push({
        id: chosen.match.id,
        eventId: chosen.match.event,
        matchNumber: chosen.match.number,
        label: chosen.match.label,
      });
      continue;
    }

    const interval: Interval = { start: bestStart, end: bestStart + matchMs };
    pushInterval(courtIntervals, bestCourt, interval);
    for (const token of chosen.participants) {
      pushInterval(participantIntervals, token, interval);
    }

    const ev = eventsById.get(chosen.match.event);
    const vnDateTime = msToVnLocal(bestStart);
    const endVnTime = msToVnLocal(interval.end).slice(11, 16);

    assignments.push({
      id: chosen.match.id,
      court: bestCourt,
      time: new Date(bestStart).toISOString(),
      minutes: matchMinutes,
      eventId: chosen.match.event,
      eventNameVi: ev?.nameVi || chosen.match.event,
      eventNameEn: ev?.nameEn || chosen.match.event,
      matchNumber: chosen.match.number,
      label: chosen.match.label,
      teamAName: teamsById.get(chosen.match.a || '')?.name || chosen.match.left || '—',
      teamBName: teamsById.get(chosen.match.b || '')?.name || chosen.match.right || '—',
      vnDateTime,
      endVnTime,
    });
  }

  assignments.sort(
    (a, b) => a.time.localeCompare(b.time) || a.court - b.court || a.matchNumber - b.matchNumber
  );

  const usedCourts = Array.from(new Set(assignments.map((a) => a.court))).sort((a, b) => a - b);
  const firstStartVn = assignments.length ? assignments[0].vnDateTime : null;
  const lastEndMs = assignments.reduce(
    (max, a) => Math.max(max, Date.parse(a.time) + a.minutes * MINUTE_MS),
    0
  );
  const lastEndVn = assignments.length ? msToVnLocal(lastEndMs) : null;

  return {
    assignments,
    overflowMatches,
    firstStartVn,
    lastEndVn,
    usedCourts,
    crossEventSharedPlayersCount: countCrossEventSharedPlayers(
      params.board.teams,
      params.matchPlayerNames
    ),
  };
}
