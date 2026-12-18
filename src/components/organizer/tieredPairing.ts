import { createClient } from '@/lib/supabase/client';
import type { EventType } from '@/types/database';

export type PairingMode = 'fixed_pair' | 'draw_tiered';

export type PairingPreset =
  '2_tier' | '3_tier' | '4_tier' | '1_pool' | 'xd_2_tier' | 'xd_3_tier' | 'xd_4_tier' | 'xd_gender';

export type TierCode =
  'A' | 'B' | 'C' | 'D' | 'MA' | 'MB' | 'MC' | 'MD' | 'FA' | 'FB' | 'FC' | 'FD' | 'M' | 'F';

export type PairingPresetConfig = {
  id: PairingPreset;
  nameVi: string;
  nameEn: string;
  shortDescVi: string;
  shortDescEn: string;
  isMixed: boolean;
  tiers: TierCode[];
  labelsVi: Partial<Record<TierCode, string>>;
  labelsEn: Partial<Record<TierCode, string>>;
  shortLabels: Partial<Record<TierCode, string>>;
  weights: Partial<Record<TierCode, number>>;
  targetSum: number;
  rules: [TierCode, TierCode][];
};

export const VALID_TIER_CODES: ReadonlySet<string> = new Set<TierCode>([
  'A',
  'B',
  'C',
  'D',
  'MA',
  'MB',
  'MC',
  'MD',
  'FA',
  'FB',
  'FC',
  'FD',
  'M',
  'F',
]);

