import {
  calculateGroupStandings,
  generateGroupToKnockoutBracket,
  generateKnockoutBracket,
  type EngineBracketMatch,
  type EngineEntry,
  type GroupAdvancementRule,
  type GroupAdvancementSlot,
  type GroupStanding,
  type KnockoutMappingMode,
} from '@/engine';
import type { MockEvent } from '@/data/mockTournaments';
import type { Board, Match, Team } from './engine';
import { msToVnLocal } from './autoSchedule';

export type LiveMatrixCell = {
  id: string;
  eventId: string;
  eventNameVi: string;
  eventNameEn: string;
  matchNumber: number;
  label: string;
  status: Match['status'];
  court: number;
  time: string;
  minutes: number;
  vnDateTime: string;
  endVnTime: string;
  teamAName: string;
  teamBName: string;
  winnerSide: 'a' | 'b' | null;
  scoreText: string;
};

export type LiveMatrixRow = {
  vnDateTime: string;
  endVnTime: string;
  byCourt: Record<number, LiveMatrixCell[]>;
};

export type LiveScheduleMatrix = {
  allScheduledCount: number;
  filteredScheduledCount: number;
  liveCount: number;
  completedCount: number;
  usedCourts: number[];
  firstStartVn: string | null;
  lastEndVn: string | null;
  rows: LiveMatrixRow[];
};

export type DiagramMatchRow = {
  id: string;
  number: number;
  label: string;
  teamAName: string;
  teamBName: string;
  winnerSide: 'a' | 'b' | null;
  status: Match['status'];
  court?: number;
  vnTime?: string;
  scoreText: string;
};

export type DiagramStandingRow = GroupStanding & {
  seed?: number;
  qualification: 'direct' | 'contender' | null;
};

export type DiagramGroupPool = {
  group: string;
  completedMatches: number;
  totalMatches: number;
  isComplete: boolean;
  standings: DiagramStandingRow[];
  matches: DiagramMatchRow[];
};

export type DiagramBracketSide = {
  name: string;
  hint?: string;
  seed?: number;
  isPlaceholder: boolean;
  isBye: boolean;
  isWinner: boolean;
  scores: number[];
  livePoints?: number;
};

export type DiagramBracketNode = {
  id: string;
  isRealMatch: boolean;
  matchNumber: number;
  round: number;
  position: number;
  status: Match['status'] | 'projected';
  bye: boolean;
  court?: number;
  vnTime?: string;
  sideA: DiagramBracketSide;
  sideB: DiagramBracketSide;
};

export type DiagramBracketRound = {
  round: number;
  title: string;
  nodes: DiagramBracketNode[];
};

export type DiagramRoundRobinCell = {
  matchId?: string;
  won: boolean | null;
  text: string;
  status: Match['status'] | 'self';
};

export type DiagramRoundRobinMatrix = {
  standings: (GroupStanding & { seed?: number })[];
  cells: Record<string, Record<string, DiagramRoundRobinCell>>;
};

export type EventDiagramData = {
  format: MockEvent['format'];
  groups: DiagramGroupPool[];
  bracket: {
    isProjected: boolean;
    rounds: DiagramBracketRound[];
    championName: string | null;
  } | null;
  roundRobin: DiagramRoundRobinMatrix | null;
};

function formatScores(m: Match): string {
  const parts = m.games.map((g) => `${g.scoreA}-${g.scoreB}`);
  if (m.status === 'in_progress') {
    parts.push(`${m.pa}-${m.pb}`);
  }
  return parts.join(', ');
}

