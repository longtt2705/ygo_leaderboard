'use client';

import './podium.css';
import { useEffect, useState } from 'react';
import { Archive, ChevronDown, Layers3, RefreshCw, ScrollText, Swords, Users } from 'lucide-react';
import { StandingsNotice } from '@/components/StandingsNotice';
import type { StandingsPreview } from '@/lib/standingsPreview';
import { PublicHeader } from '@/components/PublicHeader';
import { FeaturedPlayers } from '@/components/FeaturedPlayers';
import { LeaderboardTable } from '@/components/LeaderboardTable';
import { getAllDeckArchetypes, getCurrentSeasonDetails, getAllSnapshots, subscribeToPlayers } from '@/lib/firebaseService';
import { PODIUM_SIZE } from '@/lib/utils';
import type { DeckArchetype, Player, Snapshot } from '@/types';

export default function Home() {
  const [previewUntil, setPreviewUntil] = useState<number | null>(null);
  const [checkingPreview, setCheckingPreview] = useState(true);
  const [livePlayers, setLivePlayers] = useState<Player[] | null>(null);
  const [liveMatches, setLiveMatches] = useState<{ matchCount: number; allTime: boolean; seasonName: string | null } | null>(null);
  const [archetypes, setArchetypes] = useState<DeckArchetype[]>([]);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [selectedId, setSelectedId] = useState('live');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function checkPreview() {
      try {
        if (Date.now() >= Date.parse('2026-12-12T15:00:00+07:00')) return;
        const response = await fetch('/api/standings-preview', { cache: 'no-store', signal: controller.signal });
        if (response.status !== 200) return;
        const data: Omit<StandingsPreview, 'history' | 'locals'> & { expiresAt: number } = await response.json();
        if (controller.signal.aborted || data.expiresAt <= Date.now()) return;
        setLivePlayers(data.players);
        setLiveMatches({ matchCount: data.matchCount, allTime: data.allTime, seasonName: data.seasonName });
        setArchetypes(data.archetypes);
        setSnapshots(data.snapshots.map(season => ({
          ...season, startDate: new Date(season.startDate), endDate: new Date(season.endDate),
          createdAt: new Date(season.createdAt),
        })));
        setPreviewUntil(data.expiresAt);
      } catch {
        // Use the normal Firestore connection if the preview is unavailable.
      } finally {
        if (!controller.signal.aborted) setCheckingPreview(false);
      }
    }
    void checkPreview();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (checkingPreview || previewUntil) return;
    let active = true;
    let lastRecord = '';
    let countRequest = 0;
    const unsubscribe = subscribeToPlayers(players => {
      if (!active) return;
      setLivePlayers(players);
      const totalPlayed = players.reduce((sum, player) => sum + (player.totalMatches ?? 0), 0);
      const record = [totalPlayed, players.length, players.some(player => player.lastSeasonRank != null)].join('/');
      if (record !== lastRecord) {
        lastRecord = record;
        const request = ++countRequest;
        getCurrentSeasonDetails(true, players)
          .then(details => { if (active && request === countRequest) setLiveMatches(details); })
          .catch(() => { if (active && request === countRequest) setLiveMatches(null); });
      }
    }, () => { if (active) setError('The leaderboard could not be loaded.'); });

    async function readDetails() {
      try {
        const [seasons, decks] = await Promise.all([
          getAllSnapshots(), getAllDeckArchetypes().catch(() => [])
        ]);
        if (!active) return;
        setSnapshots(seasons);
        setArchetypes(decks);
      } catch {
        if (active) setError('The leaderboard could not be loaded.');
      } finally {
        if (active) setRefreshing(false);
      }
    }
    void readDetails();
    return () => { active = false; unsubscribe(); };
  }, [revision, checkingPreview, previewUntil]);

  function refresh() {
    setError('');
    setRefreshing(true);
    setRevision(value => value + 1);
  }

  const snapshot = snapshots.find(season => season.id === selectedId);
  const players = snapshot?.players ?? livePlayers;
  const ranked = players?.filter(player => player.rank > 0) ?? [];
  // Frozen standings can store the roster in document order.
  if (snapshot || previewUntil) ranked.sort((a, b) => a.rank - b.rank);
  const bottomTwoIds = new Set(ranked.length >= 2 ? ranked.slice(-2).map(player => player.id) : []);
  const podium = ranked.filter(player => player.rank <= PODIUM_SIZE);
  const remaining = [...ranked.filter(player => player.rank > PODIUM_SIZE), ...(players?.filter(player => !player.rank) ?? [])];
  const playerCount = snapshot?.totalPlayers ?? players?.length;
  const matchCount = snapshot ? snapshot.metadata?.totalMatches : liveMatches?.matchCount;

  return (
    <div className="duel-page">
      <PublicHeader />
      <main className="duel-shell duel-main">
        <div className="duel-masthead">
          <div>
            {snapshot && <div className="duel-season-status"><Archive size={14} aria-hidden />Season archive</div>}
            <h1 className="duel-heading">Duelist rankings</h1>
          </div>
          <div className="duel-tools">
            <div className="duel-season-select">
              <Layers3 size={16} aria-hidden />
              <select value={snapshot?.id ?? 'live'} aria-label="Leaderboard season" onChange={event => setSelectedId(event.target.value)}>
                <option value="live">{liveMatches?.seasonName ? `Current season · ${liveMatches.seasonName}` : 'Current season'}</option>
                {snapshots.map(season => <option key={season.id} value={season.id}>{season.name}</option>)}
              </select>
              <ChevronDown size={14} aria-hidden />
            </div>
            {!previewUntil && <button type="button" className="duel-refresh" onClick={refresh} disabled={refreshing} aria-label="Refresh leaderboard" title="Refresh leaderboard"><RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} aria-hidden /></button>}
          </div>
        </div>
        <div className="duel-season-meta">
          <span><Users size={15} aria-hidden /><b>{playerCount?.toLocaleString() ?? '—'}</b> {playerCount === 1 ? 'duelist' : 'duelists'}</span>
          <span><Swords size={15} aria-hidden /><b>{matchCount?.toLocaleString() ?? '—'}</b> {matchCount === 1 ? 'match' : 'matches'}{!snapshot && liveMatches?.allTime ? ' all time' : ''}</span>
          {snapshot && <span className="duel-season-dates">{snapshot.startDate.toLocaleDateString()} – {snapshot.endDate.toLocaleDateString()}</span>}
        </div>
        {previewUntil && <StandingsNotice expiresAt={previewUntil} />}
        {error && <div className="duel-state" role="alert"><p>{error}</p><button className="duel-state-button" onClick={refresh}>Try again</button></div>}
        {!error && players === null && <div className="duel-state" role="status">Loading standings…</div>}
        {players?.length === 0 && !error && <div className="duel-state"><ScrollText size={28} aria-hidden /><h2>No duelists this season</h2><p>The standings will appear when players join.</p></div>}
        <FeaturedPlayers players={podium} archetypes={archetypes} bottomTwoIds={bottomTwoIds} />
        {remaining.length > 0 && <section className="duel-section" aria-labelledby="standings-heading">
          <h2 id="standings-heading" className="duel-section-heading">{ranked.length ? 'Remaining standings' : 'Placement standings'}</h2>
          <LeaderboardTable players={remaining} archetypes={archetypes} bottomTwoIds={bottomTwoIds} />
        </section>}
      </main>
      <footer className="duel-footer"><div className="duel-shell">Yu-Gi-Oh! Local Leaderboard</div></footer>
    </div>
  );
}
