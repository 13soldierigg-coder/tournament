import { describe, it, expect } from 'vitest';
import {
  applyAction,
  applyBatchSchedule,
  applyResetDraw,
  buildPlan,
  medals,
  tables,
  type Board,
} from './engine';
import type { MockEvent } from '@/data/mockTournaments';
const short = { gamesPerMatch: 1, pointsPerGame: 1, isSuddenDeath: true };
const event: MockEvent = {
  id: 'md',
  nameVi: 'Đôi nam',
  nameEn: 'MD',
  eventType: 'md',
  entryFee: 0,
  maxEntries: 64,
  currentEntries: 0,
  format: 'knockout',
  stageConfigs: { group: short, knockout: short },
};
function fixture(n: number): Board {
  return {
    teams: Array.from({ length: n }, (_, i) => ({
      id: String(i),
      name: 'Team ' + i,
      members: ['player-' + i],
      event: 'md',
    })),
    matches: [],
    published: false,
  };
}
function playAll(b: Board, e: MockEvent) {
  let board = b;
  for (const { id, bye } of b.matches.filter((m) => !m.winner)) {
    if (bye) continue;
    const version = board.matches.find((m) => m.id === id)!.version;
    board = applyAction(board, e, {
      type: 'schedule',
      data: { id, version, court: 1, minutes: 30, time: '2027-01-01T08:00:00+07:00' },
    });
    board = applyAction(board, e, { type: 'start', data: { id, version: version + 1 } });
    board = applyAction(board, e, { type: 'point', data: { id, version: version + 2, side: 'a' } });
  }
  return board;
}
describe('competition lifecycle', () => {
  it.each([2, 3, 4, 5, 7, 8, 13, 16, 31])(
    'handles %i entries, byes, promotion and locking',
    (n) => {
      const b = fixture(n);
      const data = buildPlan(b, event, 1, { 0: 1, 1: 2 });
      const end = playAll(applyAction(b, event, { type: 'draw', data }), event);
      expect(end.matches.filter((m) => !m.bye && m.winner)).toHaveLength(n - 1);
      const awards = medals(end, event);
      expect(awards.filter((x) => x.place === 1)).toHaveLength(1);
      const published = applyAction(end, event, { type: 'publish', data: { medals: awards } });
      expect(() => applyAction(published, event, { type: 'draw', data })).toThrow('LOCKED');
    }
  );
  it.each([2, 3, 4, 5, 6, 7, 8, 9])('qualifies from %i pools and plays through final', (groups) => {
    const e = { ...event, format: 'group_knockout' as const };
    const b = fixture(groups * 2);
    const group = playAll(
      applyAction(b, e, { type: 'draw', data: buildPlan(b, e, groups, {}) }),
      e
    );
    expect(tables(group, e.id)).toHaveLength(groups);
    expect(medals(group, e)).toHaveLength(0);
    const ko = buildPlan(group, e, groups, {}, true);
    const end = playAll(applyAction(group, e, { type: 'advance', data: ko }), e);
    expect(end.matches.filter((m) => m.stage === 'knockout' && !m.bye && m.winner)).toHaveLength(
      2 * groups - 1
    );
    expect(medals(end, e)[0].id).toBeTruthy();
  });
  it('plays a round robin once per pair', () => {
    const e = { ...event, format: 'round_robin' as const };
    const b = fixture(5);
    const end = playAll(applyAction(b, e, { type: 'draw', data: buildPlan(b, e, 1, {}) }), e);
    expect(end.matches).toHaveLength(10);
    expect(tables(end, e.id)[0].rows.every((r) => r.matchesPlayed === 4)).toBe(true);
    expect(medals(end, e)).toHaveLength(3);
  });
  it('rejects duplicate seeds, stale updates and conflicts across events', () => {
    const b = fixture(4);
    expect(() => buildPlan(b, event, 1, { 0: 1, 1: 1 })).toThrow('BAD_SEEDS');
    const board = applyAction(b, event, { type: 'draw', data: buildPlan(b, event, 1, {}) });
    const [a, c] = board.matches;
    const x = { id: a.id, version: 0, time: '2027-01-01T08:00:00+07:00', court: 1, minutes: 30 };
    const next = applyAction(board, event, { type: 'schedule', data: x });
    expect(() => applyAction(next, event, { type: 'schedule', data: x })).toThrow(
      'VERSION_CONFLICT'
    );
    expect(() => applyAction(next, event, { type: 'schedule', data: { ...x, id: c.id } })).toThrow(
      'CONFLICT'
    );
    next.matches[0].event = 'other';
    next.teams.forEach((t) => (t.members = ['same']));
    expect(() =>
      applyAction(next, event, { type: 'schedule', data: { ...x, id: c.id, court: 2 } })
    ).toThrow('CONFLICT');
  });

  it('applies batch schedule atomically across swaps and blocks conflicts', () => {
    const b = fixture(4);
    const board = applyAction(b, event, { type: 'draw', data: buildPlan(b, event, 1, {}) });
    const [m1, m2] = board.matches;
    const initial = applyBatchSchedule(board, [
      { id: m1.id, court: 1, time: '2027-01-01T08:00:00+07:00', minutes: 25 },
      { id: m2.id, court: 2, time: '2027-01-01T08:00:00+07:00', minutes: 25 },
    ]);
    expect(initial.matches.find((m) => m.id === m1.id)?.court).toBe(1);
    expect(initial.matches.find((m) => m.id === m2.id)?.court).toBe(2);

    // Atomically swapping courts between m1 and m2 must succeed without intermediate false conflict
    const swapped = applyBatchSchedule(initial, [
      { id: m1.id, court: 2, time: '2027-01-01T08:00:00+07:00', minutes: 25 },
      { id: m2.id, court: 1, time: '2027-01-01T08:00:00+07:00', minutes: 25 },
    ]);
    expect(swapped.matches.find((m) => m.id === m1.id)?.court).toBe(2);
    expect(swapped.matches.find((m) => m.id === m2.id)?.court).toBe(1);

    // Overlapping same-court batch must fail with CONFLICT
    expect(() =>
      applyBatchSchedule(swapped, [
        { id: m1.id, court: 1, time: '2027-01-01T08:00:00+07:00', minutes: 25 },
        { id: m2.id, court: 1, time: '2027-01-01T08:15:00+07:00', minutes: 25 },
      ])
    ).toThrow('CONFLICT');
  });

  it('resets test draws per-event or across the tournament with tiered unpairing and blocks published boards', () => {
    const b: Board = {
      published: false,
      teams: [
        { id: 't1', event: 'md', name: 'Pair 1', members: ['a1', 'a2'], seed: 1 },
        { id: 't2', event: 'md', name: 'Pair 2', members: ['a3', 'a4'], seed: 2 },
        { id: 'x1', event: 'xd', name: 'XD 1', members: ['a5', 'a6'], seed: 1 },
        { id: 'x2', event: 'xd', name: 'XD 2', members: ['a7', 'a8'] },
      ],
      matches: [],
    };
    const drawMd = buildPlan(b, event, 1, { t1: 1, t2: 2 });
    const withMd = applyAction(b, event, { type: 'draw', data: drawMd });
    const xdEvent = { ...event, id: 'xd', eventType: 'xd' as const, nameVi: 'XD', nameEn: 'XD' };
    const withBoth = applyAction(withMd, xdEvent, {
      type: 'draw',
      data: buildPlan(withMd, xdEvent, 1, {}),
    });

    // Single-event reset clears only md matches & seeds while preserving xd matches and md pairs
    const resetMdOnly = applyResetDraw(withBoth, { eventId: 'md' });
    expect(resetMdOnly.matches.some((m) => m.event === 'md')).toBe(false);
    expect(resetMdOnly.matches.some((m) => m.event === 'xd')).toBe(true);
    expect(resetMdOnly.teams.filter((t) => t.event === 'md')).toHaveLength(2);
    expect(resetMdOnly.teams.every((t) => t.event !== 'md' || t.seed === undefined)).toBe(true);

    // Full reset with unpairEventIds clears all matches and tiered pairs
    const resetAll = applyResetDraw(withBoth, { unpairEventIds: ['md', 'xd'] });
    expect(resetAll.matches).toHaveLength(0);
    expect(resetAll.teams).toHaveLength(0);

    expect(() => applyResetDraw({ ...withBoth, published: true })).toThrow('LOCKED');
  });

  it('supports point undo (-1), cancelling accidental start, game-transition undo, and downstream knockout rollback', () => {
    const bo3Event: MockEvent = {
      ...event,
      format: 'knockout',
      stageConfigs: {
        group: { gamesPerMatch: 1, pointsPerGame: 3, isSuddenDeath: true },
        knockout: { gamesPerMatch: 3, pointsPerGame: 2, isSuddenDeath: true },
      },
    };
    const b = fixture(4);
    const plan = buildPlan(b, bo3Event, 1, { 0: 1, 1: 2 });
    let board = applyAction(b, bo3Event, { type: 'draw', data: plan });
    const [m1, m2, finalMatch] = board.matches;

    // Schedule and start m1
    board = applyAction(board, bo3Event, {
      type: 'schedule',
      data: { id: m1.id, version: 0, time: '2027-01-01T08:00:00+07:00', court: 1, minutes: 30 },
    });
    board = applyAction(board, bo3Event, { type: 'start', data: { id: m1.id, version: 1 } });
    expect(board.matches.find((m) => m.id === m1.id)?.status).toBe('in_progress');

    // Undo accidental start at 0-0 -> returns to 'ready'
    board = applyAction(board, bo3Event, {
      type: 'undo_game',
      data: { id: m1.id, version: 2 },
    });
    expect(board.matches.find((m) => m.id === m1.id)?.status).toBe('ready');

    // Start again, score points, undo single point (-1)
    board = applyAction(board, bo3Event, { type: 'start', data: { id: m1.id, version: 3 } });
    board = applyAction(board, bo3Event, {
      type: 'point',
      data: { id: m1.id, version: 4, side: 'a' },
    });
    board = applyAction(board, bo3Event, {
      type: 'point',
      data: { id: m1.id, version: 5, side: 'b' },
    });
    expect(board.matches.find((m) => m.id === m1.id)?.pa).toBe(1);
    expect(board.matches.find((m) => m.id === m1.id)?.pb).toBe(1);

    board = applyAction(board, bo3Event, {
      type: 'unpoint',
      data: { id: m1.id, version: 6, side: 'b' },
    });
    expect(board.matches.find((m) => m.id === m1.id)?.pb).toBe(0);
    expect(() =>
      applyAction(board, bo3Event, {
        type: 'unpoint',
        data: { id: m1.id, version: 7, side: 'b' },
      })
    ).toThrow('INVALID_UNDO');

    // Win Game 1 (2-0) -> resets pa/pb to 0-0 and adds game 1
    board = applyAction(board, bo3Event, {
      type: 'point',
      data: { id: m1.id, version: 7, side: 'a' },
    });
    expect(board.matches.find((m) => m.id === m1.id)?.games).toEqual([{ scoreA: 2, scoreB: 0 }]);

    // Undo winning point of Game 1 -> restores 1-0 in_progress
    board = applyAction(board, bo3Event, {
      type: 'undo_game',
      data: { id: m1.id, version: 8 },
    });
    const afterUndoG1 = board.matches.find((m) => m.id === m1.id)!;
    expect(afterUndoG1.games).toEqual([]);
    expect(afterUndoG1.pa).toBe(1);
    expect(afterUndoG1.pb).toBe(0);

    // Finish match 2-0 across 2 games so m1 winner advances to Final
    board = applyAction(board, bo3Event, {
      type: 'point',
      data: { id: m1.id, version: afterUndoG1.version, side: 'a' },
    });
    board = applyAction(board, bo3Event, {
      type: 'point',
      data: { id: m1.id, version: board.matches.find((m) => m.id === m1.id)!.version, side: 'a' },
    });
    board = applyAction(board, bo3Event, {
      type: 'point',
      data: { id: m1.id, version: board.matches.find((m) => m.id === m1.id)!.version, side: 'a' },
    });
    expect(board.matches.find((m) => m.id === m1.id)?.status).toBe('completed');
    expect(board.matches.find((m) => m.id === finalMatch.id)?.a).toBeTruthy();

    // Undo completed match -> reopens m1 at 1-0 in Game 2 and clears Final slot
    board = applyAction(board, bo3Event, {
      type: 'undo_game',
      data: { id: m1.id, version: board.matches.find((m) => m.id === m1.id)!.version },
    });
    expect(board.matches.find((m) => m.id === m1.id)?.status).toBe('in_progress');
    expect(board.matches.find((m) => m.id === finalMatch.id)?.a).toBeUndefined();

    // Complete both m1 and m2 and start Final -> undoing m1 must fail with NEXT_MATCH_STARTED
    for (const semi of [m1, m2]) {
      const cur = board.matches.find((m) => m.id === semi.id)!;
      if (cur.status === 'ready') {
        board = applyAction(board, bo3Event, {
          type: 'schedule',
          data: {
            id: cur.id,
            version: cur.version,
            time: '2027-01-01T09:00:00+07:00',
            court: 2,
            minutes: 30,
          },
        });
        board = applyAction(board, bo3Event, {
          type: 'start',
          data: { id: cur.id, version: board.matches.find((m) => m.id === cur.id)!.version },
        });
      }
      while (board.matches.find((m) => m.id === semi.id)!.status !== 'completed') {
        board = applyAction(board, bo3Event, {
          type: 'point',
          data: {
            id: semi.id,
            version: board.matches.find((m) => m.id === semi.id)!.version,
            side: 'a',
          },
        });
      }
    }
    const readyFinal = board.matches.find((m) => m.id === finalMatch.id)!;
    board = applyAction(board, bo3Event, {
      type: 'schedule',
      data: {
        id: readyFinal.id,
        version: readyFinal.version,
        time: '2027-01-01T10:00:00+07:00',
        court: 1,
        minutes: 30,
      },
    });
    board = applyAction(board, bo3Event, {
      type: 'start',
      data: {
        id: readyFinal.id,
        version: board.matches.find((m) => m.id === readyFinal.id)!.version,
      },
    });

    expect(() =>
      applyAction(board, bo3Event, {
        type: 'undo_game',
        data: { id: m1.id, version: board.matches.find((m) => m.id === m1.id)!.version },
      })
    ).toThrow('NEXT_MATCH_STARTED');
  });

  it('allows setting, editing, and clearing match scores directly with bracket sync', () => {
    const bo3Event: MockEvent = {
      ...event,
      format: 'knockout',
      stageConfigs: {
        group: { gamesPerMatch: 1, pointsPerGame: 21, isSuddenDeath: true },
        knockout: { gamesPerMatch: 3, pointsPerGame: 21, maxCapPoints: 30, isSuddenDeath: false },
      },
    };
    const b = fixture(4);
    let board = applyAction(b, bo3Event, {
      type: 'draw',
      data: buildPlan(b, bo3Event, 1, { 0: 1, 1: 2 }),
    });
    const [m1, m2, finalMatch] = board.matches;

    // Directly set final score on unscheduled ready match -> completes m1 & fills Final slot
    board = applyAction(board, bo3Event, {
      type: 'set_score',
      data: {
        id: m1.id,
        version: m1.version,
        games: [
          { scoreA: 21, scoreB: 18 },
          { scoreA: 21, scoreB: 15 },
        ],
      },
    });
    const done1 = board.matches.find((m) => m.id === m1.id)!;
    expect(done1.status).toBe('completed');
    expect(done1.winner).toBe(m1.a);
    expect(board.matches.find((m) => m.id === finalMatch.id)?.a).toBe(m1.a);

    // Edit score to flip winner -> updates Final slot cleanly while Final is still pending
    board = applyAction(board, bo3Event, {
      type: 'set_score',
      data: {
        id: m1.id,
        version: done1.version,
        games: [
          { scoreA: 15, scoreB: 21 },
          { scoreA: 18, scoreB: 21 },
        ],
      },
    });
    expect(board.matches.find((m) => m.id === m1.id)?.winner).toBe(m1.b);
    expect(board.matches.find((m) => m.id === finalMatch.id)?.a).toBe(m1.b);

    // Reject invalid score
    expect(() =>
      applyAction(board, bo3Event, {
        type: 'set_score',
        data: {
          id: m2.id,
          version: m2.version,
          games: [{ scoreA: 15, scoreB: 12 }],
        },
      })
    ).toThrow('INVALID_SCORE');

    // Clear score back to ready -> clears Final slot
    board = applyAction(board, bo3Event, {
      type: 'set_score',
      data: {
        id: m1.id,
        version: board.matches.find((m) => m.id === m1.id)!.version,
        games: [],
      },
    });
    expect(board.matches.find((m) => m.id === m1.id)?.status).toBe('ready');
    expect(board.matches.find((m) => m.id === m1.id)?.winner).toBeUndefined();
    expect(board.matches.find((m) => m.id === finalMatch.id)?.a).toBeUndefined();
  });
});