export function buildLiveScheduleMatrix(options: {
  board: Board;
  events: MockEvent[];
  filterEventId?: string | null;
}): LiveScheduleMatrix | null {
  const { board, events, filterEventId } = options;
  const scheduledAll = board.matches.filter((m) => !m.bye && Boolean(m.time && m.court));
  if (scheduledAll.length === 0) return null;

  const teamsById = new Map(board.teams.map((t) => [t.id, t]));
  const eventsById = new Map(events.map((e) => [e.id, e]));

  const filtered = filterEventId
    ? scheduledAll.filter((m) => m.event === filterEventId)
    : scheduledAll;

  const cells: LiveMatrixCell[] = filtered
    .map((m) => {
      const startMs = Date.parse(m.time!);
      if (!Number.isFinite(startMs) || !m.court) return null;
      const mins = Math.max(5, m.minutes || 25);
      const vnDateTime = msToVnLocal(startMs);
      const endVnTime = msToVnLocal(startMs + mins * 60000).slice(11, 16);
      const ev = eventsById.get(m.event);

      return {
        id: m.id,
        eventId: m.event,
        eventNameVi: ev?.nameVi || m.event,
        eventNameEn: ev?.nameEn || m.event,
        matchNumber: m.number,
        label: m.label,
        status: m.status,
        court: m.court,
        time: m.time!,
        minutes: mins,
        vnDateTime,
        endVnTime,
        teamAName: teamsById.get(m.a || '')?.name || m.left || '—',
        teamBName: teamsById.get(m.b || '')?.name || m.right || '—',
        winnerSide: m.winner ? (m.winner === m.a ? 'a' : 'b') : null,
        scoreText: formatScores(m),
      } satisfies LiveMatrixCell;
    })
    .filter((c): c is LiveMatrixCell => c !== null)
    .sort(
      (a, b) =>
        a.vnDateTime.localeCompare(b.vnDateTime) ||
        a.court - b.court ||
        a.matchNumber - b.matchNumber
    );

  const slotMap = new Map<string, LiveMatrixRow>();
  let liveCount = 0;
  let completedCount = 0;

  for (const cell of cells) {
    if (cell.status === 'in_progress') liveCount += 1;
    if (cell.winnerSide !== null || cell.status === 'completed') completedCount += 1;

    let row = slotMap.get(cell.vnDateTime);
    if (!row) {
      row = {
        vnDateTime: cell.vnDateTime,
        endVnTime: cell.endVnTime,
        byCourt: {},
      };
      slotMap.set(cell.vnDateTime, row);
    }
    if (!row.byCourt[cell.court]) {
      row.byCourt[cell.court] = [];
    }
    row.byCourt[cell.court].push(cell);
  }

  const usedCourts = Array.from(new Set(cells.map((c) => c.court))).sort((a, b) => a - b);
  const rows = Array.from(slotMap.values()).sort((a, b) =>
    a.vnDateTime.localeCompare(b.vnDateTime)
  );
  const firstStartVn = cells.length ? cells[0].vnDateTime : null;
  const lastEndMs = cells.reduce(
    (max, c) => Math.max(max, Date.parse(c.time) + c.minutes * 60000),
    0
  );
  const lastEndVn = cells.length ? msToVnLocal(lastEndMs) : null;

  return {
    allScheduledCount: scheduledAll.length,
    filteredScheduledCount: cells.length,
    liveCount,
    completedCount,
    usedCourts,
    firstStartVn,
    lastEndVn,
    rows,
  };
}

function getRoundTitle(round: number, maxRound: number, en: boolean): string {
  const remaining = maxRound - round;
  if (remaining === 0) return en ? 'Final' : 'Chung kết';
  if (remaining === 1) return en ? 'Semifinals' : 'Bán kết';
  if (remaining === 2) return en ? 'Quarterfinals' : 'Tứ kết';
  return en ? `Round of ${2 ** (remaining + 1)}` : `Vòng 1/${2 ** remaining}`;
}

function qualificationForRank(
  rank: number,
  numGroups: number,
  event: MockEvent
): 'direct' | 'contender' | null {
  if (numGroups === 1) {
    return rank <= 2 ? 'direct' : null;
  }
  if (event.advancementRule === 'winners_only' || event.advancingPerGroup === 1) {
    return rank === 1 ? 'direct' : null;
  }
  const isPow2 = (numGroups & (numGroups - 1)) === 0;
  if (event.advancementRule === 'best_runner_ups' && !isPow2) {
    if (rank === 1) return 'direct';
    if (rank === 2) return 'contender';
    return null;
  }
  return rank <= 2 ? 'direct' : null;
}

