import { StageConfig, ScoringPreset } from './types';

export const SCORING_PRESETS: Record<Exclude<ScoringPreset, 'custom'>, StageConfig> = {
  bwf_standard_21_30: {
    gamesPerMatch: 3,
    pointsPerGame: 21,
    maxCapPoints: 30,
    isSuddenDeath: false,
  },
  short_15_21: {
    gamesPerMatch: 3,
    pointsPerGame: 15,
    maxCapPoints: 21,
    isSuddenDeath: false,
  },
  sudden_death_31: {
    gamesPerMatch: 1,
    pointsPerGame: 31,
    maxCapPoints: 31,
    isSuddenDeath: true,
  },
  sudden_death_21: {
    gamesPerMatch: 1,
    pointsPerGame: 21,
    maxCapPoints: 21,
    isSuddenDeath: true,
  },
};

export function normalizeStageConfig(
  config?: Partial<StageConfig> | null,
  fallback: StageConfig = SCORING_PRESETS.bwf_standard_21_30
): StageConfig {
  const gamesPerMatch: 1 | 3 | 5 =
    config?.gamesPerMatch === 1 || config?.gamesPerMatch === 3 || config?.gamesPerMatch === 5
      ? config.gamesPerMatch
      : fallback.gamesPerMatch;

  const rawPoints =
    typeof config?.pointsPerGame === 'number' && Number.isFinite(config.pointsPerGame)
      ? Math.round(config.pointsPerGame)
      : fallback.pointsPerGame;
  const pointsPerGame = Math.min(99, Math.max(1, rawPoints));

  const isSuddenDeath = Boolean(config?.isSuddenDeath ?? fallback.isSuddenDeath);

  if (isSuddenDeath) {
    return {
      gamesPerMatch,
      pointsPerGame,
      maxCapPoints: pointsPerGame,
      isSuddenDeath: true,
    };
  }

  const defaultCap = pointsPerGame === 15 ? 21 : Math.min(99, pointsPerGame + 9);
  const rawCap =
    typeof config?.maxCapPoints === 'number' && Number.isFinite(config.maxCapPoints)
      ? Math.round(config.maxCapPoints)
      : defaultCap;
  const maxCapPoints =
    rawCap > pointsPerGame
      ? Math.min(99, rawCap)
      : Math.max(Math.min(99, pointsPerGame + 1), defaultCap);

  return {
    gamesPerMatch,
    pointsPerGame,
    maxCapPoints,
    isSuddenDeath: false,
  };
}

export function inferScoringPreset(
  config?: Partial<StageConfig> | null,
  fallback: Exclude<ScoringPreset, 'custom'> = 'bwf_standard_21_30'
): ScoringPreset {
  if (
    !config ||
    typeof config.pointsPerGame !== 'number' ||
    typeof config.gamesPerMatch !== 'number'
  ) {
    return fallback;
  }

  const sudden = Boolean(config.isSuddenDeath);
  for (const [key, preset] of Object.entries(SCORING_PRESETS) as [
    Exclude<ScoringPreset, 'custom'>,
    StageConfig,
  ][]) {
    if (
      preset.gamesPerMatch === config.gamesPerMatch &&
      preset.pointsPerGame === config.pointsPerGame &&
      preset.isSuddenDeath === sudden &&
      (preset.isSuddenDeath || (config.maxCapPoints ?? preset.maxCapPoints) === preset.maxCapPoints)
    ) {
      return key;
    }
  }

  return 'custom';
}

export function getStageConfigFromPreset(
  preset: ScoringPreset,
  customConfig?: Partial<StageConfig>
): StageConfig {
  if (preset === 'custom') {
    return normalizeStageConfig(customConfig, SCORING_PRESETS.bwf_standard_21_30);
  }
  return { ...SCORING_PRESETS[preset] };
}
