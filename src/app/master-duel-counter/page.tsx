import type { Metadata } from 'next';
import { MasterDuelCounter } from './MasterDuelCounter';

export const metadata: Metadata = {
  title: 'Master Duel Counter | Yu-Gi-Oh! Leaderboard',
  description: 'A shared duel clock with response timing and a configurable turn increment.',
};

export default function CounterPage() {
  return <MasterDuelCounter />;
}