export const PAIRING_PRESETS: Record<PairingPreset, PairingPresetConfig> = {
  '4_tier': {
    id: '4_tier',
    nameVi: '4 bậc đối xứng (A ↔ D, B ↔ C)',
    nameEn: '4 symmetric tiers (A ↔ D, B ↔ C)',
    shortDescVi: 'Ghép trình A với D, trình B với C (cân tổng trình = 5)',
    shortDescEn: 'Pairs Tier A with D, Tier B with C (balanced sum = 5)',
    isMixed: false,
    tiers: ['A', 'B', 'C', 'D'],
    labelsVi: {
      A: 'Giỏ A · Mạnh',
      B: 'Giỏ B · Khá',
      C: 'Giỏ C · Trung bình',
      D: 'Giỏ D · Cơ bản',
    },
    labelsEn: {
      A: 'Tier A · Top',
      B: 'Tier B · Upper',
      C: 'Tier C · Lower',
      D: 'Tier D · Base',
    },
    shortLabels: { A: 'A', B: 'B', C: 'C', D: 'D' },
    weights: { A: 4, B: 3, C: 2, D: 1 },
    targetSum: 5,
    rules: [
      ['A', 'D'],
      ['B', 'C'],
    ],
  },
  '3_tier': {
    id: '3_tier',
    nameVi: '3 bậc đối xứng (A ↔ C, B ↔ B)',
    nameEn: '3 symmetric tiers (A ↔ C, B ↔ B)',
    shortDescVi: 'Trình A ghép trình C; trình B tự bốc ngẫu nhiên với nhau',
    shortDescEn: 'Tier A pairs with C; Tier B pairs randomly within B',
    isMixed: false,
    tiers: ['A', 'B', 'C'],
    labelsVi: {
      A: 'Giỏ A · Mạnh',
      B: 'Giỏ B · Trung bình',
      C: 'Giỏ C · Cơ bản',
    },
    labelsEn: {
      A: 'Tier A · Top',
      B: 'Tier B · Mid',
      C: 'Tier C · Base',
    },
    shortLabels: { A: 'A', B: 'B', C: 'C' },
    weights: { A: 3, B: 2, C: 1 },
    targetSum: 4,
    rules: [
      ['A', 'C'],
      ['B', 'B'],
    ],
  },
  '2_tier': {
    id: '2_tier',
    nameVi: '2 bậc (A ↔ B)',
    nameEn: '2 tiers (A ↔ B)',
    shortDescVi: 'Chia 2 nhóm cứng/mềm rồi bốc ngẫu nhiên 1 A + 1 B',
    shortDescEn: 'Split into strong/support pots and pair 1 A + 1 B',
    isMixed: false,
    tiers: ['A', 'B'],
    labelsVi: {
      A: 'Giỏ A · Trình trên',
      B: 'Giỏ B · Trình dưới',
    },
    labelsEn: {
      A: 'Tier A · Seed',
      B: 'Tier B · Partner',
    },
    shortLabels: { A: 'A', B: 'B' },
    weights: { A: 2, B: 1 },
    targetSum: 3,
    rules: [['A', 'B']],
  },
  '1_pool': {
    id: '1_pool',
    nameVi: '1 giỏ ngẫu nhiên (A ↔ A)',
    nameEn: 'Single pool random (A ↔ A)',
    shortDescVi: 'Bốc thăm ghép cặp ngẫu nhiên toàn bộ VĐV cùng trình',
    shortDescEn: 'Randomly pairs all approved players in a single pool',
    isMixed: false,
    tiers: ['A'],
    labelsVi: {
      A: 'Chung giỏ A',
    },
    labelsEn: {
      A: 'Open Pool A',
    },
    shortLabels: { A: 'A' },
    weights: { A: 1 },
    targetSum: 2,
    rules: [['A', 'A']],
  },
  xd_4_tier: {
    id: 'xd_4_tier',
    nameVi: 'Nam Nữ 4 bậc (Nam A ↔ Nữ D, Nam B ↔ Nữ C…)',
    nameEn: 'Mixed 4 tiers (MA↔FD, MB↔FC, MC↔FB, MD↔FA)',
    shortDescVi: 'Ghép chéo Nam – Nữ đối xứng theo 4 bậc A, B, C, D',
    shortDescEn: 'Cross-gender pairing across 4 skill tiers',
    isMixed: true,
    tiers: ['MA', 'MB', 'MC', 'MD', 'FA', 'FB', 'FC', 'FD'],
    labelsVi: {
      MA: 'Nam A',
      MB: 'Nam B',
      MC: 'Nam C',
      MD: 'Nam D',
      FA: 'Nữ A',
      FB: 'Nữ B',
      FC: 'Nữ C',
      FD: 'Nữ D',
    },
    labelsEn: {
      MA: 'Men A',
      MB: 'Men B',
      MC: 'Men C',
      MD: 'Men D',
      FA: 'Women A',
      FB: 'Women B',
      FC: 'Women C',
      FD: 'Women D',
    },
    shortLabels: {
      MA: 'Nam A',
      MB: 'Nam B',
      MC: 'Nam C',
      MD: 'Nam D',
      FA: 'Nữ A',
      FB: 'Nữ B',
      FC: 'Nữ C',
      FD: 'Nữ D',
    },
    weights: { MA: 4, FA: 4, MB: 3, FB: 3, MC: 2, FC: 2, MD: 1, FD: 1 },
    targetSum: 5,
    rules: [
      ['MA', 'FD'],
      ['MB', 'FC'],
      ['MC', 'FB'],
      ['MD', 'FA'],
    ],
  },
  xd_3_tier: {
    id: 'xd_3_tier',
    nameVi: 'Nam Nữ 3 bậc (Nam A ↔ Nữ C, Nam B ↔ Nữ B, Nam C ↔ Nữ A)',
    nameEn: 'Mixed 3 tiers (MA↔FC, MB↔FB, MC↔FA)',
    shortDescVi: 'Ghép chéo Nam – Nữ đối xứng theo 3 bậc A, B, C',
    shortDescEn: 'Cross-gender pairing across 3 skill tiers',
    isMixed: true,
    tiers: ['MA', 'MB', 'MC', 'FA', 'FB', 'FC'],
    labelsVi: {
      MA: 'Nam A',
      MB: 'Nam B',
      MC: 'Nam C',
      FA: 'Nữ A',
      FB: 'Nữ B',
      FC: 'Nữ C',
    },
    labelsEn: {
      MA: 'Men A',
      MB: 'Men B',
      MC: 'Men C',
      FA: 'Women A',
      FB: 'Women B',
      FC: 'Women C',
    },
    shortLabels: {
      MA: 'Nam A',
      MB: 'Nam B',
      MC: 'Nam C',
      FA: 'Nữ A',
      FB: 'Nữ B',
      FC: 'Nữ C',
    },
    weights: { MA: 3, FA: 3, MB: 2, FB: 2, MC: 1, FC: 1 },
    targetSum: 4,
    rules: [
      ['MA', 'FC'],
      ['MB', 'FB'],
      ['MC', 'FA'],
    ],
  },
  xd_2_tier: {
    id: 'xd_2_tier',
    nameVi: 'Nam Nữ 2 bậc (Nam A ↔ Nữ B, Nam B ↔ Nữ A)',
    nameEn: 'Mixed 2 tiers (MA↔FB, MB↔FA)',
    shortDescVi: 'Ghép chéo cân trình giữa Nam A–B và Nữ A–B',
    shortDescEn: 'Cross-gender balanced pairing (Men A+Women B, Men B+Women A)',
    isMixed: true,
    tiers: ['MA', 'MB', 'FA', 'FB'],
    labelsVi: {
      MA: 'Nam A',
      MB: 'Nam B',
      FA: 'Nữ A',
      FB: 'Nữ B',
    },
    labelsEn: {
      MA: 'Men A',
      MB: 'Men B',
      FA: 'Women A',
      FB: 'Women B',
    },
    shortLabels: {
      MA: 'Nam A',
      MB: 'Nam B',
      FA: 'Nữ A',
      FB: 'Nữ B',
    },
    weights: { MA: 2, FA: 2, MB: 1, FB: 1 },
    targetSum: 3,
    rules: [
      ['MA', 'FB'],
      ['MB', 'FA'],
    ],
  },
  xd_gender: {
    id: 'xd_gender',
    nameVi: 'Nam Nữ theo giới tính (Nam ↔ Nữ ngẫu nhiên)',
    nameEn: 'Mixed by gender (Male ↔ Female)',
    shortDescVi: 'Phân giỏ Nam và giỏ Nữ rồi bốc thăm ghép ngẫu nhiên',
    shortDescEn: 'Randomly pairs Men pool with Women pool',
    isMixed: true,
    tiers: ['M', 'F'],
    labelsVi: {
      M: 'Giỏ Nam',
      F: 'Giỏ Nữ',
    },
    labelsEn: {
      M: 'Men',
      F: 'Women',
    },
    shortLabels: {
      M: 'Nam',
      F: 'Nữ',
    },
    weights: { M: 1, F: 1 },
    targetSum: 2,
    rules: [['M', 'F']],
  },
};

