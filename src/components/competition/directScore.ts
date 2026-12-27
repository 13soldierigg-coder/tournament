import { validateGameScore, type GameScore, type StageConfig } from '@/engine';
import type { Match } from './engine';

export interface DraftGameInput {
  a: string;
  b: string;
}

export function buildInitialDraftGames(
  match: Pick<Match, 'games' | 'pa' | 'pb' | 'status'>,
  gamesPerMatch: number
): DraftGameInput[] {
  const slots = Math.max(1, gamesPerMatch || 1);
  const rows: DraftGameInput[] = Array.from({ length: slots }, () => ({ a: '', b: '' }));

  for (let i = 0; i < Math.min(match.games.length, slots); i += 1) {
    rows[i] = {
      a: String(match.games[i].scoreA),
      b: String(match.games[i].scoreB),
    };
  }

  if (
    match.status === 'in_progress' &&
    (match.pa > 0 || match.pb > 0) &&
    match.games.length < slots
  ) {
    rows[match.games.length] = {
      a: String(match.pa),
      b: String(match.pb),
    };
  }

  return rows;
}

export function formatRuleHint(config: StageConfig, en: boolean): string {
  const games = Math.max(1, config.gamesPerMatch || 3);
  const pts = Math.max(1, config.pointsPerGame || 21);
  const cap = config.maxCapPoints ?? (pts === 21 ? 30 : pts === 15 ? 21 : pts + 9);

  if (config.isSuddenDeath || cap <= pts) {
    return en ? `Best of ${games} · first to ${pts} pts` : `${games} ván · chạm ${pts} điểm`;
  }
  return en
    ? `Best of ${games} · to ${pts} pts (2-pt lead, cap ${cap})`
    : `${games} ván · ${pts} điểm (cách 2, trần ${cap})`;
}

export function parseAndValidateDirectScore(
  drafts: DraftGameInput[],
  config: StageConfig,
  en: boolean
): { ok: true; games: GameScore[] } | { ok: false; error: string } {
  const maxGames = Math.max(1, config.gamesPerMatch || 3);
  const setsNeeded = Math.floor(maxGames / 2) + 1;
  const pts = Math.max(1, config.pointsPerGame || 21);
  const cap = config.maxCapPoints ?? (pts === 21 ? 30 : pts === 15 ? 21 : pts + 9);

  const games: GameScore[] = [];
  let seenEmpty = false;
  let setsA = 0;
  let setsB = 0;

  for (let i = 0; i < Math.min(drafts.length, maxGames); i += 1) {
    const rawA = drafts[i].a.trim();
    const rawB = drafts[i].b.trim();

    if (!rawA && !rawB) {
      seenEmpty = true;
      continue;
    }

    if (seenEmpty) {
      return {
        ok: false,
        error: en
          ? `Fill in Game ${i} before entering Game ${i + 1}.`
          : `Vui lòng nhập Ván ${i} trước khi nhập Ván ${i + 1}.`,
      };
    }

    if (!rawA || !rawB) {
      return {
        ok: false,
        error: en
          ? `Enter both scores for Game ${i + 1}.`
          : `Vui lòng nhập đủ điểm cả 2 đội ở Ván ${i + 1}.`,
      };
    }

    if (!/^\d{1,3}$/.test(rawA) || !/^\d{1,3}$/.test(rawB)) {
      return {
        ok: false,
        error: en
          ? `Scores in Game ${i + 1} must be whole numbers.`
          : `Điểm Ván ${i + 1} phải là số nguyên không âm.`,
      };
    }

    if (setsA >= setsNeeded || setsB >= setsNeeded) {
      return {
        ok: false,
        error: en
          ? `Match already decided; leave Game ${i + 1} blank.`
          : `Trận đã phân thắng bại; hãy để trống Ván ${i + 1}.`,
      };
    }

    const scoreA = Number(rawA);
    const scoreB = Number(rawB);
    const check = validateGameScore(scoreA, scoreB, config);

    if (!check.valid || !check.winner) {
      const ruleNote =
        config.isSuddenDeath || cap <= pts
          ? en
            ? `winner needs exactly ${pts} points`
            : `đội thắng cần đạt đúng ${pts} điểm`
          : en
            ? `winner needs ${pts} pts (or 2-pt lead up to ${cap})`
            : `đội thắng cần ${pts} điểm (hoặc hơn 2 điểm, tối đa ${cap})`;
      return {
        ok: false,
        error: en
          ? `Game ${i + 1} (${scoreA}–${scoreB}) is incomplete or invalid: ${ruleNote}.`
          : `Tỷ số Ván ${i + 1} (${scoreA}–${scoreB}) chưa hợp lệ: ${ruleNote}.`,
      };
    }

    if (check.winner === 'A') setsA += 1;
    else setsB += 1;

    games.push({ scoreA, scoreB });
  }

  if (games.length === 0) {
    return {
      ok: false,
      error: en
        ? 'Enter at least one finished game score.'
        : 'Vui lòng nhập tỷ số ít nhất 1 ván đấu.',
    };
  }

  if (setsA < setsNeeded && setsB < setsNeeded) {
    if (games.length === 2 && setsA === 1 && setsB === 1 && maxGames >= 3) {
      return {
        ok: false,
        error: en
          ? 'Tied 1–1: please enter Game 3 score.'
          : 'Đang hòa 1–1, vui lòng nhập thêm điểm Ván 3.',
      };
    }
    return {
      ok: false,
      error: en
        ? `Enter enough games so one side wins ${setsNeeded} game(s).`
        : `Cần nhập đủ số ván để một bên thắng ${setsNeeded} ván.`,
    };
  }

  return { ok: true, games };
}
