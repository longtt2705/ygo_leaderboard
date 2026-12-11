import type { Match } from '@/types';
import { ladderScore } from './ladder';

function tierName(tier: string) {
  return tier[0].toUpperCase() + tier.slice(1);
}

export function matchHistoryPoints(match: Match, playerId: string): { label: string; transition?: string } | null {
  const change = playerId === match.player1Id ? match.player1Ladder
    : playerId === match.player2Id ? match.player2Ladder : undefined;
  if (!change) return null;
  const { before, after } = change;
  if (!after) return { label: 'Placement' };
  if (!before) return { label: tierName(after.tier) + ' ' + after.lp + ' LP', transition: 'Placement complete' };
  const delta = ladderScore(after) - ladderScore(before);
  const label = (delta > 0 ? '+' : '') + delta + ' LP';
  return before.tier === after.tier ? { label } : { label, transition: tierName(before.tier) + ' → ' + tierName(after.tier) };
}