export type PairingCandidate = {
  id: string;
  athleteId: string;
  name: string;
  club: string | null;
  pairingTier: TierCode | null;
  pairedEntryId?: string | null;
};

export type DraftPairKind = 'pinned' | 'strict' | 'overflow';

export type DraftPair = {
  id: string;
  p1: PairingCandidate;
  p2: PairingCandidate;
  kind: DraftPairKind;
  edited?: boolean;
  ruleLabel: string;
  tierSum: number | null;
  deltaFromTarget: number | null;
  sameClub: boolean;
};

export type TierBalanceRuleStatus = {
  leftTier: TierCode;
  rightTier: TierCode;
  selfPair: boolean;
  leftCount: number;
  rightCount: number;
  possibleStrictPairs: number;
  imbalance: number;
  surplusSide: 'balanced' | 'left' | 'right' | 'odd';
};

export type TierBalanceReport = {
  totalPlayers: number;
  pinnedPairsCount: number;
  assignedPlayers: number;
  unassignedPlayers: number;
  countsByTier: Record<TierCode, number>;
  availableByTier: Record<TierCode, number>;
  rules: TierBalanceRuleStatus[];
  strictPairsCount: number;
  overflowPoolCount: number;
  isStrictBalanced: boolean;
  hasOddTotal: boolean;
};

export type CommittedPairItem = {
  id: string;
  name: string;
  club: string | null;
  athleteIds: string[];
};

export type EventPairingConfig = {
  mode: PairingMode;
  preset: PairingPreset;
  avoidSameClub: boolean;
};

const XD_LEGACY_PRESET_MAP: Partial<Record<PairingPreset, PairingPreset>> = {
  '4_tier': 'xd_4_tier',
  '3_tier': 'xd_3_tier',
  '2_tier': 'xd_2_tier',
  '1_pool': 'xd_gender',
};

const SAME_GENDER_LEGACY_PRESET_MAP: Partial<Record<PairingPreset, PairingPreset>> = {
  xd_4_tier: '4_tier',
  xd_3_tier: '3_tier',
  xd_2_tier: '2_tier',
  xd_gender: '1_pool',
};

export function getDefaultPairingPreset(eventType?: EventType | string | null): PairingPreset {
  return eventType === 'xd' ? 'xd_4_tier' : '4_tier';
}