function buildRealBracketRounds(
  koMatches: Match[],
  teamsById: Map<string, Team>,
  en: boolean
): { rounds: DiagramBracketRound[]; championName: string | null } {
  const byRound = new Map<number, Match[]>();
  let maxRound = 1;
  for (const m of koMatches) {
    if (m.round > maxRound) maxRound = m.round;
    const list = byRound.get(m.round);
    if (list) list.push(m);
    else byRound.set(m.round, [m]);
  }

  const rounds: DiagramBracketRound[] = Array.from(byRound.keys())
    .sort((a, b) => a - b)
    .map((round) => {
      const roundMatches = [...(byRound.get(round) ?? [])].sort(
        (a, b) => a.position - b.position || a.number - b.number
      );
      return {
        round,
        title: getRoundTitle(round, maxRound, en),
        nodes: roundMatches.map((m) => {
          const teamA = m.a ? teamsById.get(m.a) : undefined;
          const teamB = m.b ? teamsById.get(m.b) : undefined;
          const isByeA = m.left === 'BYE';
          const isByeB = m.right === 'BYE';
          const vnTime = m.time ? msToVnLocal(Date.parse(m.time)).slice(11, 16) : undefined;

          return {
            id: m.id,
            isRealMatch: true,
            matchNumber: m.number,
            round: m.round,
            position: m.position,
            status: m.status,
            bye: m.bye,
            court: m.court,
            vnTime,
            sideA: {
              name: teamA?.name || m.left || (en ? 'TBD' : 'Chờ đối thủ'),
              seed: teamA?.seed,
              isPlaceholder: !teamA,
              isBye: isByeA,
              isWinner: Boolean(m.winner && m.a && m.winner === m.a),
              scores: m.games.map((g) => g.scoreA),
              livePoints: m.status === 'in_progress' ? m.pa : undefined,
            },
            sideB: {
              name: teamB?.name || m.right || (en ? 'TBD' : 'Chờ đối thủ'),
              seed: teamB?.seed,
              isPlaceholder: !teamB,
              isBye: isByeB,
              isWinner: Boolean(m.winner && m.b && m.winner === m.b),
              scores: m.games.map((g) => g.scoreB),
              livePoints: m.status === 'in_progress' ? m.pb : undefined,
            },
          };
        }),
      };
    });

  const finalRound = rounds[rounds.length - 1];
  const finalMatch = finalRound?.nodes[0];
  let championName: string | null = null;
  if (finalMatch) {
    if (finalMatch.sideA.isWinner) championName = finalMatch.sideA.name;
    else if (finalMatch.sideB.isWinner) championName = finalMatch.sideB.name;
  }

  return { rounds, championName };
}

