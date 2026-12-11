'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Layers3, Swords, Trophy } from 'lucide-react';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { subscribeToPlayers, recalculateRankings } from '@/lib/firebaseService';
import { getPlayerDecks, getPrimaryDeck } from '@/lib/decks';
import { newRankedMatchId, recordRankedMatch, type RankedMatchInput } from '@/lib/recordRankedMatch';
import type { Player } from '@/types';
import styles from './match.module.css';

const emptyMatch: RankedMatchInput = {
  player1Id: '', player2Id: '', player1Deck: '', player2Deck: '', winnerId: '', winnerScore: 2, loserScore: 0,
};

export default function AddMatchPage() {
  return <ProtectedRoute><AddMatchForm /></ProtectedRoute>;
}

function AddMatchForm() {
  const router = useRouter();
  const [players, setPlayers] = useState<Player[]>([]);
  const [form, setForm] = useState(emptyMatch);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const submission = useRef('');

  useEffect(() => {
    return subscribeToPlayers(roster => { setPlayers(roster); setLoading(false); },
      () => { setError('Could not load duelists. Reload to try again.'); setLoading(false); });
  }, []);

  function selectPlayer(side: 1 | 2, id: string) {
    const player = players.find(item => item.id === id);
    const primary = player && getPrimaryDeck(player);
    setForm(previous => ({
      ...previous, [`player${side}Id`]: id, [`player${side}Deck`]: primary?.archetypeName ?? '',
      winnerId: previous.winnerId === previous[`player${side}Id`] ? '' : previous.winnerId,
    }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || saved) return;
    setSaving(true);
    setError('');
    try {
      submission.current ||= newRankedMatchId();
      await recordRankedMatch(submission.current, form);
      setSaved(true);
      try {
        await recalculateRankings();
        router.push('/');
      } catch {
        setError('Match and points saved. The ranking refresh failed. Use Sync Player Stats in the admin dashboard to refresh ranks.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this match. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className={`duel-page ${styles.page}`}>
      <div className={styles.wrap}>
        <Link className={styles.back} href="/"><ArrowLeft size={16} /> Leaderboard</Link>
        <div className={styles.title}><Swords aria-hidden="true" /><h1>Record match</h1></div>
        <form onSubmit={submit} className={styles.form}>
          <fieldset className={styles.inputs} disabled={loading || saving || saved}>
            <div className={styles.sides}>
              {([1, 2] as const).map(side => {
                const selected = form[`player${side}Id`];
                const other = side === 1 ? form.player2Id : form.player1Id;
                const player = players.find(item => item.id === selected);
                const decks = player ? getPlayerDecks(player) : [];
                return (
                  <div key={side} className={styles.side}>
                    <label htmlFor={`player${side}Id`}>Duelist {side}</label>
                    <select id={`player${side}Id`} value={selected} onChange={e => selectPlayer(side, e.target.value)} required>
                      <option value="">{loading ? 'Loading duelists…' : 'Choose duelist'}</option>
                      {players.filter(item => item.id !== other).map(item => <option key={item.id} value={item.id}>{item.name} ({item.rank > 0 ? item.tier + ' · ' + item.lp + ' LP' : 'Placement'})</option>)}
                    </select>
                    <label htmlFor={`player${side}Deck`}><Layers3 size={15} /> Deck played</label>
                    <select id={`player${side}Deck`} value={form[`player${side}Deck`]} disabled={!player || !decks.length}
                      onChange={e => setForm({ ...form, [`player${side}Deck`]: e.target.value })} required>
                      {!decks.length && <option value="">{player ? 'No saved decks' : 'Choose a duelist first'}</option>}
                      {decks.map(deck => <option key={deck.archetypeName} value={deck.archetypeName}>{deck.archetypeName}{deck.isMain ? ' (primary)' : ''}</option>)}
                    </select>
                    {player && !decks.length && <Link href="/admin/players">Add a deck to this roster</Link>}
                  </div>
                );
              })}
            </div>
            <div className={styles.result}>
              <div>
                <label htmlFor="winnerId"><Trophy size={16} /> Winner</label>
                <select id="winnerId" value={form.winnerId} disabled={!form.player1Id || !form.player2Id}
                  onChange={e => setForm({ ...form, winnerId: e.target.value })} required>
                  <option value="">Choose winner</option>
                  {players.filter(p => p.id === form.player1Id || p.id === form.player2Id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="score">Match score <small>(winner first)</small></label>
                <select id="score" value={`${form.winnerScore}-${form.loserScore}`} onChange={e => {
                  const [winnerScore, loserScore] = e.target.value.split('-').map(Number);
                  setForm({ ...form, winnerScore, loserScore });
                }}>
                  <option value="2-0">2 – 0</option><option value="2-1">2 – 1</option><option value="1-0">1 – 0</option>
                </select>
              </div>
            </div>
          </fieldset>
          {error && <p role="alert" className={styles.error}>{error}</p>}
          {saved && <p role="status">Match recorded. <Link href="/">View leaderboard</Link></p>}
          <button disabled={loading || saving || saved || !form.player1Deck || !form.player2Deck || !form.winnerId}>
            <Swords size={17} /> {saved ? 'Match recorded' : saving ? 'Recording…' : 'Record match'}
          </button>
        </form>
      </div>
    </main>
  );
}