export function getPresetsForEventType(
  eventType?: EventType | string | null
): PairingPresetConfig[] {
  if (eventType === 'xd') {
    return [
      PAIRING_PRESETS.xd_4_tier,
      PAIRING_PRESETS.xd_3_tier,
      PAIRING_PRESETS.xd_2_tier,
      PAIRING_PRESETS.xd_gender,
    ];
  }
  return [
    PAIRING_PRESETS['4_tier'],
    PAIRING_PRESETS['3_tier'],
    PAIRING_PRESETS['2_tier'],
    PAIRING_PRESETS['1_pool'],
  ];
}

export function isValidPreset(value: unknown): value is PairingPreset {
  return typeof value === 'string' && value in PAIRING_PRESETS;
}

export function normalizePresetForEventType(
  eventType?: EventType | string | null,
  rawPreset?: unknown
): PairingPreset {
  if (!isValidPreset(rawPreset)) {
    return getDefaultPairingPreset(eventType);
  }
  if (eventType === 'xd') {
    return XD_LEGACY_PRESET_MAP[rawPreset] ?? rawPreset;
  }
  return SAME_GENDER_LEGACY_PRESET_MAP[rawPreset] ?? rawPreset;
}

export function isValidTierCode(value: unknown): value is TierCode {
  return typeof value === 'string' && VALID_TIER_CODES.has(value);
}

export function isTieredPairingEvent(
  event?: {
    event_type?: EventType | string | null;
    eventType?: EventType | string | null;
    pairingMode?: string | null;
    stage_configs?: Record<string, unknown> | null;
    stageConfigs?: Record<string, unknown> | null;
  } | null
): boolean {
  if (!event) return false;
  const type = event.event_type ?? event.eventType;
  if (type !== 'md' && type !== 'wd' && type !== 'xd') return false;
  const mode =
    event.pairingMode ??
    (event.stage_configs?.pairing_mode as string | undefined) ??
    (event.stageConfigs?.pairing_mode as string | undefined) ??
    'fixed_pair';
  return mode === 'draw_tiered';
}

export function getEventPairingConfig(
  event?: {
    event_type?: EventType | string | null;
    eventType?: EventType | string | null;
    pairingMode?: string | null;
    pairingPreset?: string | null;
    stage_configs?: Record<string, unknown> | null;
    stageConfigs?: Record<string, unknown> | null;
  } | null
): EventPairingConfig {
  const type = event?.event_type ?? event?.eventType;
  const cfg = event?.stage_configs ?? event?.stageConfigs ?? null;
  const rawMode = event?.pairingMode ?? (cfg?.pairing_mode as string | undefined);
  const mode: PairingMode =
    (type === 'md' || type === 'wd' || type === 'xd') && rawMode === 'draw_tiered'
      ? 'draw_tiered'
      : 'fixed_pair';
  const rawPreset = event?.pairingPreset ?? (cfg?.pairing_preset as string | undefined);
  const preset = normalizePresetForEventType(type, rawPreset);
  const avoidSameClub = Boolean(cfg?.avoid_same_club);
  return { mode, preset, avoidSameClub };
}

function emptyTierRecord(): Record<TierCode, number> {
  return {
    A: 0,
    B: 0,
    C: 0,
    D: 0,
    MA: 0,
    MB: 0,
    MC: 0,
    MD: 0,
    FA: 0,
    FB: 0,
    FC: 0,
    FD: 0,
    M: 0,
    F: 0,
  };
}

function normalizeClubName(club?: string | null): string {
  if (!club) return '';
  const cleaned = club.trim().toLowerCase();
  if (!cleaned || cleaned === 'tự do' || cleaned === 'independent' || cleaned === '—') {
    return '';
  }
  return cleaned;
}

export function isSameClubPair(
  p1: Pick<PairingCandidate, 'club'>,
  p2: Pick<PairingCandidate, 'club'>
): boolean {
  const c1 = normalizeClubName(p1.club);
  const c2 = normalizeClubName(p2.club);
  return Boolean(c1 && c2 && c1 === c2);
}

function sanitizePinnedPairs(
  players: PairingCandidate[],
  pinnedPairs: [string, string][]
): [PairingCandidate, PairingCandidate][] {
  const byId = new Map(players.map((p) => [p.id, p]));
  const used = new Set<string>();
  const valid: [PairingCandidate, PairingCandidate][] = [];

  for (const [id1, id2] of pinnedPairs) {
    if (!id1 || !id2 || id1 === id2 || used.has(id1) || used.has(id2)) continue;
    const p1 = byId.get(id1);
    const p2 = byId.get(id2);
    if (!p1 || !p2 || p1.athleteId === p2.athleteId) continue;
    used.add(id1);
    used.add(id2);
    valid.push([p1, p2]);
  }
  return valid;
}

