'use client';

import { useEffect, useState, type ReactNode } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { ChartNoAxesCombined, ChevronDown, Layers3, Swords } from 'lucide-react';
import type { PerformanceView } from '@/lib/playerPerformance';
import type { getPlayerDeckPerformance } from '@/lib/firebaseService';
import { DeckPerformance } from './DeckPerformance';
import { Performance } from './Performance';
import styles from './profile.module.css';

type DeckPeriods = Awaited<ReturnType<typeof getPlayerDeckPerformance>>;

function PeriodSelect({ label, value, seasons, onSelect }: {
  label: string;
  value: string;
  seasons: { id: string; name: string }[];
  onSelect(id: string): void;
}) {
  return (
    <div className={`duel-season-select ${styles.period}`}>
      <Layers3 size={16} aria-hidden />
      <select aria-label={label} value={value} onChange={event => onSelect(event.target.value)}>
        <option value="">All time</option>
        {seasons.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select>
      <ChevronDown size={15} aria-hidden />
    </div>
  );
}

export function ProfileTabs({ form, history, performance, deckRevision, deckArtwork, loadDecksAction }: {
  form: ReactNode;
  history: ReactNode;
  performance: PerformanceView;
  deckRevision: string;
  deckArtwork: Record<string, string>;
  loadDecksAction?: () => Promise<DeckPeriods>;
}) {
  const [tab, setTab] = useState('matches');
  const [seasonId, setSeasonId] = useState('live');
  const [deckPeriod, setDeckPeriod] = useState('');
  const [loaded, setLoaded] = useState<{ revision: string; data: DeckPeriods | null }>();
  const decks = loaded?.revision === deckRevision ? loaded.data : undefined;
  const showDecks = tab === 'decks';
  useEffect(() => {
    if (!showDecks || !loadDecksAction || decks !== undefined) return;
    let active = true;
    loadDecksAction().then(data => {
      if (active) setLoaded({ revision: deckRevision, data });
    }).catch(() => {
      if (active) setLoaded({ revision: deckRevision, data: null });
    });
    return () => { active = false; };
  }, [showDecks, loadDecksAction, deckRevision, decks]);

  const season = performance.rows.find(row => row.id === seasonId);
  return (
    <Tabs.Root className={styles.history} value={tab} onValueChange={setTab}>
      <div className={styles.historyHead}>
        <Tabs.List className={styles.tabs} aria-label="Player details">
          <Tabs.Trigger value="matches"><Swords size={18} aria-hidden />Recent matches</Tabs.Trigger>
          <Tabs.Trigger value="performance"><ChartNoAxesCombined size={18} aria-hidden />Performance</Tabs.Trigger>
          <Tabs.Trigger value="decks"><Layers3 size={18} aria-hidden />Decks</Tabs.Trigger>
        </Tabs.List>
        {tab === 'matches' && form}
        {tab === 'performance' && <PeriodSelect label="Performance period" value={season?.id ?? ''}
          seasons={performance.rows} onSelect={setSeasonId} />}
        {showDecks && decks && (decks.current
          ? <PeriodSelect label="Deck period" value={deckPeriod} seasons={[{ id: 'live', name: 'Current season' }]}
              onSelect={setDeckPeriod} />
          : <span className={styles.period}>All time</span>)}
      </div>
      <Tabs.Content value="matches">{history}</Tabs.Content>
      <Tabs.Content value="performance">
        <Performance data={performance} season={season} onSelectSeason={setSeasonId} />
      </Tabs.Content>
      <Tabs.Content value="decks">
        {!loadDecksAction && <p className={styles.empty}>Deck results aren’t available in this preview.</p>}
        {loadDecksAction && decks === undefined && <p className={styles.empty} role="status">Loading deck results…</p>}
        {decks === null && <div className={styles.empty} role="alert">
          Deck results are temporarily unavailable.
          <button type="button" className="duel-state-button" onClick={() => setLoaded(undefined)}>Try again</button>
        </div>}
        {decks && <DeckPerformance data={deckPeriod === 'live' && decks.current ? decks.current : decks.allTime}
          artwork={deckArtwork} />}
      </Tabs.Content>
    </Tabs.Root>
  );
}
