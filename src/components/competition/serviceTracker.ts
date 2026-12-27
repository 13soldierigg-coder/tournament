export type Side = 'a' | 'b';
export type CourtBox = 'right' | 'left';
export type PlayerIdx = 0 | 1;

export interface MatchServiceSnapshot {
  gameIndex: number;
  pa: number;
  pb: number;
  servingSide: Side;
  rightA: PlayerIdx;
  leftA: PlayerIdx;
  rightB: PlayerIdx;
  leftB: PlayerIdx;
  flippedEnds: boolean;
}

export interface MatchServiceState {
  matchId: string;
  isDoubles: boolean;
  configuredGameIndex: number;
  servingSide: Side;
  rightA: PlayerIdx;
  leftA: PlayerIdx;
  rightB: PlayerIdx;
  leftB: PlayerIdx;
  flippedEnds: boolean;
  history: MatchServiceSnapshot[];
}

export interface CourtCellView {
  side: Side;
  box: CourtBox;
  boxLabelVi: string;
  boxLabelEn: string;
  playerName: string;
  playerIdx: PlayerIdx | null;
  role: 'server' | 'receiver' | 'idle';
}

export interface DerivedCourtView {
  activeBox: CourtBox;
  activeBoxLabelVi: string;
  activeBoxLabelEn: string;
  serverSide: Side;
  receiverSide: Side;
  serverName: string;
  receiverName: string;
  topSide: Side;
  bottomSide: Side;
  topLeftCell: CourtCellView;
  topRightCell: CourtCellView;
  bottomLeftCell: CourtCellView;
  bottomRightCell: CourtCellView;
}

const STORAGE_PREFIX = 'vt-court-service:v1:';
const MAX_HISTORY = 120;

export function extractPairNames(teamName: string, memberNames?: string[]): [string, string] {
  const cleanMembers = (memberNames || []).map((name) => name.trim()).filter(Boolean);
  if (cleanMembers.length >= 2) {
    return [cleanMembers[0], cleanMembers[1]];
  }
  const splitParts = teamName
    .split(/\s*[/+&]\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (splitParts.length >= 2) {
    return [splitParts[0], splitParts[1]];
  }
  const baseName = teamName.trim() || 'VĐV 1';
  return [baseName, `${baseName} (2)`];
}

export function createInitialServiceState(matchId: string, isDoubles: boolean): MatchServiceState {
  return {
    matchId,
    isDoubles,
    configuredGameIndex: -1,
    servingSide: 'a',
    rightA: 0,
    leftA: 1,
    rightB: 0,
    leftB: 1,
    flippedEnds: false,
    history: [],
  };
}

export function loadMatchServiceState(matchId: string, isDoubles: boolean): MatchServiceState {
  const fallback = createInitialServiceState(matchId, isDoubles);
  if (typeof window === 'undefined' || !matchId) return fallback;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${matchId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<MatchServiceState>;
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      matchId,
      isDoubles,
      configuredGameIndex:
        typeof parsed.configuredGameIndex === 'number' ? parsed.configuredGameIndex : -1,
      servingSide: parsed.servingSide === 'b' ? 'b' : 'a',
      rightA: parsed.rightA === 1 ? 1 : 0,
      leftA: parsed.leftA === 0 ? 0 : 1,
      rightB: parsed.rightB === 1 ? 1 : 0,
      leftB: parsed.leftB === 0 ? 0 : 1,
      flippedEnds: Boolean(parsed.flippedEnds),
      history: Array.isArray(parsed.history) ? parsed.history.slice(-MAX_HISTORY) : [],
    };
  } catch {
    return fallback;
  }
}

