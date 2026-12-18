import { describe, expect, it } from 'vitest';
import type { MockEvent } from '@/data/mockTournaments';
import { applyAction, buildPlan, type Board } from './engine';
import { buildEventDiagram, buildLiveScheduleMatrix } from './diagram';

const mdEvent: MockEvent = {
  id: 'ev-md',
  nameVi: 'Đôi Nam',
  nameEn: "Men's Doubles",
  eventType: 'md',
  entryFee: 0,
  maxEntries: 16,
  currentEntries: 0,
  format: 'group_knockout',
};

const xdEvent: MockEvent = {
  id: 'ev-xd',
  nameVi: 'Đôi Nam Nữ',
  nameEn: 'Mixed Doubles',
  eventType: 'xd',
  entryFee: 0,
  maxEntries: 16,
  currentEntries: 0,
  format: 'group_knockout',
};

describe('diagram and persistent schedule matrix builders', () => {
  it('builds persistent live schedule matrix across events with score & status and event filter', () => {
    const board: Board = {
      published: false,
      teams: [
        { id: 't1', event: 'ev-md', name: 'Thạnh / Phước (ĐĐ)', members: ['a1', 'a2'] },
        { id: 't2', event: 'ev-md', name: 'Phước / A Hiên', members: ['a3', 'a4'] },
        { id: 't3', event: 'ev-xd', name: 'Lăng / Vy', members: ['a5', 'a6'] },
        { id: 't4', event: 'ev-xd', name: 'Cường / Vân', members: ['a7', 'a8'] },
      ],
      matches: [
        {
          id: 'm1',
          event: 'ev-md',
          stage: 'group',
          round: 1,
          position: 0,
          number: 1,
          group: 'A',
          label: 'Bảng A · Vòng 1',
          a: 't1',
          b: 't2',
          winner: 't1',
          games: [{ scoreA: 21, scoreB: 15 }],
          pa: 0,
          pb: 0,
          version: 2,
          status: 'completed',
          bye: false,
          court: 1,
          time: '2026-12-27T14:00:00+07:00',
          minutes: 15,
        },
        {
          id: 'm2',
          event: 'ev-xd',
          stage: 'group',
          round: 1,
          position: 0,
          number: 1,
          group: 'B',
          label: 'Bảng B · Vòng 1',
          a: 't3',
          b: 't4',
          games: [{ scoreA: 21, scoreB: 18 }],
          pa: 12,
          pb: 9,
          version: 3,
          status: 'in_progress',
          bye: false,
          court: 3,
          time: '2026-12-27T14:25:00+07:00',
          minutes: 15,
        },
      ],
    };

    const full = buildLiveScheduleMatrix({ board, events: [mdEvent, xdEvent] });
    expect(full).not.toBeNull();
    expect(full!.allScheduledCount).toBe(2);
    expect(full!.completedCount).toBe(1);
    expect(full!.liveCount).toBe(1);
    expect(full!.usedCourts).toEqual([1, 3]);
    expect(full!.rows).toHaveLength(2);
    expect(full!.rows[0].byCourt[1]?.[0].scoreText).toBe('21-15');
    expect(full!.rows[0].byCourt[1]?.[0].winnerSide).toBe('a');
    expect(full!.rows[1].byCourt[3]?.[0].scoreText).toBe('21-18, 12-9');

    const mdOnly = buildLiveScheduleMatrix({
      board,
      events: [mdEvent, xdEvent],
      filterEventId: 'ev-md',
    });
    expect(mdOnly!.allScheduledCount).toBe(2);
    expect(mdOnly!.filteredScheduledCount).toBe(1);
    expect(mdOnly!.usedCourts).toEqual([1]);
  });

  it('builds group pools and projected knockout bracket for 1-group and 2-group group_knockout events', () => {
    const teams = Array.from({ length: 8 }, (_, i) => ({
      id: `xd-${i + 1}`,
      event: 'ev-xd',
      name: `Đôi ${i + 1}`,
      members: [`m-${i + 1}`],
    }));
    const board = applyAction({ published: false, teams, matches: [] }, xdEvent, {
      type: 'draw',
      data: buildPlan({ published: false, teams, matches: [] }, xdEvent, 2, {}),
    });

    const diagram2 = buildEventDiagram({
      event: xdEvent,
      teams: board.teams,
      matches: board.matches,
      en: false,
    });
    expect(diagram2.groups).toHaveLength(2);
    expect(diagram2.groups.map((g) => g.group)).toEqual(['A', 'B']);
    expect(diagram2.groups[0].standings.filter((r) => r.qualification === 'direct')).toHaveLength(
      2
    );
    expect(diagram2.bracket).not.toBeNull();
    expect(diagram2.bracket!.isProjected).toBe(true);
    expect(diagram2.bracket!.rounds.map((r) => r.title)).toEqual(['Bán kết', 'Chung kết']);
    expect(diagram2.bracket!.rounds[0].nodes).toHaveLength(2);
    expect(diagram2.bracket!.rounds[0].nodes[0].sideA.name).toBe('Nhất Bảng A');
    expect(diagram2.bracket!.rounds[0].nodes[0].sideB.name).toBe('Nhì Bảng B');

    // 1-group pool -> projected Final directly (Nhất Bảng A vs Nhì Bảng A)
    const teams1 = teams.slice(0, 4).map((t) => ({ ...t, event: 'ev-md' }));
    const board1 = applyAction({ published: false, teams: teams1, matches: [] }, mdEvent, {
      type: 'draw',
      data: buildPlan({ published: false, teams: teams1, matches: [] }, mdEvent, 1, {}),
    });
    const diagram1 = buildEventDiagram({
      event: mdEvent,
      teams: board1.teams,
      matches: board1.matches,
      en: false,
    });
    expect(diagram1.groups).toHaveLength(1);
    expect(diagram1.bracket!.isProjected).toBe(true);
    expect(diagram1.bracket!.rounds).toHaveLength(1);
    expect(diagram1.bracket!.rounds[0].title).toBe('Chung kết');
    expect(diagram1.bracket!.rounds[0].nodes[0].sideA.name).toBe('Nhất Bảng A');
    expect(diagram1.bracket!.rounds[0].nodes[0].sideB.name).toBe('Nhì Bảng A');
  });

  it('builds round-robin cross-table matrix with scores and standings', () => {
    const rrEvent: MockEvent = { ...mdEvent, format: 'round_robin' };
    const teams = Array.from({ length: 4 }, (_, i) => ({
      id: `rr-${i + 1}`,
      event: rrEvent.id,
      name: `Cặp ${i + 1}`,
      members: [`p-${i + 1}`],
    }));
    const board = applyAction({ published: false, teams, matches: [] }, rrEvent, {
      type: 'draw',
      data: buildPlan({ published: false, teams, matches: [] }, rrEvent, 1, {}),
    });
    board.matches[0].winner = board.matches[0].a;
    board.matches[0].games = [
      { scoreA: 21, scoreB: 10 },
      { scoreA: 21, scoreB: 12 },
    ];
    board.matches[0].status = 'completed';

    const diagram = buildEventDiagram({
      event: rrEvent,
      teams: board.teams,
      matches: board.matches,
      en: false,
    });
    expect(diagram.roundRobin).not.toBeNull();
    expect(diagram.roundRobin!.standings).toHaveLength(4);
    const a = board.matches[0].a!;
    const b = board.matches[0].b!;
    expect(diagram.roundRobin!.cells[a][a].status).toBe('self');
    expect(diagram.roundRobin!.cells[a][b].won).toBe(true);
    expect(diagram.roundRobin!.cells[a][b].text).toBe('21-10, 21-12');
    expect(diagram.roundRobin!.cells[b][a].won).toBe(false);
    expect(diagram.roundRobin!.cells[b][a].text).toBe('10-21, 12-21');
  });
});
