import { describe, expect, it } from 'vitest';
import type { MockEvent } from '@/data/mockTournaments';
import { computeAutoSchedule, msToVnLocal } from './autoSchedule';
import type { Board } from './engine';

const baseEvents: MockEvent[] = [
  {
    id: 'ev-md',
    nameVi: 'Đôi Nam',
    nameEn: "Men's Doubles",
    eventType: 'md',
    entryFee: 0,
    maxEntries: 16,
    currentEntries: 0,
    format: 'group_knockout',
  },
  {
    id: 'ev-xd',
    nameVi: 'Đôi Nam Nữ',
    nameEn: 'Mixed Doubles',
    eventType: 'xd',
    entryFee: 0,
    maxEntries: 16,
    currentEntries: 0,
    format: 'group_knockout',
  },
];

describe('computeAutoSchedule', () => {
  it('packs matches across selected subset of courts respecting duration + buffer', () => {
    const board: Board = {
      published: false,
      teams: [
        { id: 't1', event: 'ev-md', name: 'An / Bình', members: ['a1', 'a2'] },
        { id: 't2', event: 'ev-md', name: 'Cường / Dũng', members: ['a3', 'a4'] },
        { id: 't3', event: 'ev-md', name: 'Giang / Hải', members: ['a5', 'a6'] },
        { id: 't4', event: 'ev-md', name: 'Khánh / Long', members: ['a7', 'a8'] },
      ],
      matches: [
        {
          id: 'm1',
          event: 'ev-md',
          stage: 'group',
          round: 1,
          position: 0,
          number: 1,
          label: 'Bảng A · Vòng 1',
          a: 't1',
          b: 't2',
          games: [],
          pa: 0,
          pb: 0,
          version: 0,
          status: 'ready',
          bye: false,
          minutes: 30,
        },
        {
          id: 'm2',
          event: 'ev-md',
          stage: 'group',
          round: 1,
          position: 1,
          number: 2,
          label: 'Bảng B · Vòng 1',
          a: 't3',
          b: 't4',
          games: [],
          pa: 0,
          pb: 0,
          version: 0,
          status: 'ready',
          bye: false,
          minutes: 30,
        },
        {
          id: 'm3',
          event: 'ev-md',
          stage: 'group',
          round: 2,
          position: 0,
          number: 3,
          label: 'Bảng A · Vòng 2',
          a: 't1',
          b: 't3',
          games: [],
          pa: 0,
          pb: 0,
          version: 0,
          status: 'ready',
          bye: false,
          minutes: 30,
        },
      ],
    };

    const result = computeAutoSchedule({
      board,
      events: baseEvents,
      tournamentStartDate: '2026-12-27',
      tournamentEndDate: '2026-12-27',
      courtsCount: 4,
      scope: 'all_events',
      currentEventId: 'ev-md',
      mode: 'unscheduled_only',
      date: '2026-12-27',
      startTime: '08:00',
      courts: [1, 3, 4],
      matchMinutes: 25,
      turnaroundMinutes: 5,
      restMinutes: 15,
      matchPlayerNames: true,
      breakEnabled: false,
      breakStart: '11:30',
      breakEnd: '13:30',
    });

    expect(result.assignments).toHaveLength(3);
    expect(result.overflowMatches).toHaveLength(0);
    // All assigned courts belong only to the chosen [1, 3, 4] subset (Court 2 never used)
    expect(result.assignments.every((a) => [1, 3, 4].includes(a.court))).toBe(true);
    expect(result.assignments.some((a) => a.court === 2)).toBe(false);

    const a1 = result.assignments.find((a) => a.id === 'm1')!;
    const a2 = result.assignments.find((a) => a.id === 'm2')!;
    const a3 = result.assignments.find((a) => a.id === 'm3')!;
    expect(a1.vnDateTime).toBe('2026-12-27T08:00');
    expect(a2.vnDateTime).toBe('2026-12-27T08:00');
    // m3 shares t1 (with m1) and t3 (with m2), both end 08:25 => must wait >= 15m rest => 08:40
    expect(a3.vnDateTime).toBe('2026-12-27T08:40');
  });

  it('prevents cross-event athlete overlap by both athleteId and player name and enforces rest buffer', () => {
    const board: Board = {
      published: false,
      teams: [
        // Manual entries across 2 events often have distinct athlete_ids, sharing player name "Thạnh"
        { id: 'md-1', event: 'ev-md', name: 'Thạnh / Phước', members: ['ath-md-1', 'ath-md-2'] },
        { id: 'md-2', event: 'ev-md', name: 'Hưng / Danh', members: ['ath-md-3', 'ath-md-4'] },
        { id: 'xd-1', event: 'ev-xd', name: 'Thạnh / Huyền', members: ['ath-xd-1', 'ath-xd-2'] },
        { id: 'xd-2', event: 'ev-xd', name: 'Cường / Vân', members: ['ath-xd-3', 'ath-xd-4'] },
        { id: 'xd-3', event: 'ev-xd', name: 'Lăng / Vy', members: ['ath-xd-5', 'ath-xd-6'] },
        { id: 'xd-4', event: 'ev-xd', name: 'A Hiên / Oanh', members: ['ath-xd-7', 'ath-xd-8'] },
      ],
      matches: [
        {
          id: 'm-md-1',
          event: 'ev-md',
          stage: 'group',
          round: 1,
          position: 0,
          number: 1,
          label: 'Đôi Nam · Vòng 1',
          a: 'md-1',
          b: 'md-2',
          games: [],
          pa: 0,
          pb: 0,
          version: 0,
          status: 'ready',
          bye: false,
          minutes: 25,
        },
        {
          id: 'm-xd-1',
          event: 'ev-xd',
          stage: 'group',
          round: 1,
          position: 0,
          number: 1,
          label: 'Đôi Nam Nữ · Vòng 1',
          a: 'xd-1',
          b: 'xd-2',
          games: [],
          pa: 0,
          pb: 0,
          version: 0,
          status: 'ready',
          bye: false,
          minutes: 25,
        },
        {
          id: 'm-xd-2',
          event: 'ev-xd',
          stage: 'group',
          round: 1,
          position: 1,
          number: 2,
          label: 'Đôi Nam Nữ · Vòng 1',
          a: 'xd-3',
          b: 'xd-4',
          games: [],
          pa: 0,
          pb: 0,
          version: 0,
          status: 'ready',
          bye: false,
          minutes: 25,
        },
      ],
    };

    const result = computeAutoSchedule({
      board,
      events: baseEvents,
      tournamentStartDate: '2026-12-27',
      tournamentEndDate: '2026-12-27',
      courtsCount: 4,
      scope: 'all_events',
      currentEventId: 'ev-md',
      mode: 'unscheduled_only',
      date: '2026-12-27',
      startTime: '08:00',
      courts: [1, 2],
      matchMinutes: 25,
      turnaroundMinutes: 5,
      restMinutes: 15,
      matchPlayerNames: true,
      breakEnabled: false,
      breakStart: '11:30',
      breakEnd: '13:30',
    });

    expect(result.crossEventSharedPlayersCount).toBe(1);
    const md1 = result.assignments.find((a) => a.id === 'm-md-1')!;
    const xd1 = result.assignments.find((a) => a.id === 'm-xd-1')!;
    const xd2 = result.assignments.find((a) => a.id === 'm-xd-2')!;

    // At 08:00 on 2 courts: m-md-1 (Thạnh) goes Court 1, and Court 2 picks independent m-xd-2 instead of conflicting m-xd-1!
    expect(md1.vnDateTime).toBe('2026-12-27T08:00');
    expect(xd2.vnDateTime).toBe('2026-12-27T08:00');
    // Thạnh finishes at 08:25 + 15m rest => m-xd-1 cannot start before 08:40
    expect(xd1.vnDateTime).toBe('2026-12-27T08:40');
  });

  it('skips lunch break window and respects pre-scheduled matches in unscheduled_only mode', () => {
    const board: Board = {
      published: false,
      teams: [
        { id: 't1', event: 'ev-md', name: 'P1 / P2', members: ['a1', 'a2'] },
        { id: 't2', event: 'ev-md', name: 'P3 / P4', members: ['a3', 'a4'] },
        { id: 't3', event: 'ev-md', name: 'P5 / P6', members: ['a5', 'a6'] },
        { id: 't4', event: 'ev-md', name: 'P7 / P8', members: ['a7', 'a8'] },
      ],
      matches: [
        {
          id: 'fixed-1',
          event: 'ev-md',
          stage: 'group',
          round: 1,
          position: 0,
          number: 1,
          label: 'Trận 1',
          a: 't1',
          b: 't2',
          games: [],
          pa: 0,
          pb: 0,
          version: 1,
          status: 'ready',
          bye: false,
          court: 1,
          time: '2026-12-27T11:00:00+07:00',
          minutes: 25,
        },
        {
          id: 'new-1',
          event: 'ev-md',
          stage: 'group',
          round: 1,
          position: 1,
          number: 2,
          label: 'Trận 2',
          a: 't3',
          b: 't4',
          games: [],
          pa: 0,
          pb: 0,
          version: 0,
          status: 'ready',
          bye: false,
          minutes: 25,
        },
      ],
    };

    // Starting at 11:20 on Court 1 overlaps 11:30–13:30 break => jumps cleanly to 13:30!
    const result = computeAutoSchedule({
      board,
      events: baseEvents,
      tournamentStartDate: '2026-12-27',
      tournamentEndDate: '2026-12-27',
      courtsCount: 1,
      scope: 'all_events',
      currentEventId: 'ev-md',
      mode: 'unscheduled_only',
      date: '2026-12-27',
      startTime: '11:20',
      courts: [1],
      matchMinutes: 25,
      turnaroundMinutes: 5,
      restMinutes: 15,
      matchPlayerNames: true,
      breakEnabled: true,
      breakStart: '11:30',
      breakEnd: '13:30',
    });

    expect(result.assignments).toHaveLength(1);
    expect(result.assignments[0].id).toBe('new-1');
    expect(msToVnLocal(Date.parse(result.assignments[0].time))).toBe('2026-12-27T13:30');
  });
});