function buildProjectedBracketFromGroups(
  event: MockEvent,
  groups: DiagramGroupPool[],
  offsetNumber: number,
  en: boolean
): DiagramBracketRound[] {
  if (groups.length === 0) return [];

  const placeholderHints = new Map<string, string>();
  const rankTitle = (rank: number, letter: string) =>
    rank === 1
      ? en
        ? `1st Group ${letter}`
        : `Nhất Bảng ${letter}`
      : en
        ? `2nd Group ${letter}`
        : `Nhì Bảng ${letter}`;

  const qualifiedSlots: GroupAdvancementSlot[] = [];
  for (let gIdx = 0; gIdx < groups.length; gIdx += 1) {
    const grp = groups[gIdx];
    for (const rank of [1, 2]) {
      const standing = grp.standings[rank - 1];
      const rawPh = `${rank === 1 ? 'Nhất' : 'Nhì'} ${grp.group}`;
      const localizedTitle = rankTitle(rank, grp.group);
      let entry: EngineEntry | undefined;

      if (standing) {
        if (grp.isComplete) {
          entry = {
            id: standing.entryId,
            name: standing.entryName,
            seed: standing.seed,
          };
          placeholderHints.set(standing.entryId, localizedTitle);
        } else if (grp.completedMatches > 0) {
          placeholderHints.set(rawPh, `${en ? 'Tentative' : 'Tạm dẫn'}: ${standing.entryName}`);
        }
      }

      qualifiedSlots.push({
        groupIdx: gIdx,
        groupLetter: grp.group,
        rank,
        entry,
        standing,
      });
    }
  }

  let bracketMatches: EngineBracketMatch[] = [];
  if (groups.length === 1) {
    const first = qualifiedSlots.find((s) => s.rank === 1);
    const second = qualifiedSlots.find((s) => s.rank === 2);
    const e1: EngineEntry = first?.entry ?? {
      id: 'proj-1A',
      name: rankTitle(1, groups[0].group),
    };
    const e2: EngineEntry = second?.entry ?? {
      id: 'proj-2A',
      name: rankTitle(2, groups[0].group),
    };
    if (!first?.entry && groups[0].completedMatches > 0 && groups[0].standings[0]) {
      placeholderHints.set(
        e1.name,
        `${en ? 'Tentative' : 'Tạm dẫn'}: ${groups[0].standings[0].entryName}`
      );
    }
    if (!second?.entry && groups[0].completedMatches > 0 && groups[0].standings[1]) {
      placeholderHints.set(
        e2.name,
        `${en ? 'Tentative' : 'Tạm dẫn'}: ${groups[0].standings[1].entryName}`
      );
    }
    bracketMatches = generateKnockoutBracket([e1, e2]);
  } else if (event.advancementRule === 'winners_only' || event.advancingPerGroup === 1) {
    const winnersOnly: EngineEntry[] = groups.map((grp, idx) => {
      const slot = qualifiedSlots.find((s) => s.groupIdx === idx && s.rank === 1);
      if (slot?.entry) return slot.entry;
      const title = rankTitle(1, grp.group);
      if (grp.completedMatches > 0 && grp.standings[0]) {
        placeholderHints.set(
          title,
          `${en ? 'Tentative' : 'Tạm dẫn'}: ${grp.standings[0].entryName}`
        );
      }
      return { id: `proj-1-${grp.group}`, name: title };
    });
    bracketMatches = generateKnockoutBracket(winnersOnly);
  } else if (
    event.advancementRule !== 'best_runner_ups' &&
    2 ** Math.ceil(Math.log2(2 * groups.length)) > 3 * groups.length
  ) {
    const entries = qualifiedSlots
      .sort((a, b) => a.rank - b.rank || a.groupIdx - b.groupIdx)
      .map((slot, idx) => {
        if (slot.entry) return { ...slot.entry, seed: idx + 1 };
        const grp = groups[slot.groupIdx];
        const title = rankTitle(slot.rank, slot.groupLetter);
        if (grp && grp.completedMatches > 0 && grp.standings[slot.rank - 1]) {
          placeholderHints.set(
            title,
            `${en ? 'Tentative' : 'Tạm dẫn'}: ${grp.standings[slot.rank - 1].entryName}`
          );
        }
        return { id: `proj-${slot.rank}-${slot.groupLetter}`, name: title };
      });
    bracketMatches = generateKnockoutBracket(entries);
  } else {
    const rawMapping = event.knockoutMapping || 'cross_p1';
    const mappingMode: KnockoutMappingMode =
      rawMapping === 'random' ? 'cross_p1' : (rawMapping as KnockoutMappingMode);
    bracketMatches = generateGroupToKnockoutBracket(groups.length, qualifiedSlots, mappingMode, {
      advancementRule: (event.advancementRule || 'all_top_two') as GroupAdvancementRule,
    });
  }

  if (bracketMatches.length === 0) return [];

  const byRound = new Map<number, EngineBracketMatch[]>();
  let maxRound = 1;
  for (const bm of bracketMatches) {
    if (bm.round > maxRound) maxRound = bm.round;
    const list = byRound.get(bm.round);
    if (list) list.push(bm);
    else byRound.set(bm.round, [bm]);
  }

  const formatProjectedSide = (
    entry: EngineEntry | undefined,
    feederNum: number | undefined,
    placeholder: string | undefined
  ): DiagramBracketSide => {
    if (entry) {
      return {
        name: entry.name,
        hint: placeholderHints.get(entry.id) ?? placeholderHints.get(entry.name),
        seed: entry.seed,
        isPlaceholder: entry.id.startsWith('proj-'),
        isBye: false,
        isWinner: false,
        scores: [],
      };
    }
    if (placeholder === 'BYE') {
      return {
        name: 'BYE',
        isPlaceholder: true,
        isBye: true,
        isWinner: false,
        scores: [],
      };
    }
    if (feederNum) {
      const n = offsetNumber + feederNum;
      return {
        name: en ? `Winner M${n}` : `Thắng trận #${n}`,
        isPlaceholder: true,
        isBye: false,
        isWinner: false,
        scores: [],
      };
    }
    const raw = placeholder || '';
    const matchSlot = raw.match(/^(Nhất|Nhì)\s+([A-Z])$/);
    const localized = matchSlot
      ? rankTitle(matchSlot[1] === 'Nhất' ? 1 : 2, matchSlot[2])
      : raw || (en ? 'TBD' : 'Chờ vòng bảng');
    return {
      name: localized,
      hint: placeholderHints.get(raw),
      isPlaceholder: true,
      isBye: false,
      isWinner: false,
      scores: [],
    };
  };

  return Array.from(byRound.keys())
    .sort((a, b) => a - b)
    .map((round) => {
      const list = [...(byRound.get(round) ?? [])].sort(
        (a, b) => a.position - b.position || a.matchNumber - b.matchNumber
      );
      return {
        round,
        title: getRoundTitle(round, maxRound, en),
        nodes: list.map((bm) => ({
          id: `proj-${round}-${bm.position}`,
          isRealMatch: false,
          matchNumber: offsetNumber + bm.matchNumber,
          round,
          position: bm.position,
          status: 'projected',
          bye: bm.placeholder1 === 'BYE' || bm.placeholder2 === 'BYE',
          sideA: formatProjectedSide(bm.entry1, bm.feederMatch1Number, bm.placeholder1),
          sideB: formatProjectedSide(bm.entry2, bm.feederMatch2Number, bm.placeholder2),
        })),
      };
    });
}

