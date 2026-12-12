import { PlayerTier, type LadderChange, type LadderPosition, type Player } from '@/types';

export const PLACEMENT_MATCHES = 5;
export const DECAY_INTERVAL_MS = 14 * 24 * 60 * 60 * 1000;
const tiers = Object.values(PlayerTier);
const eloFloor = {
  [PlayerTier.WOOD]: 0,
  [PlayerTier.IRON]: 800,
  [PlayerTier.BRONZE]: 1000,
  [PlayerTier.SILVER]: 1200,
  [PlayerTier.GOLD]: 1400,
  [PlayerTier.PLATINUM]: 1600,
  [PlayerTier.EMERALD]: 1700,
  [PlayerTier.DIAMOND]: 1800,
  [PlayerTier.MASTER]: 2000,
  [PlayerTier.GRANDMASTER]: 2200,
  [PlayerTier.CHALLENGER]: 2400,
};
const masterIndex = tiers.indexOf(PlayerTier.MASTER);

export function getTierFromElo(elo: number): PlayerTier {
  return tiers.reduce((highest, tier) => elo >= eloFloor[tier] ? tier : highest, PlayerTier.WOOD);
}

// Master, Grandmaster and Challenger display the same LP pool.
function poolFloor(tier: PlayerTier) {
  return Math.max(0, eloFloor[tier] - eloFloor.master);
}

function maxOffset(tier: PlayerTier) {
  if (tier === PlayerTier.CHALLENGER) return Infinity;
  return tiers.indexOf(tier) >= masterIndex ? 199 : 99;
}

export function fromElo(elo: number, tier: PlayerTier = getTierFromElo(elo)): LadderPosition {
  const index = tiers.indexOf(tier);
  const offset = elo - eloFloor[tier];
  const progress = index >= masterIndex ? offset : 100 * offset / (eloFloor[tiers[index + 1]] - eloFloor[tier]);
  return { tier, lp: poolFloor(tier) + Math.min(maxOffset(tier), Math.max(0, Math.floor(progress))) };
}

// A common scale for sorting and comparing positions, including across promotions.
export function ladderScore({ tier, lp }: LadderPosition) {
  return 100 * Math.min(tiers.indexOf(tier), masterIndex) + lp;
}

type LadderRecord = Pick<Player, 'tier' | 'lp' | 'lastRankedAt' | 'totalMatches'>;

function elapsedIntervals(player: LadderRecord, asOf: number) {
  if (player.totalMatches < PLACEMENT_MATCHES || player.lastRankedAt == null) return 0;
  return Math.max(0, Math.floor((asOf - player.lastRankedAt) / DECAY_INTERVAL_MS));
}

export function effectiveLadder(player: LadderRecord, asOf: number): LadderPosition {
  const index = tiers.indexOf(player.tier);
  const intervals = elapsedIntervals(player, asOf);
  if (!intervals || index === 0) return { tier: player.tier, lp: player.lp };
  const tier = tiers[Math.max(0, index - intervals)];
  const offset = player.lp - poolFloor(player.tier);
  return { tier, lp: poolFloor(tier) + Math.min(maxOffset(tier), offset) };
}

export function nextDecayAt(player: LadderRecord, asOf: number): number | null {
  if (player.lastRankedAt == null || player.totalMatches < PLACEMENT_MATCHES) return null;
  const intervals = elapsedIntervals(player, asOf);
  if (intervals >= tiers.indexOf(player.tier)) return null;
  return player.lastRankedAt + (intervals + 1) * DECAY_INTERVAL_MS;
}

function fromScore(score: number): LadderPosition {
  const masterLp = score - 100 * masterIndex;
  if (masterLp >= 0) {
    const tier = masterLp >= 400 ? PlayerTier.CHALLENGER : masterLp >= 200 ? PlayerTier.GRANDMASTER : PlayerTier.MASTER;
    return { tier, lp: masterLp };
  }
  return { tier: tiers[Math.floor(score / 100)], lp: score % 100 };
}

export function applyMatchPoints(before: LadderPosition, delta: number): LadderPosition {
  if (delta < 0 && before.lp > 0) {
    // A loss from positive LP can cross a shared-pool title, but stops at the pool's zero.
    delta = Math.max(delta, -before.lp);
  }
  if (delta < 0 && before.lp === 0) {
    // Losing at zero drops at most one tier.
    delta = Math.max(delta, -100);
  }
  return fromScore(Math.max(0, ladderScore(before) + delta));
}

function applyLossProtection(delta: number, tiersBehind: number) {
  if (delta >= 0 || tiersBehind <= 0) return delta;
  if (tiersBehind === 1) return Math.max(delta, -5);
  if (tiersBehind === 2) return Math.max(delta, -1);
  return 0;
}

export function matchLadderChange(
  player: LadderRecord, postMatchElo: number, delta: number, asOf: number, catchUpWinsLeft = 0,
): { ladder: LadderChange; catchUpWinsLeft: number } {
  if (player.totalMatches < PLACEMENT_MATCHES) {
    const after = player.totalMatches + 1 === PLACEMENT_MATCHES ? fromElo(postMatchElo) : null;
    return { ladder: { before: null, after }, catchUpWinsLeft: 0 };
  }
  const before = effectiveLadder(player, asOf);
  // Use the pre-match gap even when the loss moves Elo into a lower tier.
  const tiersBehind = tiers.indexOf(getTierFromElo(postMatchElo - delta)) - tiers.indexOf(before.tier);
  const after = applyMatchPoints(before, applyLossProtection(delta, tiersBehind));
  const target = getTierFromElo(postMatchElo);
  const gap = ladderScore({ tier: target, lp: poolFloor(target) }) - ladderScore(after);
  if (tiersBehind <= 0 || gap <= 0) {
    return { ladder: { before, after }, catchUpWinsLeft: 0 };
  }

  // A new inactivity drop starts a fresh recovery. Losses never spend a recovery win.
  const pending = before.tier === player.tier ? catchUpWinsLeft : 0;
  if (delta <= 0) return { ladder: { before, after }, catchUpWinsLeft: pending };

  // Split only the gap left after normal LP, up to the current Elo tier's entry point.
  const winsLeft = pending || (tiersBehind === 1 ? 2 : 3);
  const bonus = Math.ceil(gap / winsLeft);
  return {
    ladder: { before, after: applyMatchPoints(after, bonus) },
    catchUpWinsLeft: bonus === gap ? 0 : winsLeft - 1,
  };
}

export function rankPlayers(players: Player[], asOf = Date.now()): Player[] {
  const seeded = (rank?: number) => rank && rank > 0 ? rank : Infinity;
  const ranked = players.filter(player => player.totalMatches >= PLACEMENT_MATCHES)
    .map(player => ({ ...player, ...effectiveLadder(player, asOf) }));
  const placing = players.filter(player => player.totalMatches < PLACEMENT_MATCHES);
  ranked.sort((a, b) => ladderScore(b) - ladderScore(a) ||
    seeded(a.migrationRank) - seeded(b.migrationRank) ||
    seeded(a.lastSeasonRank) - seeded(b.lastSeasonRank) || a.id.localeCompare(b.id));
  placing.sort((a, b) => seeded(a.lastSeasonRank) - seeded(b.lastSeasonRank) ||
    a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return [
    ...ranked.map((player, index) => ({ ...player, rank: index + 1 })),
    ...placing.map(player => ({ ...player, rank: 0 })),
  ];
}
