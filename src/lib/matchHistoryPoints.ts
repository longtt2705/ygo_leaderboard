import type { LadderChange, Match } from '@/types';
import { ladderScore } from './ladder';

interface HistoryPoints {
  label: string;
  transition?: string;
  breakdown?: { label: string; amount: string }[];
}

function tierName(tier: string) {
  return tier[0].toUpperCase() + tier.slice(1);
}

function signed(value: number) {
  return (value > 0 ? '+' : '') + value;
}

const adjustments = [
  ['dominantWinBonus', '2–0 bonus'],
  ['streakBonus', 'Streak bonus'],
  ['bountyBonus', 'Bounty'],
  ['catchUpBonus', 'Catch-up'],
  ['lossProtection', 'Loss protection'],
] as const;

function pointBreakdown(values: LadderChange['breakdown'], delta: number) {
  if (!values || !Number.isSafeInteger(values.base)) return;
  const parts = [{ label: 'Base LP', amount: signed(values.base) }];
  let total = values.base;
  for (const [key, label] of adjustments) {
    const value = values[key];
    if (value === undefined || value === 0) continue;
    if (!Number.isSafeInteger(value) || value < 0) return;
    total += value;
    parts.push({ label, amount: signed(value) });
  }
  // An incomplete breakdown must never contradict the recorded ladder movement.
  if (total === delta) return parts;
}

export function matchHistoryPoints(match: Match, playerId: string): HistoryPoints | null {
  const change = playerId === match.player1Id ? match.player1Ladder
    : playerId === match.player2Id ? match.player2Ladder : undefined;
  if (!change) return null;
  const { before, after } = change;
  if (!after) return { label: 'Placement' };
  if (!before) return { label: tierName(after.tier) + ' ' + after.lp + ' LP', transition: 'Placement complete' };
  const delta = ladderScore(after) - ladderScore(before);
  const points: HistoryPoints = { label: signed(delta) + ' LP' };
  if (before.tier !== after.tier) points.transition = tierName(before.tier) + ' → ' + tierName(after.tier);
  const breakdown = pointBreakdown(change.breakdown, delta);
  if (breakdown) points.breakdown = breakdown;
  return points;
}