export function analyzeTierBalance(
  players: PairingCandidate[],
  preset: PairingPreset,
  pinnedPairs: [string, string][] = []
): TierBalanceReport {
  const config = PAIRING_PRESETS[preset];
  const validTiers = new Set<TierCode>(config.tiers);
  const countsByTier = emptyTierRecord();
  const availableByTier = emptyTierRecord();

  const validPinned = sanitizePinnedPairs(players, pinnedPairs);
  const pinnedIds = new Set<string>();
  for (const [p1, p2] of validPinned) {
    pinnedIds.add(p1.id);
    pinnedIds.add(p2.id);
  }

  let assignedPlayers = 0;
  let unassignedPlayers = 0;

  for (const player of players) {
    const tier =
      player.pairingTier && validTiers.has(player.pairingTier) ? player.pairingTier : null;
    if (tier) {
      countsByTier[tier] += 1;
      assignedPlayers += 1;
      if (!pinnedIds.has(player.id)) {
        availableByTier[tier] += 1;
      }
    } else {
      unassignedPlayers += 1;
    }
  }

  const rules: TierBalanceRuleStatus[] = config.rules.map(([leftTier, rightTier]) => {
    const selfPair = leftTier === rightTier;
    const leftCount = availableByTier[leftTier];
    const rightCount = selfPair ? leftCount : availableByTier[rightTier];
    const possibleStrictPairs = selfPair
      ? Math.floor(leftCount / 2)
      : Math.min(leftCount, rightCount);
    const imbalance = selfPair ? leftCount % 2 : Math.abs(leftCount - rightCount);
    const surplusSide: TierBalanceRuleStatus['surplusSide'] = selfPair
      ? imbalance === 0
        ? 'balanced'
        : 'odd'
      : leftCount === rightCount
        ? 'balanced'
        : leftCount > rightCount
          ? 'left'
          : 'right';

    return {
      leftTier,
      rightTier,
      selfPair,
      leftCount,
      rightCount,
      possibleStrictPairs,
      imbalance,
      surplusSide,
    };
  });

  const strictFromRules = rules.reduce((sum, rule) => sum + rule.possibleStrictPairs, 0);
  const availableTieredTotal = config.tiers.reduce((sum, t) => sum + availableByTier[t], 0);
  const overflowPoolCount = Math.max(0, availableTieredTotal - strictFromRules * 2);

  return {
    totalPlayers: players.length,
    pinnedPairsCount: validPinned.length,
    assignedPlayers,
    unassignedPlayers,
    countsByTier,
    availableByTier,
    rules,
    strictPairsCount: validPinned.length + strictFromRules,
    overflowPoolCount,
    isStrictBalanced:
      unassignedPlayers === 0 && rules.every((rule) => rule.surplusSide === 'balanced'),
    hasOddTotal: players.length % 2 === 1,
  };
}

function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function minimizeCrossClubCollisions(
  left: PairingCandidate[],
  right: PairingCandidate[],
  excessLeft: PairingCandidate[],
  excessRight: PairingCandidate[]
) {
  const count = left.length;
  for (let i = 0; i < count; i += 1) {
    if (!isSameClubPair(left[i], right[i])) continue;

    let fixed = false;
    for (let j = 0; j < count; j += 1) {
      if (i === j) continue;
      if (!isSameClubPair(left[i], right[j]) && !isSameClubPair(left[j], right[i])) {
        [right[i], right[j]] = [right[j], right[i]];
        fixed = true;
        break;
      }
    }
    if (fixed) continue;

    for (let k = 0; k < excessRight.length; k += 1) {
      if (!isSameClubPair(left[i], excessRight[k])) {
        const prev = right[i];
        right[i] = excessRight[k];
        excessRight[k] = prev;
        fixed = true;
        break;
      }
    }
    if (fixed) continue;

    for (let k = 0; k < excessLeft.length; k += 1) {
      if (!isSameClubPair(excessLeft[k], right[i])) {
        const prev = left[i];
        left[i] = excessLeft[k];
        excessLeft[k] = prev;
        break;
      }
    }
  }
}

