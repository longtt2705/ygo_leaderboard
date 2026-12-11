'use client';

import { useEffect, useReducer, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, ArrowLeftRight, Flag, Hand, Maximize, Minimize, Pause, Play,
  RotateCcw, SlidersHorizontal, X,
} from 'lucide-react';
import { clockReducer, createClock, type ClockSettings, type ClockState, type Player } from '@/lib/masterDuelClock';
import styles from './counter.module.css';

function formatTime(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function playerName(player: Player) {
  return `Player ${player + 1}`;
}

function ClockFace({ clock, player, onTap }: { clock: ClockState; player: Player; onTap: () => void }) {
  const active = clock.activePlayer === player;
  const running = clock.status === 'running' && active;
  const expired = clock.status === 'finished' && active;
  const turnOwner = clock.turnOwner === player;
  const responding = active && !turnOwner && !expired;
  const role = turnOwner ? 'Turn player' : responding ? 'Responding' : '';
  const time = formatTime(clock.remainingMs[player]);
  let hint = 'Waiting';
  if (clock.status === 'ready') hint = 'Tap to start';
  if (running) hint = 'Tap to pass time';
  if (clock.status === 'paused' && active) hint = 'Paused';
  if (clock.status === 'finished') hint = expired ? 'Time expired' : 'Clock stopped';
  const HintIcon = expired ? Flag : clock.status === 'paused' && active ? Pause : Hand;

  return (
    <button type="button" className={styles.face} data-player={player + 1} data-running={running}
      data-expired={expired} onClick={onTap} disabled={clock.status !== 'ready' && !running}
      aria-label={[playerName(player), time, role, hint].filter(Boolean).join(', ')}>
      <span className={styles.faceContent}>
        <span className={styles.identity}>
          <span className={styles.player}><i aria-hidden="true" />{playerName(player)}</span>
          {role && <span className={styles.turn}>{role}</span>}
        </span>
        <span className={styles.readout}>
          <span className={styles.digits} style={{ '--digits': time.length } as CSSProperties}>{time}</span>
          <span className={styles.hint}>
            {(clock.status === 'ready' || running || expired || (clock.status === 'paused' && active)) &&
              <HintIcon size={17} aria-hidden="true" />}
            {hint}
          </span>
        </span>
      </span>
    </button>
  );
}

type DialogKind = 'settings' | 'reset';

function ClockDialog({ kind, settings, onSave, onReset, onDismiss }: {
  kind: DialogKind;
  settings: ClockSettings;
  onSave: (settings: ClockSettings) => void;
  onReset: () => void;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onSave({ initialSeconds: Number(data.get('minutes')) * 60, incrementSeconds: Number(data.get('increment')) });
  }

  return (
    <dialog ref={ref} className={styles.dialog} aria-labelledby="clock-dialog-title"
      onCancel={event => { event.preventDefault(); onDismiss(); }}>
      <div className={styles.dialogTitle}>
        <h2 id="clock-dialog-title">{kind === 'settings' ? 'Clock settings' : 'Reset both clocks?'}</h2>
        <button className={styles.iconButton} type="button" aria-label="Close" onClick={onDismiss}><X size={18} /></button>
      </div>
      {kind === 'settings' ? (
        <form onSubmit={save}>
          <label className={styles.field}>
            Starting time
            <span><input type="number" name="minutes" defaultValue={settings.initialSeconds / 60}
              min="1" max={Math.floor(Number.MAX_SAFE_INTEGER / 60_000)} required /><span>minutes</span></span>
          </label>
          <label className={styles.field}>
            Turn increment
            <span><input type="number" name="increment" defaultValue={settings.incrementSeconds}
              min="0" max={Math.floor(Number.MAX_SAFE_INTEGER / 1000)} required /><span>seconds</span></span>
          </label>
          <p>Tap a running clock to pass response time. End turn adds the increment to the turn player’s clock.</p>
          <div className={styles.dialogActions}>
            <button type="button" onClick={onDismiss}>Cancel</button>
            <button className={styles.primaryButton} type="submit">Save settings</button>
          </div>
        </form>
      ) : (
        <>
          <p>Both players will return to {formatTime(settings.initialSeconds * 1000)}. Your time settings will be kept.</p>
          <div className={styles.dialogActions}>
            <button type="button" onClick={onDismiss}>Cancel</button>
            <button type="button" className={styles.primaryButton} onClick={onReset}>Reset clocks</button>
          </div>
        </>
      )}
    </dialog>
  );
}

function clockStatus(clock: ClockState) {
  if (clock.status === 'ready') return 'Tap the player going first.';
  if (clock.status === 'finished') return `${playerName(clock.activePlayer)} ran out of time.`;
  const action = clock.status === 'paused' ? 'paused' : 'running';
  return `${playerName(clock.turnOwner)}’s turn. ${playerName(clock.activePlayer)}’s clock is ${action}.`;
}

export function MasterDuelCounter() {
  const [clock, dispatch] = useReducer(clockReducer, undefined, () => createClock());
  const counterRef = useRef<HTMLElement>(null);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const running = clock.status === 'running';
  const paused = clock.status === 'paused';

  useEffect(() => {
    if (clock.status !== 'running') return;
    const remaining = clock.remainingMs[clock.activePlayer];
    const nextSecond = clock.updatedAt + (remaining % 1000 || 1000);
    const timer = window.setTimeout(
      () => dispatch({ type: 'tick', now: Date.now() }),
      Math.max(0, nextSecond - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [clock]);

  useEffect(() => {
    if (!running) return;
    const tick = () => dispatch({ type: 'tick', now: Date.now() });
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('pageshow', tick);
    return () => {
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('pageshow', tick);
    };
  }, [running]);

  useEffect(() => {
    setCanFullscreen(Boolean(document.fullscreenEnabled));
    const sync = () => setFullscreen(document.fullscreenElement === counterRef.current);
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  async function toggleFullscreen() {
    setFullscreenError(false);
    try {
      if (document.fullscreenElement === counterRef.current) await document.exitFullscreen();
      else await counterRef.current?.requestFullscreen();
    } catch {
      setFullscreenError(true);
    }
  }

  function face(player: Player) {
    return <ClockFace clock={clock} player={player} onTap={() => dispatch({ type: 'tap', player, now: Date.now() })} />;
  }

  return (
    <main ref={counterRef} className={styles.root}>
      <header className={styles.header}>
        <Link href="/" className={styles.iconButton} aria-label="Back to leaderboard" title="Back to leaderboard">
          <ArrowLeft size={19} aria-hidden="true" />
        </Link>
        <h1>Master Duel Counter</h1>
        <button type="button" className={styles.settingsButton} aria-label="Settings" title="Clock settings"
          disabled={clock.status !== 'ready'} onClick={() => setDialog('settings')}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          <span>{clock.settings.initialSeconds / 60} min <b>+</b> {clock.settings.incrementSeconds} s</span>
        </button>
        {canFullscreen && <button type="button" onClick={toggleFullscreen} className={styles.iconButton}
          aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} title={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}>
          {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
        </button>}
      </header>
      {fullscreenError && <p className={styles.error} role="status">The browser couldn’t enter or exit fullscreen.</p>}
      <div className={styles.board}>
        {face(0)}
        <div className={styles.controls} role="group" aria-label="Clock controls">
          <button type="button" className={styles.endTurn} disabled={!running}
            onClick={() => dispatch({ type: 'endTurn', now: Date.now() })}>
            <ArrowLeftRight size={21} aria-hidden="true" />End turn
          </button>
          <button type="button" disabled={!running && !paused}
            onClick={() => dispatch({ type: paused ? 'resume' : 'pause', now: Date.now() })}>
            {paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" disabled={clock.status === 'ready'} onClick={() => setDialog('reset')}>
            <RotateCcw size={18} aria-hidden="true" />Reset
          </button>
        </div>
        {face(1)}
      </div>
      <span className="sr-only" role="status">{clockStatus(clock)}</span>
      {dialog && <ClockDialog kind={dialog} settings={clock.settings} onDismiss={() => setDialog(null)}
        onReset={() => { dispatch({ type: 'reset' }); setDialog(null); }}
        onSave={settings => { dispatch({ type: 'configure', settings }); setDialog(null); }} />}
    </main>
  );
}
