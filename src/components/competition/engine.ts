import {
  calculateGroupStandings,
  generateBergerRoundRobin,
  generateKnockoutBracket,
  generateGroupToKnockoutBracket,
  snakeSeedGroups,
  SCORING_PRESETS,
  validateGameScore,
  checkMatchWinner,
  type EngineEntry,
  type GameScore,
  type EngineBracketMatch,
  type StageConfig,
  type GroupAdvancementRule,
  type KnockoutMappingMode,
} from '@/engine';
import type { MockEvent } from '@/data/mockTournaments';

export type Team = EngineEntry & {
  event: string;
  members: string[];
  memberNames?: string[];
  medal?: number;
};
export type Match = {
  id: string;
  event: string;
  stage: 'group' | 'knockout';
  round: number;
  position: number;
  number: number;
  group?: string;
  label: string;
  left?: string;
  right?: string;
  a?: string;
  b?: string;
  winner?: string;
  games: GameScore[];
  pa: number;
  pb: number;
  version: number;
  status: 'pending' | 'ready' | 'in_progress' | 'completed';
  bye: boolean;
  time?: string;
  court?: number;
  minutes: number;
};
export type Board = { teams: Team[]; matches: Match[]; published: boolean };
export type Plan = { entries: Team[]; matches: Match[] };
export type Action =
  | { type: 'draw' | 'advance'; data: Plan }
  | { type: 'publish'; data: { medals: { id: string; place: number }[] } }
  | {
      type: 'schedule';
      data: { id: string; version: number; time: string; court: number; minutes: number };
    }
  | { type: 'start'; data: { id: string; version: number } }
  | { type: 'point'; data: { id: string; version: number; side: 'a' | 'b' } }
  | { type: 'unpoint'; data: { id: string; version: number; side: 'a' | 'b' } }
  | { type: 'undo_game'; data: { id: string; version: number } }
  | { type: 'set_score'; data: { id: string; version: number; games: GameScore[] } };