function buildSelfPairs(
  pool: PairingCandidate[],
  avoidSameClub: boolean
): { pairs: [PairingCandidate, PairingCandidate][]; leftover: PairingCandidate[] } {
  const remaining = [...pool];
  const pairs: [PairingCandidate, PairingCandidate][] = [];

  while (remaining.length >= 2) {
    const p1 = remaining.shift()!;
    let partnerIdx = 0;
    if (avoidSameClub) {
      const diffIdx = remaining.findIndex((p2) => !isSameClubPair(p1, p2));
      if (diffIdx >= 0) {
        partnerIdx = diffIdx;
      }
    }
    const [p2] = remaining.splice(partnerIdx, 1);
    pairs.push([p1, p2]);
  }

  return { pairs, leftover: remaining };
}

function matchesStrictRule(
  t1: TierCode | null,
  t2: TierCode | null,
  config: PairingPresetConfig
): boolean {
  if (!t1 || !t2) return false;
  return config.rules.some(([a, b]) => (a === t1 && b === t2) || (a === t2 && b === t1));
}

function formatTierShort(tier: TierCode | null, config: PairingPresetConfig): string {
  if (!tier) return '?';
  return config.shortLabels[tier] || tier;
}

export function buildDraftPair(
  id: string,
  p1: PairingCandidate,
  p2: PairingCandidate,
  config: PairingPresetConfig,
  kind: DraftPairKind,
  edited = false
): DraftPair {
  const validTiers = new Set<TierCode>(config.tiers);
  const t1 = p1.pairingTier && validTiers.has(p1.pairingTier) ? p1.pairingTier : null;
  const t2 = p2.pairingTier && validTiers.has(p2.pairingTier) ? p2.pairingTier : null;
  const w1 = t1 ? (config.weights[t1] ?? null) : null;
  const w2 = t2 ? (config.weights[t2] ?? null) : null;
  const tierSum = w1 !== null && w2 !== null ? w1 + w2 : null;
  const deltaFromTarget = tierSum !== null ? tierSum - config.targetSum : null;
  const ruleLabel = `${formatTierShort(t1, config)} + ${formatTierShort(t2, config)}`;

  return {
    id,
    p1,
    p2,
    kind,
    edited,
    ruleLabel,
    tierSum,
    deltaFromTarget,
    sameClub: isSameClubPair(p1, p2),
  };
}

function canOverflowPair(
  a: PairingCandidate,
  b: PairingCandidate,
  config: PairingPresetConfig
): boolean {
  if (a.athleteId === b.athleteId) return false;
  if (!config.isMixed) return true;
  const t1 = a.pairingTier || '';
  const t2 = b.pairingTier || '';
  const isMale1 = t1.startsWith('M');
  const isMale2 = t2.startsWith('M');
  const isFemale1 = t1.startsWith('F');
  const isFemale2 = t2.startsWith('F');
  if ((isMale1 && isFemale2) || (isFemale1 && isMale2)) return true;
  return !isMale1 && !isMale2 && !isFemale1 && !isFemale2;
}

