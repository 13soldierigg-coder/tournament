import { describe, expect, it } from 'vitest';
import { buildInitialDraftGames, formatRuleHint, parseAndValidateDirectScore } from './directScore';
import type { StageConfig } from '@/engine';

const bo1Sd21: StageConfig = {
  gamesPerMatch: 1,
  pointsPerGame: 21,
  maxCapPoints: 31,
  isSuddenDeath: true,
};

const bo3Std: StageConfig = {
  gamesPerMatch: 3,
  pointsPerGame: 21,
  maxCapPoints: 30,
  isSuddenDeath: false,
};

describe('directScore helper', () => {
  it('validates 1-game sudden-death scores and surfaces readable errors', () => {
    expect(formatRuleHint(bo1Sd21, false)).toBe('1 ván · chạm 21 điểm');
    expect(parseAndValidateDirectScore([{ a: '21', b: '15' }], bo1Sd21, false)).toEqual({
      ok: true,
      games: [{ scoreA: 21, scoreB: 15 }],
    });
    const invalid = parseAndValidateDirectScore([{ a: '20', b: '18' }], bo1Sd21, false);
    expect(invalid.ok).toBe(false);
  });

  it('validates Bo3 matches, requires Game 3 at 1-1, and rejects blank gaps', () => {
    const tied = parseAndValidateDirectScore(
      [
        { a: '21', b: '18' },
        { a: '17', b: '21' },
        { a: '', b: '' },
      ],
      bo3Std,
      false
    );
    expect(tied.ok).toBe(false);
    if (!tied.ok) expect(tied.error).toContain('Ván 3');

    const threeSets = parseAndValidateDirectScore(
      [
        { a: '21', b: '18' },
        { a: '17', b: '21' },
        { a: '22', b: '20' },
      ],
      bo3Std,
      false
    );
    expect(threeSets).toEqual({
      ok: true,
      games: [
        { scoreA: 21, scoreB: 18 },
        { scoreA: 17, scoreB: 21 },
        { scoreA: 22, scoreB: 20 },
      ],
    });

    const gap = parseAndValidateDirectScore(
      [
        { a: '', b: '' },
        { a: '21', b: '15' },
        { a: '', b: '' },
      ],
      bo3Std,
      false
    );
    expect(gap.ok).toBe(false);

    const extraAfterDecided = parseAndValidateDirectScore(
      [
        { a: '21', b: '10' },
        { a: '21', b: '12' },
        { a: '21', b: '15' },
      ],
      bo3Std,
      false
    );
    expect(extraAfterDecided.ok).toBe(false);
  });

  it('builds initial draft slots including live current game points', () => {
    expect(
      buildInitialDraftGames(
        {
          games: [{ scoreA: 21, scoreB: 16 }],
          pa: 11,
          pb: 9,
          status: 'in_progress',
        },
        3
      )
    ).toEqual([
      { a: '21', b: '16' },
      { a: '11', b: '9' },
      { a: '', b: '' },
    ]);
  });
});
