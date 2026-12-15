'use client';

import { useState, type ReactNode } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { ChartNoAxesCombined, ChevronDown, Layers3, Swords } from 'lucide-react';
import type { PerformanceView } from '@/lib/playerPerformance';
import { Performance } from './Performance';
import styles from './profile.module.css';

export function ProfileTabs({ form, history, performance }: {
  form: ReactNode;
  history: ReactNode;
  performance: PerformanceView;
}) {
  const [tab, setTab] = useState('matches');
  const [seasonId, setSeasonId] = useState('live');
  const season = performance.rows.find(row => row.id === seasonId);
  return (
    <Tabs.Root className={styles.history} value={tab} onValueChange={setTab}>
      <div className={styles.historyHead}>
        <Tabs.List className={styles.tabs} aria-label="Player details">
          <Tabs.Trigger value="matches"><Swords size={18} aria-hidden />Recent matches</Tabs.Trigger>
          <Tabs.Trigger value="performance"><ChartNoAxesCombined size={18} aria-hidden />Performance</Tabs.Trigger>
        </Tabs.List>
        {tab === 'matches' ? form : (
          <div className={`duel-season-select ${styles.period}`}>
            <Layers3 size={16} aria-hidden />
            <select aria-label="Performance period" value={season?.id ?? ''} onChange={event => setSeasonId(event.target.value)}>
              <option value="">All time</option>
              {performance.rows.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
            <ChevronDown size={15} aria-hidden />
          </div>
        )}
      </div>
      <Tabs.Content value="matches">{history}</Tabs.Content>
      <Tabs.Content value="performance">
        <Performance data={performance} season={season} onSelectSeason={setSeasonId} />
      </Tabs.Content>
    </Tabs.Root>
  );
}
