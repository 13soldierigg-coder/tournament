import { describe, expect, it } from 'vitest';
import {
  analyzeTierBalance,
  generateTieredPairs,
  getEventPairingConfig,
  getPresetsForEventType,
  normalizePresetForEventType,
  swapDraftPlayers,
  type PairingCandidate,
  type TierCode,
} from './tieredPairing';

function makePlayers(
  specs: { name: string; tier: TierCode | null; club?: string | null }[]
): PairingCandidate[] {
  return specs.map((spec, idx) => ({
    id: `reg-${idx + 1}`,
    athleteId: `ath-${idx + 1}`,
    name: spec.name,
    club: spec.club ?? null,
    pairingTier: spec.tier,
  }));
}

describe('tieredPairing engine', () => {
  it('pairs 4-tier bell-curve rosters (A↔D, B↔C) into balanced strength-5 pairs', () => {
    const players = makePlayers([
      ...Array.from({ length: 4 }, (_, i) => ({ name: `VĐV A${i + 1}`, tier: 'A' as const })),
      ...Array.from({ length: 4 }, (_, i) => ({ name: `VĐV D${i + 1}`, tier: 'D' as const })),
      ...Array.from({ length: 8 }, (_, i) => ({ name: `VĐV B${i + 1}`, tier: 'B' as const })),
      ...Array.from({ length: 8 }, (_, i) => ({ name: `VĐV C${i + 1}`, tier: 'C' as const })),
    ]);

    const report = analyzeTierBalance(players, '4_tier');
    expect(report.isStrictBalanced).toBe(true);
    expect(report.strictPairsCount).toBe(12);
    expect(report.overflowPoolCount).toBe(0);

    const { pairs, unpaired } = generateTieredPairs({
      players,
      preset: '4_tier',
      rng: () => 0.37,
    });
    expect(pairs).toHaveLength(12);
    expect(unpaired).toHaveLength(0);
    for (const pair of pairs) {
      expect(pair.kind).toBe('strict');
      expect(pair.tierSum).toBe(5);
      expect(pair.deltaFromTarget).toBe(0);
    }
  });

  it('supports 3-tier symmetric rules (A↔C and self-paired B↔B)', () => {
    const players = makePlayers([
      { name: 'A1', tier: 'A' },
      { name: 'A2', tier: 'A' },
      { name: 'A3', tier: 'A' },
      { name: 'C1', tier: 'C' },
      { name: 'C2', tier: 'C' },
      { name: 'C3', tier: 'C' },
      { name: 'B1', tier: 'B' },
      { name: 'B2', tier: 'B' },
      { name: 'B3', tier: 'B' },
      { name: 'B4', tier: 'B' },
    ]);

    const report = analyzeTierBalance(players, '3_tier');
    expect(report.isStrictBalanced).toBe(true);
    expect(report.strictPairsCount).toBe(5);

    const { pairs, unpaired } = generateTieredPairs({ players, preset: '3_tier' });
    expect(pairs).toHaveLength(5);
    expect(unpaired).toHaveLength(0);
    expect(pairs.every((p) => p.tierSum === 4)).toBe(true);
  });

  it('avoids pairing athletes from the same club when avoidSameClub is enabled', () => {
    const players = makePlayers([
      { name: 'A_VT_1', tier: 'A', club: 'CLB VT' },
      { name: 'A_HN_2', tier: 'A', club: 'CLB Hà Nội' },
      { name: 'D_VT_1', tier: 'D', club: 'CLB VT' },
      { name: 'D_HN_2', tier: 'D', club: 'CLB Hà Nội' },
    ]);

    // Deterministic RNG that would pair index 0 with index 0 without club collision avoidance.
    const { pairs } = generateTieredPairs({
      players,
      preset: '4_tier',
      avoidSameClub: true,
      rng: () => 0.999,
    });
    expect(pairs).toHaveLength(2);
    expect(pairs.every((p) => !p.sameClub)).toBe(true);
  });

  it('handles imbalanced 4-tier pots with optional adjacent-tier overflow pairing', () => {
    const players = makePlayers([
      ...Array.from({ length: 5 }, (_, i) => ({ name: `A${i + 1}`, tier: 'A' as const })),
      ...Array.from({ length: 3 }, (_, i) => ({ name: `D${i + 1}`, tier: 'D' as const })),
      ...Array.from({ length: 5 }, (_, i) => ({ name: `B${i + 1}`, tier: 'B' as const })),
      ...Array.from({ length: 7 }, (_, i) => ({ name: `C${i + 1}`, tier: 'C' as const })),
    ]);

    const strictOnly = generateTieredPairs({
      players,
      preset: '4_tier',
      allowOverflow: false,
    });
    expect(strictOnly.pairs).toHaveLength(8);
    expect(strictOnly.unpaired).toHaveLength(4);

    const withOverflow = generateTieredPairs({
      players,
      preset: '4_tier',
      allowOverflow: true,
    });
    expect(withOverflow.pairs).toHaveLength(10);
    expect(withOverflow.unpaired).toHaveLength(0);
    expect(withOverflow.pairs.filter((p) => p.kind === 'strict')).toHaveLength(8);
    const overflowPairs = withOverflow.pairs.filter((p) => p.kind === 'overflow');
    expect(overflowPairs).toHaveLength(2);
    // Remaining 2 A (weight 4) + 2 C (weight 2) => sum 6 (delta +1 from target 5)
    expect(overflowPairs.every((p) => p.tierSum === 6 && p.deltaFromTarget === 1)).toBe(true);
  });

  it('enforces cross-gender mixed pairing in xd_2_tier and xd_4_tier without same-gender overflow', () => {
    const players = makePlayers([
      { name: 'Nam A1', tier: 'MA' },
      { name: 'Nam A2', tier: 'MA' },
      { name: 'Nữ B1', tier: 'FB' },
      { name: 'Nam B1', tier: 'MB' },
      { name: 'Nữ A1', tier: 'FA' },
    ]);

    const { pairs, unpaired } = generateTieredPairs({
      players,
      preset: 'xd_2_tier',
      allowOverflow: true,
    });
    expect(pairs).toHaveLength(2);
    expect(unpaired).toHaveLength(1);
    expect(unpaired[0].pairingTier).toBe('MA');
  });

  it('respects pinned pairs and supports swapping slots interactively', () => {
    const players = makePlayers([
      { name: 'A1', tier: 'A' },
      { name: 'A2', tier: 'A' },
      { name: 'D1', tier: 'D' },
      { name: 'D2', tier: 'D' },
    ]);

    const initial = generateTieredPairs({
      players,
      preset: '4_tier',
      pinnedPairs: [['reg-1', 'reg-4']],
      rng: () => 0.1,
    });

    expect(initial.pairs[0].kind).toBe('pinned');
    expect(initial.pairs[0].p1.id).toBe('reg-1');
    expect(initial.pairs[0].p2.id).toBe('reg-4');

    const swapped = swapDraftPlayers(
      initial,
      { kind: 'pair', pairIndex: 0, side: 2 },
      { kind: 'pair', pairIndex: 1, side: 2 },
      '4_tier'
    );
    expect(swapped.pairs[0].p2.id).toBe('reg-3');
    expect(swapped.pairs[1].p2.id).toBe('reg-4');
    expect(swapped.pairs[0].edited).toBe(true);
    expect(swapped.pairs[0].kind).toBe('strict');
  });

  it('restricts xd events to gender-aware presets and normalizes legacy genderless presets', () => {
    const xdPresets = getPresetsForEventType('xd');
    expect(xdPresets.map((p) => p.id)).toEqual([
      'xd_4_tier',
      'xd_3_tier',
      'xd_2_tier',
      'xd_gender',
    ]);
    expect(xdPresets.every((p) => p.isMixed)).toBe(true);

    expect(normalizePresetForEventType('xd', '4_tier')).toBe('xd_4_tier');
    expect(normalizePresetForEventType('xd', '2_tier')).toBe('xd_2_tier');
    expect(normalizePresetForEventType('xd', '1_pool')).toBe('xd_gender');
    expect(normalizePresetForEventType('md', 'xd_4_tier')).toBe('4_tier');

    const normalizedConfig = getEventPairingConfig({
      event_type: 'xd',
      stage_configs: { pairing_mode: 'draw_tiered', pairing_preset: '4_tier' },
    });
    expect(normalizedConfig.mode).toBe('draw_tiered');
    expect(normalizedConfig.preset).toBe('xd_4_tier');
  });
});
