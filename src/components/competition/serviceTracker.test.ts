import { describe, expect, it } from 'vitest';
import {
  advanceServiceOnPoint,
  configureGameService,
  createInitialServiceState,
  deriveCourtView,
  extractPairNames,
  revertServiceOnUndo,
  swapTeamBoxes,
  switchServingSide,
  toggleFlippedEnds,
} from './serviceTracker';

describe('serviceTracker BWF doubles & singles rules', () => {
  it('extracts pair names cleanly from memberNames or team display string', () => {
    expect(extractPairNames('Bảo / Hiền', ['Nguyễn Quốc Bảo', 'Thu Hiền'])).toEqual([
      'Nguyễn Quốc Bảo',
      'Thu Hiền',
    ]);
    expect(extractPairNames('A Hiên / Phúc')).toEqual(['A Hiên', 'Phúc']);
    expect(extractPairNames('Minh-Tâm + Bảo')).toEqual(['Minh-Tâm', 'Bảo']);
    expect(extractPairNames('Linh Chi')).toEqual(['Linh Chi', 'Linh Chi (2)']);
  });

  it('tracks doubles server, receiver, court swaps on serve point, auto-server on service over, and -1 undo', () => {
    const namesA: [string, string] = ['Bảo', 'Hiền'];
    const namesB: [string, string] = ['A Hiên', 'Phúc'];

    // 0-0: Bảo (Team A, idx 0) serves from Right (even) to A Hiên (Team B, idx 0)
    let state = configureGameService(createInitialServiceState('m-1', true), {
      gameIndex: 0,
      servingSide: 'a',
      serverIdx: 0,
      receiverIdx: 0,
      pa: 0,
      pb: 0,
    });

    let view = deriveCourtView(state, 0, 0, namesA, namesB);
    expect(view.activeBox).toBe('right');
    expect(view.serverName).toBe('Bảo');
    expect(view.receiverName).toBe('A Hiên');
    expect(view.topLeftCell.playerName).toBe('Bảo'); // Team A Right = Top-Left
    expect(view.bottomRightCell.playerName).toBe('A Hiên'); // Team B Right = Bottom-Right (diagonal)

    // Rally 1 -> Team A (serving side) scores: 1-0
    // Bảo swaps to Left (odd), Team B does NOT swap, so Phúc (in Team B Left) becomes receiver
    state = advanceServiceOnPoint(state, {
      winnerSide: 'a',
      prevPa: 0,
      prevPb: 0,
      prevGamesCount: 0,
      didGameEnd: false,
    });
    view = deriveCourtView(state, 1, 0, namesA, namesB);
    expect(view.activeBox).toBe('left');
    expect(view.serverSide).toBe('a');
    expect(view.serverName).toBe('Bảo');
    expect(view.receiverName).toBe('Phúc');

    // Rally 2 -> Team B (receiving side) scores (service over!): 1-1
    // Neither pair swaps courts; Team B's odd score (1) -> player already in Team B Left (Phúc) serves automatically!
    state = advanceServiceOnPoint(state, {
      winnerSide: 'b',
      prevPa: 1,
      prevPb: 0,
      prevGamesCount: 0,
      didGameEnd: false,
    });
    view = deriveCourtView(state, 1, 1, namesA, namesB);
    expect(view.activeBox).toBe('left');
    expect(view.serverSide).toBe('b');
    expect(view.serverName).toBe('Phúc');
    expect(view.receiverName).toBe('Bảo');

    // Rally 3 -> Team B (serving side) scores: 1-2
    // Phúc swaps to Right (even), receives diagonally from Hiền (Team A Right)
    state = advanceServiceOnPoint(state, {
      winnerSide: 'b',
      prevPa: 1,
      prevPb: 1,
      prevGamesCount: 0,
      didGameEnd: false,
    });
    view = deriveCourtView(state, 1, 2, namesA, namesB);
    expect(view.activeBox).toBe('right');
    expect(view.serverSide).toBe('b');
    expect(view.serverName).toBe('Phúc');
    expect(view.receiverName).toBe('Hiền');

    // Rally 4 -> Team A (receiving side) scores: 2-2
    // Neither side swaps; Team A score is even (2) -> Hiền (standing in Team A Right) serves automatically!
    state = advanceServiceOnPoint(state, {
      winnerSide: 'a',
      prevPa: 1,
      prevPb: 2,
      prevGamesCount: 0,
      didGameEnd: false,
    });
    view = deriveCourtView(state, 2, 2, namesA, namesB);
    expect(view.activeBox).toBe('right');
    expect(view.serverSide).toBe('a');
    expect(view.serverName).toBe('Hiền');
    expect(view.receiverName).toBe('Phúc');

    // Undo point (-1) restores 1-2 with Phúc serving again
    state = revertServiceOnUndo(state);
    view = deriveCourtView(state, 1, 2, namesA, namesB);
    expect(view.serverSide).toBe('b');
    expect(view.serverName).toBe('Phúc');
    expect(view.receiverName).toBe('Hiền');
  });

  it('tracks singles court sides cleanly and handles manual box/end/side adjustments and game-end undo', () => {
    const namesA: [string, string] = ['Minh', 'Minh (2)'];
    const namesB: [string, string] = ['Toàn', 'Toàn (2)'];

    let state = configureGameService(createInitialServiceState('m-s', false), {
      gameIndex: 0,
      servingSide: 'b',
      serverIdx: 0,
      receiverIdx: 0,
      pa: 0,
      pb: 0,
    });

    // 0-0 Team B serves from Right
    let view = deriveCourtView(state, 0, 0, namesA, namesB);
    expect(view.activeBox).toBe('right');
    expect(view.bottomRightCell.playerName).toBe('Toàn');
    expect(view.bottomLeftCell.playerName).toBe('');

    // End game -> winner serves next game, ends flipped, prompt reopens
    state = advanceServiceOnPoint(state, {
      winnerSide: 'b',
      prevPa: 18,
      prevPb: 20,
      prevGamesCount: 0,
      didGameEnd: true,
    });
    expect(state.flippedEnds).toBe(true);
    expect(state.configuredGameIndex).toBe(-1);

    // Undo game-deciding point restores previous flippedEnds = false
    state = revertServiceOnUndo(state);
    expect(state.flippedEnds).toBe(false);
    expect(state.configuredGameIndex).toBe(0);

    // Manual helpers
    const doubles = createInitialServiceState('m-d', true);
    expect(swapTeamBoxes(doubles, 'a').rightA).toBe(1);
    expect(switchServingSide(doubles).servingSide).toBe('b');
    expect(toggleFlippedEnds(doubles).flippedEnds).toBe(true);
  });
});
