import { PlayerTier, type LadderChange, type LpBreakdown, type MatchRating } from '@/types';
import { ladderScore } from './ladder';

const winBonuses = ['dominantWinBonus', 'streakBonus', 'bountyBonus'] as const;
type WinBonuses = Pick<MatchRating, typeof winBonuses[number]>;

// Use the settled LP movement so recovery, loss caps and the zero floor always
// reconcile, even for historical matches played under earlier ladder rules.
export function withLpBreakdown(ladder: LadderChange, points: number, win?: WinBonuses): LadderChange {
  const { before, after } = ladder;
  if (!before || !after || ladder.breakdown || !Number.isSafeInteger(points)) return ladder;
  if (![before, after].every(p => Object.values(PlayerTier).includes(p.tier) && Number.isSafeInteger(p.lp) && p.lp >= 0)) return ladder;
  const total = ladderScore(after) - ladderScore(before);
  if (!Number.isSafeInteger(total) || total < points) return ladder;
  const adjustment = total - points;
  const breakdown: LpBreakdown = { base: points };

  if (win) {
    // Copy only awarded bonuses. The input can also contain private ratings.
    // Subtracting from the settled gain preserves rounding and the minimum award.
    for (const key of winBonuses) {
      const bonus = win[key];
      if (bonus == null || !Number.isSafeInteger(bonus) || bonus < 0) return ladder;
      if (bonus === 0) continue;
      breakdown[key] = bonus;
      breakdown.base -= bonus;
    }
    if (points <= 0 || breakdown.base < 0) return ladder;
    if (adjustment) breakdown.catchUpBonus = adjustment;
  } else {
    if (points >= 0 || total > 0) return ladder;
    if (adjustment) breakdown.lossProtection = adjustment;
  }
  return { before, after, breakdown };
}
