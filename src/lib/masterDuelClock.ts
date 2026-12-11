export type Player = 0 | 1;

export interface ClockSettings {
  initialSeconds: number;
  incrementSeconds: number;
}

export const DEFAULT_CLOCK_SETTINGS: ClockSettings = { initialSeconds: 300, incrementSeconds: 30 };

type ClockPhase =
  | { status: 'ready'; turnOwner: null; activePlayer: null; updatedAt: null }
  | { status: 'running'; turnOwner: Player; activePlayer: Player; updatedAt: number }
  | { status: 'paused' | 'finished'; turnOwner: Player; activePlayer: Player; updatedAt: null };

export type ClockState = ClockPhase & {
  settings: ClockSettings;
  remainingMs: [number, number];
};

export type ClockAction =
  | { type: 'tap'; player: Player; now: number }
  | { type: 'endTurn' | 'pause' | 'resume' | 'tick'; now: number }
  | { type: 'configure'; settings: ClockSettings }
  | { type: 'reset' };

export function createClock(settings: ClockSettings = DEFAULT_CLOCK_SETTINGS): ClockState {
  const initialMs = settings.initialSeconds * 1000;
  return {
    status: 'ready',
    turnOwner: null,
    activePlayer: null,
    updatedAt: null,
    settings,
    remainingMs: [initialMs, initialMs],
  };
}

function opponent(player: Player): Player {
  return player === 0 ? 1 : 0;
}

function accountForElapsedTime(state: ClockState, now: number): ClockState {
  if (state.status !== 'running' || now <= state.updatedAt) return state;

  const remainingMs: [number, number] = [...state.remainingMs];
  const player = state.activePlayer;
  remainingMs[player] = Math.max(0, remainingMs[player] - (now - state.updatedAt));

  if (remainingMs[player] === 0) {
    return { ...state, status: 'finished', remainingMs, updatedAt: null };
  }
  return { ...state, remainingMs, updatedAt: now };
}

export function clockReducer(state: ClockState, action: ClockAction): ClockState {
  if (action.type === 'reset') return createClock(state.settings);
  if (action.type === 'configure') {
    const { initialSeconds, incrementSeconds } = action.settings;
    if (state.status !== 'ready' || !Number.isSafeInteger(initialSeconds) || initialSeconds <= 0 ||
        !Number.isSafeInteger(incrementSeconds) || incrementSeconds < 0) return state;
    return createClock(action.settings);
  }

  const clock = accountForElapsedTime(state, action.now);
  switch (action.type) {
    case 'tick':
      return clock;
    case 'tap':
      if (clock.status === 'ready') {
        return { ...clock, status: 'running', turnOwner: action.player, activePlayer: action.player, updatedAt: action.now };
      }
      if (clock.status !== 'running' || clock.activePlayer !== action.player) return clock;
      return { ...clock, activePlayer: opponent(action.player) };
    case 'endTurn': {
      if (clock.status !== 'running') return clock;
      const nextOwner = opponent(clock.turnOwner);
      const remainingMs: [number, number] = [...clock.remainingMs];
      remainingMs[clock.turnOwner] += clock.settings.incrementSeconds * 1000;
      return { ...clock, remainingMs, turnOwner: nextOwner, activePlayer: nextOwner };
    }
    case 'pause':
      if (clock.status !== 'running') return clock;
      return { ...clock, status: 'paused', updatedAt: null };
    case 'resume':
      if (clock.status !== 'paused') return clock;
      return { ...clock, status: 'running', updatedAt: action.now };
  }
}