export function saveMatchServiceState(state: MatchServiceState): void {
  if (typeof window === 'undefined' || !state.matchId) return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${state.matchId}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearMatchServiceState(matchId: string): void {
  if (typeof window === 'undefined' || !matchId) return;
  try {
    localStorage.removeItem(`${STORAGE_PREFIX}${matchId}`);
  } catch {
    // Ignore storage errors
  }
}

export function configureGameService(
  state: MatchServiceState,
  opts: {
    gameIndex: number;
    servingSide: Side;
    serverIdx: PlayerIdx;
    receiverIdx: PlayerIdx;
    pa: number;
    pb: number;
  }
): MatchServiceState {
  const servingScore = opts.servingSide === 'a' ? opts.pa : opts.pb;
  const activeBox: CourtBox = servingScore % 2 === 0 ? 'right' : 'left';
  const partnerServer = (1 - opts.serverIdx) as PlayerIdx;
  const partnerReceiver = (1 - opts.receiverIdx) as PlayerIdx;

  let rightA = state.rightA;
  let leftA = state.leftA;
  let rightB = state.rightB;
  let leftB = state.leftB;

  if (opts.servingSide === 'a') {
    rightA = activeBox === 'right' ? opts.serverIdx : partnerServer;
    leftA = activeBox === 'left' ? opts.serverIdx : partnerServer;
    rightB = activeBox === 'right' ? opts.receiverIdx : partnerReceiver;
    leftB = activeBox === 'left' ? opts.receiverIdx : partnerReceiver;
  } else {
    rightB = activeBox === 'right' ? opts.serverIdx : partnerServer;
    leftB = activeBox === 'left' ? opts.serverIdx : partnerServer;
    rightA = activeBox === 'right' ? opts.receiverIdx : partnerReceiver;
    leftA = activeBox === 'left' ? opts.receiverIdx : partnerReceiver;
  }

  return {
    ...state,
    configuredGameIndex: opts.gameIndex,
    servingSide: opts.servingSide,
    rightA,
    leftA,
    rightB,
    leftB,
  };
}

export function advanceServiceOnPoint(
  state: MatchServiceState,
  opts: {
    winnerSide: Side;
    prevPa: number;
    prevPb: number;
    prevGamesCount: number;
    didGameEnd: boolean;
  }
): MatchServiceState {
  const snapshot: MatchServiceSnapshot = {
    gameIndex: opts.prevGamesCount,
    pa: opts.prevPa,
    pb: opts.prevPb,
    servingSide: state.servingSide,
    rightA: state.rightA,
    leftA: state.leftA,
    rightB: state.rightB,
    leftB: state.leftB,
    flippedEnds: state.flippedEnds,
  };
  const nextHistory = [...state.history.slice(-(MAX_HISTORY - 1)), snapshot];

  if (opts.didGameEnd) {
    return {
      ...state,
      history: nextHistory,
      servingSide: opts.winnerSide,
      flippedEnds: !state.flippedEnds,
      configuredGameIndex: -1,
    };
  }

  const sameServer = opts.winnerSide === state.servingSide;
  let rightA = state.rightA;
  let leftA = state.leftA;
  let rightB = state.rightB;
  let leftB = state.leftB;

  if (sameServer && state.isDoubles) {
    if (opts.winnerSide === 'a') {
      rightA = state.leftA;
      leftA = state.rightA;
    } else {
      rightB = state.leftB;
      leftB = state.rightB;
    }
  }

  return {
    ...state,
    configuredGameIndex: opts.prevGamesCount,
    servingSide: sameServer ? state.servingSide : opts.winnerSide,
    rightA,
    leftA,
    rightB,
    leftB,
    history: nextHistory,
  };
}

export function revertServiceOnUndo(state: MatchServiceState): MatchServiceState {
  if (state.history.length === 0) return state;
  const snap = state.history[state.history.length - 1];
  return {
    ...state,
    configuredGameIndex: snap.gameIndex,
    servingSide: snap.servingSide,
    rightA: snap.rightA,
    leftA: snap.leftA,
    rightB: snap.rightB,
    leftB: snap.leftB,
    flippedEnds: snap.flippedEnds,
    history: state.history.slice(0, -1),
  };
}

export function swapTeamBoxes(state: MatchServiceState, side: Side): MatchServiceState {
  if (!state.isDoubles) return state;
  if (side === 'a') {
    return { ...state, rightA: state.leftA, leftA: state.rightA };
  }
  return { ...state, rightB: state.leftB, leftB: state.rightB };
}

export function switchServingSide(state: MatchServiceState): MatchServiceState {
  return {
    ...state,
    servingSide: state.servingSide === 'a' ? 'b' : 'a',
  };
}

export function toggleFlippedEnds(state: MatchServiceState): MatchServiceState {
  return {
    ...state,
    flippedEnds: !state.flippedEnds,
  };
}

export function deriveCourtView(
  state: MatchServiceState,
  pa: number,
  pb: number,
  namesA: [string, string],
  namesB: [string, string]
): DerivedCourtView {
  const servingScore = state.servingSide === 'a' ? pa : pb;
  const activeBox: CourtBox = servingScore % 2 === 0 ? 'right' : 'left';
  const serverSide = state.servingSide;
  const receiverSide: Side = serverSide === 'a' ? 'b' : 'a';

  const makeCell = (side: Side, box: CourtBox): CourtCellView => {
    const names = side === 'a' ? namesA : namesB;
    let playerIdx: PlayerIdx | null = null;
    let playerName = '';

    if (state.isDoubles) {
      if (side === 'a') {
        playerIdx = box === 'right' ? state.rightA : state.leftA;
      } else {
        playerIdx = box === 'right' ? state.rightB : state.leftB;
      }
      playerName = names[playerIdx];
    } else if (box === activeBox) {
      playerIdx = 0;
      playerName = names[0];
    }

    const role: CourtCellView['role'] =
      box !== activeBox ? 'idle' : side === serverSide ? 'server' : 'receiver';

    return {
      side,
      box,
      boxLabelVi: box === 'right' ? 'Ô Phải' : 'Ô Trái',
      boxLabelEn: box === 'right' ? 'Right' : 'Left',
      playerName,
      playerIdx,
      role,
    };
  };

  const topSide: Side = state.flippedEnds ? 'b' : 'a';
  const bottomSide: Side = state.flippedEnds ? 'a' : 'b';

  const topLeftCell = makeCell(topSide, 'right');
  const topRightCell = makeCell(topSide, 'left');
  const bottomLeftCell = makeCell(bottomSide, 'left');
  const bottomRightCell = makeCell(bottomSide, 'right');

  const allCells = [topLeftCell, topRightCell, bottomLeftCell, bottomRightCell];
  const serverCell = allCells.find((cell) => cell.role === 'server')!;
  const receiverCell = allCells.find((cell) => cell.role === 'receiver')!;

  return {
    activeBox,
    activeBoxLabelVi: activeBox === 'right' ? 'Ô Phải' : 'Ô Trái',
    activeBoxLabelEn: activeBox === 'right' ? 'Right court' : 'Left court',
    serverSide,
    receiverSide,
    serverName: serverCell.playerName,
    receiverName: receiverCell.playerName,
    topSide,
    bottomSide,
    topLeftCell,
    topRightCell,
    bottomLeftCell,
    bottomRightCell,
  };
}