export function generateTieredPairs(options: {
  players: PairingCandidate[];
  preset: PairingPreset;
  pinnedPairs?: [string, string][];
  avoidSameClub?: boolean;
  allowOverflow?: boolean;
  rng?: () => number;
}): { pairs: DraftPair[]; unpaired: PairingCandidate[] } {
  const {
    players,
    preset,
    pinnedPairs = [],
    avoidSameClub = false,
    allowOverflow = false,
    rng = Math.random,
  } = options;
  const config = PAIRING_PRESETS[preset];
  const validTiers = new Set<TierCode>(config.tiers);

  const pairs: DraftPair[] = [];
  const usedIds = new Set<string>();
  let pairSeq = 1;

  for (const [p1, p2] of sanitizePinnedPairs(players, pinnedPairs)) {
    usedIds.add(p1.id);
    usedIds.add(p2.id);
    pairs.push(buildDraftPair(`draft-${pairSeq++}`, p1, p2, config, 'pinned'));
  }

  const buckets: Partial<Record<TierCode, PairingCandidate[]>> = {};
  const unassigned: PairingCandidate[] = [];

  for (const player of players) {
    if (usedIds.has(player.id)) continue;
    const tier =
      player.pairingTier && validTiers.has(player.pairingTier) ? player.pairingTier : null;
    if (!tier) {
      unassigned.push(player);
      continue;
    }
    if (!buckets[tier]) buckets[tier] = [];
    buckets[tier]!.push(player);
  }

  const overflowPool: PairingCandidate[] = [];

  for (const [t1, t2] of config.rules) {
    if (t1 === t2) {
      const pool = shuffleInPlace([...(buckets[t1] ?? [])], rng);
      buckets[t1] = [];
      const built = buildSelfPairs(pool, avoidSameClub);
      for (const [p1, p2] of built.pairs) {
        pairs.push(buildDraftPair(`draft-${pairSeq++}`, p1, p2, config, 'strict'));
      }
      overflowPool.push(...built.leftover);
    } else {
      const leftAll = shuffleInPlace([...(buckets[t1] ?? [])], rng);
      const rightAll = shuffleInPlace([...(buckets[t2] ?? [])], rng);
      buckets[t1] = [];
      buckets[t2] = [];

      const count = Math.min(leftAll.length, rightAll.length);
      const leftMatched = leftAll.slice(0, count);
      const rightMatched = rightAll.slice(0, count);
      const excessLeft = leftAll.slice(count);
      const excessRight = rightAll.slice(count);

      if (avoidSameClub && count > 0) {
        minimizeCrossClubCollisions(leftMatched, rightMatched, excessLeft, excessRight);
      }

      for (let i = 0; i < count; i += 1) {
        pairs.push(
          buildDraftPair(`draft-${pairSeq++}`, leftMatched[i], rightMatched[i], config, 'strict')
        );
      }
      overflowPool.push(...excessLeft, ...excessRight);
    }
  }

  const midpoint = config.targetSum / 2;
  const weightOf = (player: PairingCandidate) =>
    player.pairingTier ? (config.weights[player.pairingTier] ?? 0) : 0;
  const remainingOverflow = shuffleInPlace([...overflowPool], rng);
  if (allowOverflow && remainingOverflow.length >= 2) {
    remainingOverflow.sort(
      (a, b) => Math.abs(weightOf(b) - midpoint) - Math.abs(weightOf(a) - midpoint)
    );
  }
  const leftoverFromOverflow: PairingCandidate[] = [];

  if (allowOverflow && remainingOverflow.length >= 2) {
    const picked = new Set<string>();
    for (let i = 0; i < remainingOverflow.length; i += 1) {
      const p1 = remainingOverflow[i];
      if (picked.has(p1.id)) continue;

      let bestIdx = -1;
      let bestScore = Number.POSITIVE_INFINITY;

      for (let j = i + 1; j < remainingOverflow.length; j += 1) {
        const p2 = remainingOverflow[j];
        if (picked.has(p2.id) || !canOverflowPair(p1, p2, config)) continue;

        const w1 = weightOf(p1);
        const w2 = weightOf(p2);
        const delta = Math.abs(w1 + w2 - config.targetSum);
        const clubPenalty = avoidSameClub && isSameClubPair(p1, p2) ? 0.5 : 0;
        const score = delta * 100 + clubPenalty * 10 - Math.abs(w2 - midpoint);

        if (score < bestScore) {
          bestScore = score;
          bestIdx = j;
        }
      }

      if (bestIdx >= 0) {
        const p2 = remainingOverflow[bestIdx];
        picked.add(p1.id);
        picked.add(p2.id);
        pairs.push(buildDraftPair(`draft-${pairSeq++}`, p1, p2, config, 'overflow'));
      } else {
        leftoverFromOverflow.push(p1);
      }
    }
  } else {
    leftoverFromOverflow.push(...remainingOverflow);
  }

  return {
    pairs,
    unpaired: [...leftoverFromOverflow, ...unassigned],
  };
}

export type SwapSlotRef =
  { kind: 'pair'; pairIndex: number; side: 1 | 2 } | { kind: 'unpaired'; playerId: string };