export function tables(board: Board, event: string) {
  const matches = board.matches.filter((m) => m.event === event && m.stage === 'group');
  return [...new Set(matches.map((m) => m.group!))].sort().map((group) => {
    const games = matches.filter((m) => m.group === group);
    const ids = new Set(games.flatMap((m) => [m.a, m.b]));
    const teams = board.teams.filter((t) => ids.has(t.id)).sort((a, b) => a.id.localeCompare(b.id));
    return {
      group,
      rows: calculateGroupStandings(
        teams,
        games.map((m) => ({
          entryAId: m.a!,
          entryBId: m.b!,
          scores: m.games,
          winnerId: m.winner,
          isFinished: !!m.winner,
        }))
      ),
    };
  });
}
export function buildPlan(
  board: Board,
  event: MockEvent,
  groups: number,
  seeds: Record<string, number>,
  advance = false
): Plan {
  const entries = board.teams
    .filter((t) => t.event === event.id)
    .map((t) => ({ ...t, seed: seeds[t.id] || undefined }));
  if (entries.length < 2) throw Error('MIN_TEAMS');
  const numbers = entries
    .map((t) => t.seed)
    .filter(Boolean)
    .sort((a, b) => a! - b!);
  if (numbers.some((n, i) => n !== i + 1)) throw Error('BAD_SEEDS');
  const matches: Match[] = [];
  const empty = { event: event.id, games: [], pa: 0, pb: 0, minutes: 30, version: 0, bye: false };
  const previous = board.matches.filter((m) => m.event === event.id);
  if (!advance && previous.length) throw Error('DRAW_EXISTS');
  const offset = previous.length;
  let bracket: EngineBracketMatch[];
  if (advance) {
    if (
      event.format !== 'group_knockout' ||
      !previous.length ||
      previous.some((m) => !m.winner || m.stage !== 'group')
    )
      throw Error('GROUPS_INCOMPLETE');
    const results = tables(board, event.id);
    const qualified = results.flatMap(({ group, rows }, groupIdx) =>
      rows.slice(0, 2).map((standing) => ({
        groupIdx,
        groupLetter: group,
        rank: standing.rank,
        standing,
        entry: entries.find((t) => t.id === standing.entryId)!,
      }))
    );
    if (results.length === 1)
      bracket = generateKnockoutBracket(qualified.map((s) => ({ ...s.entry, seed: undefined })));
    else if (event.advancementRule === 'winners_only' || event.advancingPerGroup === 1)
      bracket = generateKnockoutBracket(
        qualified.filter((s) => s.rank === 1).map((s) => ({ ...s.entry, seed: undefined }))
      );
    else if (
      event.advancementRule !== 'best_runner_ups' &&
      2 ** Math.ceil(Math.log2(2 * results.length)) > 3 * results.length
    )
      bracket = generateKnockoutBracket(
        qualified.sort((a, b) => a.rank - b.rank).map((s, i) => ({ ...s.entry, seed: i + 1 }))
      );
    else
      bracket = generateGroupToKnockoutBracket(
        results.length,
        qualified,
        (event.knockoutMapping || 'cross_p1') as KnockoutMappingMode,
        { advancementRule: (event.advancementRule || 'all_top_two') as GroupAdvancementRule }
      );
  } else {
    for (let i = entries.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [entries[i], entries[j]] = [entries[j], entries[i]];
    }
    if (event.format === 'round_robin' || event.format === 'group_knockout') {
      const count = event.format === 'round_robin' ? 1 : groups;
      if (
        !Number.isInteger(count) ||
        count < 1 ||
        count > Math.min(26, Math.floor(entries.length / 2))
      )
        throw Error('BAD_GROUPS');
      let pools = snakeSeedGroups(entries, count, {
        separateClubs: event.drawRules?.separateClubsInGroups,
      });
      if (pools.some((p) => p.length < 2)) pools = snakeSeedGroups(entries, count);
      pools.forEach((pool, i) => {
        const group = String.fromCharCode(65 + i);
        for (const game of generateBergerRoundRobin(pool))
          matches.push({
            ...empty,
            id: crypto.randomUUID(),
            stage: 'group',
            round: game.round,
            group,
            label: 'Bảng ' + group + ' · Vòng ' + game.round,
            number: 0,
            position: game.matchNumber - 1,
            a: game.entryA.id,
            b: game.entryB.id,
            status: 'ready',
          });
      });
      matches.sort((a, b) => a.round - b.round).forEach((m, i) => (m.number = i + 1));
      return { entries, matches };
    }
    bracket = generateKnockoutBracket(entries, {
      separateClubs: event.drawRules?.separateClubsInKnockoutRound1,
    });
  }
  const last = bracket[bracket.length - 1].round;
  for (const m of bracket) {
    const label =
      ['Chung kết', 'Bán kết', 'Tứ kết'][last - m.round] || 'Vòng ' + 2 ** (last - m.round + 1);
    matches.push({
      ...empty,
      id: crypto.randomUUID(),
      stage: 'knockout',
      round: m.round,
      position: m.position,
      number: offset + m.matchNumber,
      label,
      a: m.entry1?.id,
      b: m.entry2?.id,
      left: m.feederMatch1Number ? 'Thắng trận ' + (offset + m.feederMatch1Number) : m.placeholder1,
      right: m.feederMatch2Number
        ? 'Thắng trận ' + (offset + m.feederMatch2Number)
        : m.placeholder2,
      winner: m.winner?.id,
      bye: !!m.winner,
      status: m.winner ? 'completed' : m.entry1 && m.entry2 ? 'ready' : 'pending',
    });
  }
  return { entries, matches };
}
export function medals(board: Board, event: MockEvent) {
  const games = board.matches.filter((m) => m.event === event.id);
  if (!games.length || games.some((m) => !m.winner)) return [];
  if (event.format === 'round_robin')
    return tables(board, event.id)[0]
      .rows.slice(0, 3)
      .map((r) => ({ id: r.entryId, place: r.rank }));
  const ko = games.filter((m) => m.stage === 'knockout');
  if (!ko.length) return [];
  const final = ko.reduce((a, b) => (a.round > b.round ? a : b));
  const loser = (m: Match) => (m.a === m.winner ? m.b! : m.a!);
  return [
    { id: final.winner!, place: 1 },
    { id: loser(final), place: 2 },
    ...ko
      .filter((m) => m.round === final.round - 1 && !m.bye)
      .map((m) => ({ id: loser(m), place: 3 })),
  ];
}
export function rules(e: MockEvent, m: Match): StageConfig {
  return { ...SCORING_PRESETS.bwf_standard_21_30, ...e.stageConfigs?.[m.stage] };
}
export function applyAction(prev: Board, event: MockEvent, action: Action): Board {
  if (prev.published) throw Error('LOCKED');
  const board = structuredClone(prev);
  if (action.type === 'publish' && (!board.matches.length || board.matches.some((m) => !m.winner)))
    throw Error('UNFINISHED');
  if (action.type === 'publish') {
    board.published = true;
    board.teams.forEach((t) => (t.medal = action.data.medals.find((x) => x.id === t.id)?.place));
    return board;
  }
  if (action.type === 'draw' || action.type === 'advance') {
    if (action.type === 'draw' && board.matches.some((m) => m.event === event.id))
      throw Error('DRAW_EXISTS');
    if (
      action.type === 'advance' &&
      board.matches.some((m) => m.event === event.id && (m.stage === 'knockout' || !m.winner))
    )
      throw Error('GROUPS_INCOMPLETE');
    if (action.type === 'draw')
      board.teams = board.teams.map((t) => action.data.entries.find((x) => x.id === t.id) || t);
    board.matches.push(...action.data.matches);
    return board;
  }
  const data = action.data;
  if (!('id' in data)) throw Error('INVALID_ACTION');
  const m = board.matches.find((x) => x.event === event.id && x.id === data.id);
  if (!m || m.version !== data.version) throw Error('VERSION_CONFLICT');
  m.version++;
  const members = (x: Match) =>
    board.teams.filter((t) => t.id === x.a || t.id === x.b).flatMap((t) => [t.id, ...t.members]);
  const clash = (x: Match) =>
    x.court === m.court || members(x).some((id) => members(m).includes(id));
  if (action.type === 'schedule' && m.status === 'ready') {
    Object.assign(m, {
      court: action.data.court,
      time: action.data.time,
      minutes: action.data.minutes,
    });
    if (
      board.matches.some(
        (x) =>
          x !== m &&
          x.status !== 'completed' &&
          x.time &&
          Date.parse(x.time) < Date.parse(m.time!) + m.minutes * 60000 &&
          Date.parse(m.time!) < Date.parse(x.time) + x.minutes * 60000 &&
          clash(x)
      )
    )
      throw Error('CONFLICT');
  } else if (action.type === 'start' && m.status === 'ready' && m.time) {
    if (board.matches.some((x) => x.status === 'in_progress' && clash(x))) throw Error('CONFLICT');
    m.status = 'in_progress';
  } else if (action.type === 'point' && m.status === 'in_progress') {
    if (action.data.side === 'a') m.pa++;
    else m.pb++;
    const config = rules(event, m);
    if (validateGameScore(m.pa, m.pb, config).winner) {
      m.games.push({ scoreA: m.pa, scoreB: m.pb });
      m.pa = m.pb = 0;
      const result = checkMatchWinner(m.games, config);
      if (result.isFinished) {
        m.winner = result.winner === 'A' ? m.a : m.b;
        m.status = 'completed';
        const next = board.matches.find(
          (x) =>
            m.stage === 'knockout' &&
            x.stage === 'knockout' &&
            x.event === m.event &&
            x.round === m.round + 1 &&
            x.position === Math.floor(m.position / 2)
        );
        if (next) {
          next[m.position % 2 ? 'b' : 'a'] = m.winner;
          next.version++;
          if (next.a && next.b) next.status = 'ready';
        }
      }
    }
  } else if (action.type === 'unpoint' && m.status === 'in_progress') {
    if (action.data.side === 'a') {
      if (m.pa <= 0) throw Error('INVALID_UNDO');
      m.pa -= 1;
    } else {
      if (m.pb <= 0) throw Error('INVALID_UNDO');
      m.pb -= 1;
    }
  } else if (action.type === 'undo_game') {
    if (m.status === 'in_progress' && m.pa === 0 && m.pb === 0 && m.games.length === 0) {
      m.status = 'ready';
    } else if (
      (m.status === 'in_progress' || m.status === 'completed') &&
      m.pa === 0 &&
      m.pb === 0 &&
      m.games.length > 0
    ) {
      if (m.status === 'completed') {
        if (
          m.stage === 'group' &&
          board.matches.some((x) => x.event === event.id && x.stage === 'knockout')
        ) {
          throw Error('NEXT_STAGE_LOCKED');
        }
        if (m.stage === 'knockout') {
          const next = board.matches.find(
            (x) =>
              x.stage === 'knockout' &&
              x.event === m.event &&
              x.round === m.round + 1 &&
              x.position === Math.floor(m.position / 2)
          );
          if (next) {
            if (next.status !== 'pending' && next.status !== 'ready') {
              throw Error('NEXT_MATCH_STARTED');
            }
            if (board.matches.some((x) => x.status === 'in_progress' && clash(x))) {
              throw Error('CONFLICT');
            }
            next[m.position % 2 ? 'b' : 'a'] = undefined;
            next.status = 'pending';
            next.version += 1;
          } else if (board.matches.some((x) => x.status === 'in_progress' && clash(x))) {
            throw Error('CONFLICT');
          }
        } else if (board.matches.some((x) => x.status === 'in_progress' && clash(x))) {
          throw Error('CONFLICT');
        }
      }
      const lastGame = m.games.pop()!;
      if (lastGame.scoreA > lastGame.scoreB) {
        m.pa = Math.max(0, lastGame.scoreA - 1);
        m.pb = lastGame.scoreB;
      } else {
        m.pa = lastGame.scoreA;
        m.pb = Math.max(0, lastGame.scoreB - 1);
      }
      m.status = 'in_progress';
      m.winner = undefined;
    } else {
      throw Error('INVALID_UNDO');
    }
  } else if (action.type === 'set_score') {
    if (!m.a || !m.b || m.bye) throw Error('INVALID_MATCH');
    const games = action.data.games;
    if (games.length === 0) {
      if (
        m.stage === 'group' &&
        board.matches.some((x) => x.event === event.id && x.stage === 'knockout')
      ) {
        throw Error('NEXT_STAGE_LOCKED');
      }
      if (m.stage === 'knockout') {
        const next = board.matches.find(
          (x) =>
            x.stage === 'knockout' &&
            x.event === m.event &&
            x.round === m.round + 1 &&
            x.position === Math.floor(m.position / 2)
        );
        if (next) {
          if (next.status !== 'pending' && next.status !== 'ready') {
            throw Error('NEXT_MATCH_STARTED');
          }
          next[m.position % 2 ? 'b' : 'a'] = undefined;
          next.status = 'pending';
          next.version += 1;
        }
      }
      m.games = [];
      m.pa = 0;
      m.pb = 0;
      m.status = 'ready';
      m.winner = undefined;
    } else {
      const config = rules(event, m);
      const setsNeeded = Math.floor(config.gamesPerMatch / 2) + 1;
      let sa = 0;
      let sb = 0;
      const cleanGames: GameScore[] = [];
      for (const g of games) {
        if (sa >= setsNeeded || sb >= setsNeeded) throw Error('INVALID_SCORE');
        const check = validateGameScore(g.scoreA, g.scoreB, config);
        if (!check.valid || !check.winner) throw Error('INVALID_SCORE');
        if (check.winner === 'A') sa += 1;
        else sb += 1;
        cleanGames.push({ scoreA: g.scoreA, scoreB: g.scoreB });
      }
      if (sa < setsNeeded && sb < setsNeeded) throw Error('INVALID_SCORE');
      const newWinner = sa > sb ? m.a : m.b;
      if (
        m.status === 'completed' &&
        m.winner !== newWinner &&
        m.stage === 'group' &&
        board.matches.some((x) => x.event === event.id && x.stage === 'knockout')
      ) {
        throw Error('NEXT_STAGE_LOCKED');
      }
      if (m.stage === 'knockout') {
        const next = board.matches.find(
          (x) =>
            x.stage === 'knockout' &&
            x.event === m.event &&
            x.round === m.round + 1 &&
            x.position === Math.floor(m.position / 2)
        );
        if (next) {
          if (m.winner !== newWinner && next.status !== 'pending' && next.status !== 'ready') {
            throw Error('NEXT_MATCH_STARTED');
          }
          if (next.status === 'pending' || next.status === 'ready') {
            next[m.position % 2 ? 'b' : 'a'] = newWinner;
            next.version += 1;
            if (next.a && next.b) next.status = 'ready';
          }
        }
      }
      m.games = cleanGames;
      m.pa = 0;
      m.pb = 0;
      m.status = 'completed';
      m.winner = newWinner;
    }
  } else throw Error('INVALID_ACTION');
  return board;
}