export function buildEventDiagram(options: {
  event: MockEvent;
  teams: Team[];
  matches: Match[];
  en: boolean;
}): EventDiagramData {
  const { event, teams, matches, en } = options;
  const teamsById = new Map(teams.map((t) => [t.id, t]));
  const groupMatches = matches.filter((m) => m.stage === 'group');
  const koMatches = matches.filter((m) => m.stage === 'knockout');

  if (event.format === 'round_robin') {
    const rrStandings = calculateGroupStandings(
      teams,
      groupMatches.map((m) => ({
        entryAId: m.a!,
        entryBId: m.b!,
        scores: m.games,
        winnerId: m.winner,
        isFinished: Boolean(m.winner),
      }))
    ).map((row) => ({
      ...row,
      seed: teamsById.get(row.entryId)?.seed,
    }));

    const cells: Record<string, Record<string, DiagramRoundRobinCell>> = {};
    for (const rowTeam of rrStandings) {
      cells[rowTeam.entryId] = {};
      for (const colTeam of rrStandings) {
        if (rowTeam.entryId === colTeam.entryId) {
          cells[rowTeam.entryId][colTeam.entryId] = {
            won: null,
            text: '—',
            status: 'self',
          };
          continue;
        }
        const match = groupMatches.find(
          (m) =>
            (m.a === rowTeam.entryId && m.b === colTeam.entryId) ||
            (m.a === colTeam.entryId && m.b === rowTeam.entryId)
        );
        if (!match) {
          cells[rowTeam.entryId][colTeam.entryId] = {
            won: null,
            text: '—',
            status: 'pending',
          };
          continue;
        }
        const isRowA = match.a === rowTeam.entryId;
        const scoreParts = match.games.map((g) =>
          isRowA ? `${g.scoreA}-${g.scoreB}` : `${g.scoreB}-${g.scoreA}`
        );
        if (match.status === 'in_progress') {
          scoreParts.push(isRowA ? `${match.pa}-${match.pb}` : `${match.pb}-${match.pa}`);
        }
        const fallback = match.time
          ? `${en ? 'C' : 'S'}${match.court || '?'} · ${msToVnLocal(Date.parse(match.time)).slice(11, 16)}`
          : `#${match.number}`;
        cells[rowTeam.entryId][colTeam.entryId] = {
          matchId: match.id,
          won: match.winner ? match.winner === rowTeam.entryId : null,
          text: scoreParts.length > 0 ? scoreParts.join(', ') : fallback,
          status: match.status,
        };
      }
    }

    return {
      format: event.format,
      groups: [],
      bracket: null,
      roundRobin: {
        standings: rrStandings,
        cells,
      },
    };
  }

  const groupLetters = Array.from(
    new Set(groupMatches.map((m) => m.group).filter((g): g is string => Boolean(g)))
  ).sort();

  const groups: DiagramGroupPool[] = groupLetters.map((group) => {
    const games = groupMatches
      .filter((m) => m.group === group)
      .sort((a, b) => a.round - b.round || a.number - b.number);
    const ids = new Set(games.flatMap((m) => [m.a, m.b]));
    const poolTeams = teams.filter((t) => ids.has(t.id)).sort((a, b) => a.id.localeCompare(b.id));
    const standingsRaw = calculateGroupStandings(
      poolTeams,
      games.map((m) => ({
        entryAId: m.a!,
        entryBId: m.b!,
        scores: m.games,
        winnerId: m.winner,
        isFinished: Boolean(m.winner),
      }))
    );

    const standings: DiagramStandingRow[] = standingsRaw.map((row) => ({
      ...row,
      seed: teamsById.get(row.entryId)?.seed,
      qualification: qualificationForRank(row.rank, groupLetters.length, event),
    }));

    const completedMatches = games.filter((m) => Boolean(m.winner)).length;

    return {
      group,
      completedMatches,
      totalMatches: games.length,
      isComplete: games.length > 0 && completedMatches === games.length,
      standings,
      matches: games.map((m) => ({
        id: m.id,
        number: m.number,
        label: m.label,
        teamAName: teamsById.get(m.a || '')?.name || m.left || '—',
        teamBName: teamsById.get(m.b || '')?.name || m.right || '—',
        winnerSide: m.winner ? (m.winner === m.a ? 'a' : 'b') : null,
        status: m.status,
        court: m.court,
        vnTime: m.time ? msToVnLocal(Date.parse(m.time)).slice(11, 16) : undefined,
        scoreText: formatScores(m),
      })),
    };
  });

  if (koMatches.length > 0) {
    const built = buildRealBracketRounds(koMatches, teamsById, en);
    return {
      format: event.format,
      groups,
      bracket: {
        isProjected: false,
        rounds: built.rounds,
        championName: built.championName,
      },
      roundRobin: null,
    };
  }

  if (event.format === 'group_knockout' && groups.length > 0) {
    const projectedRounds = buildProjectedBracketFromGroups(event, groups, groupMatches.length, en);
    return {
      format: event.format,
      groups,
      bracket:
        projectedRounds.length > 0
          ? {
              isProjected: true,
              rounds: projectedRounds,
              championName: null,
            }
          : null,
      roundRobin: null,
    };
  }

  return {
    format: event.format,
    groups,
    bracket: null,
    roundRobin: null,
  };
}