export function swapDraftPlayers(
  draft: { pairs: DraftPair[]; unpaired: PairingCandidate[] },
  slotA: SwapSlotRef,
  slotB: SwapSlotRef,
  preset: PairingPreset
): { pairs: DraftPair[]; unpaired: PairingCandidate[] } {
  const config = PAIRING_PRESETS[preset];
  const nextPairs = draft.pairs.map((p) => ({ ...p }));
  const nextUnpaired = [...draft.unpaired];

  const getPlayer = (slot: SwapSlotRef): PairingCandidate | null => {
    if (slot.kind === 'pair') {
      const pair = nextPairs[slot.pairIndex];
      if (!pair) return null;
      return slot.side === 1 ? pair.p1 : pair.p2;
    }
    return nextUnpaired.find((p) => p.id === slot.playerId) ?? null;
  };

  const pA = getPlayer(slotA);
  const pB = getPlayer(slotB);
  if (!pA || !pB || pA.id === pB.id) {
    return draft;
  }

  const setPlayer = (slot: SwapSlotRef, replacement: PairingCandidate) => {
    if (slot.kind === 'pair') {
      const pair = nextPairs[slot.pairIndex];
      const nextP1 = slot.side === 1 ? replacement : pair.p1;
      const nextP2 = slot.side === 2 ? replacement : pair.p2;
      const strictOk = matchesStrictRule(
        nextP1.pairingTier && config.tiers.includes(nextP1.pairingTier) ? nextP1.pairingTier : null,
        nextP2.pairingTier && config.tiers.includes(nextP2.pairingTier) ? nextP2.pairingTier : null,
        config
      );
      nextPairs[slot.pairIndex] = buildDraftPair(
        pair.id,
        nextP1,
        nextP2,
        config,
        strictOk ? 'strict' : 'overflow',
        true
      );
    } else {
      const idx = nextUnpaired.findIndex((p) => p.id === slot.playerId);
      if (idx >= 0) {
        nextUnpaired[idx] = replacement;
      }
    }
  };

  setPlayer(slotA, pB);
  setPlayer(slotB, pA);

  return { pairs: nextPairs, unpaired: nextUnpaired };
}

export async function configureEventPairing(params: {
  eventId: string;
  mode: PairingMode;
  preset: PairingPreset;
  avoidSameClub?: boolean;
}): Promise<Record<string, unknown>> {
  const { data, error } = await createClient().rpc('configure_event_pairing', {
    p_event: params.eventId,
    p_pairing_mode: params.mode,
    p_pairing_preset: params.preset,
    p_avoid_same_club: Boolean(params.avoidSameClub),
  });
  if (error) throw error;
  if (!data || data.success !== true) {
    throw new Error('CONFIGURE_PAIRING_FAILED');
  }
  return data.stage_configs ?? {};
}

export async function saveRegistrationTiers(params: {
  eventId: string;
  assignments: { registration_id: string; pairing_tier: TierCode | null }[];
}): Promise<number> {
  const { data, error } = await createClient().rpc('update_registration_tiers', {
    p_event: params.eventId,
    p_assignments: params.assignments,
  });
  if (error) throw error;
  if (!data || data.success !== true) {
    throw new Error('UPDATE_TIERS_FAILED');
  }
  return data.updated_count ?? 0;
}

export async function commitTieredPairs(params: {
  eventId: string;
  pairs: { reg1_id: string; reg2_id: string }[];
}): Promise<number> {
  const { data, error } = await createClient().rpc('commit_tiered_pairs', {
    p_event: params.eventId,
    p_pairs: params.pairs,
  });
  if (error) throw error;
  if (!data || data.success !== true) {
    throw new Error('COMMIT_PAIRS_FAILED');
  }
  return data.pairs_created ?? params.pairs.length;
}

export async function resetTieredPairs(eventId: string): Promise<void> {
  const { data, error } = await createClient().rpc('reset_tiered_pairs', {
    p_event: eventId,
  });
  if (error) throw error;
  if (!data || data.success !== true) {
    throw new Error('RESET_PAIRS_FAILED');
  }
}

export async function loadCommittedEventPairs(eventId: string): Promise<{
  entries: CommittedPairItem[];
  hasDrawMatches: boolean;
}> {
  const db = createClient();
  const [entriesRes, matchesRes] = await Promise.all([
    db
      .from('tournament_entries')
      .select('id, name, club, tournament_entry_members(athlete_id, member_order)')
      .eq('event_id', eventId)
      .eq('status', 'confirmed')
      .order('created_at', { ascending: true })
      .returns<
        {
          id: string;
          name: string;
          club: string | null;
          tournament_entry_members: { athlete_id: string; member_order: number }[];
        }[]
      >(),
    db
      .from('tournament_matches')
      .select('id')
      .eq('event_id', eventId)
      .limit(1)
      .returns<{ id: string }[]>(),
  ]);

  if (entriesRes.error) throw entriesRes.error;
  if (matchesRes.error) throw matchesRes.error;

  return {
    entries: (entriesRes.data ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      club: row.club,
      athleteIds: [...(row.tournament_entry_members ?? [])]
        .sort((a, b) => a.member_order - b.member_order)
        .map((m) => m.athlete_id),
    })),
    hasDrawMatches: (matchesRes.data ?? []).length > 0,
  };
}