export function applyBatchSchedule(
  prev: Board,
  items: { id: string; court: number; time: string; minutes: number }[]
): Board {
  if (prev.published) throw Error('LOCKED');
  if (!items.length) throw Error('INVALID_SCHEDULE');

  const board = structuredClone(prev);
  const byId = new Map(board.matches.map((m) => [m.id, m]));
  const seen = new Set<string>();

  for (const item of items) {
    if (seen.has(item.id)) throw Error('INVALID_SCHEDULE');
    seen.add(item.id);
    const m = byId.get(item.id);
    if (!m || m.status !== 'ready' || !m.a || !m.b) {
      throw Error('INVALID_MATCH');
    }
    const startMs = Date.parse(item.time);
    if (
      !Number.isFinite(startMs) ||
      !Number.isInteger(item.court) ||
      item.court < 1 ||
      !Number.isFinite(item.minutes) ||
      item.minutes < 5 ||
      item.minutes > 240
    ) {
      throw Error('INVALID_SCHEDULE');
    }
    m.court = item.court;
    m.time = new Date(startMs).toISOString();
    m.minutes = Math.round(item.minutes);
    m.version += 1;
  }

  const members = (x: Match) =>
    board.teams.filter((t) => t.id === x.a || t.id === x.b).flatMap((t) => [t.id, ...t.members]);

  const activeScheduled = board.matches.filter(
    (x) => x.status !== 'completed' && !x.bye && Boolean(x.time && x.court)
  );

  for (let i = 0; i < activeScheduled.length; i += 1) {
    const m1 = activeScheduled[i];
    if (!seen.has(m1.id)) {
      // Still verify against newly scheduled items below
    }
    const s1 = Date.parse(m1.time!);
    const e1 = s1 + m1.minutes * 60000;
    const p1 = members(m1);

    for (let j = i + 1; j < activeScheduled.length; j += 1) {
      const m2 = activeScheduled[j];
      if (!seen.has(m1.id) && !seen.has(m2.id)) continue;
      const s2 = Date.parse(m2.time!);
      const e2 = s2 + m2.minutes * 60000;
      if (s1 < e2 && s2 < e1) {
        if (m1.court === m2.court) throw Error('CONFLICT');
        const p2 = members(m2);
        if (p2.some((id) => p1.includes(id))) throw Error('CONFLICT');
      }
    }
  }

  return board;
}

export function applyResetDraw(
  prev: Board,
  options?: { eventId?: string; unpairEventIds?: string[] }
): Board {
  if (prev.published) throw Error('LOCKED');
  const board = structuredClone(prev);
  const eventId = options?.eventId;
  const unpairSet = new Set(options?.unpairEventIds ?? []);

  board.matches = board.matches.filter((m) => (eventId ? m.event !== eventId : false));
  board.teams = board.teams
    .filter((t) => !unpairSet.has(t.event))
    .map((t) => {
      if (!eventId || t.event === eventId) {
        return { ...t, seed: undefined, medal: undefined };
      }
      return t;
    });

  return board;
}
