import type { CareerSummary, Match, MatchScoreCounts, OpponentRecord, Player, SeasonFinish } from '@/types';
import { ladderScore } from './ladder';

type Score = Pick<Match, 'winnerScore' | 'loserScore'>;

// Older matches can store scores in seat order. The winner ID determines
// the direction, and only completed best-of-three results enter the split.
export function scoreKey(won: boolean, score?: Partial<Score>): keyof MatchScoreCounts | undefined {
  if (!score) return;
  const { winnerScore: a, loserScore: b } = score;
  if ((a === 2 && b === 0) || (a === 0 && b === 2)) return won ? '2-0' : '0-2';
  if ((a === 2 && b === 1) || (a === 1 && b === 2)) return won ? '2-1' : '1-2';
}

function copyScores(scores?: MatchScoreCounts): MatchScoreCounts {
  return {
    '2-0': scores?.['2-0'] ?? 0, '2-1': scores?.['2-1'] ?? 0,
    '1-2': scores?.['1-2'] ?? 0, '0-2': scores?.['0-2'] ?? 0,
  };
}

// One row per opponent, keyed by player ID even after a rename. Keep ID order
// for deterministic ties and identical results when replaying old matches.
export function addResult(opponents: OpponentRecord[], id: string, name: string, won: boolean, score?: Score): OpponentRecord[] {
  const next = opponents.slice();
  const index = next.findIndex(row => row.id >= id);
  const previous = next[index]?.id === id ? next[index] : undefined;
  const result: OpponentRecord = {
    id, name,
    wins: (previous?.wins ?? 0) + Number(won),
    losses: (previous?.losses ?? 0) + Number(!won),
  };
  const key = scoreKey(won, score);
  if (key || previous?.scores) {
    result.scores = copyScores(previous?.scores);
    if (key) result.scores[key]++;
  }
  next.splice(index < 0 ? next.length : index, previous ? 1 : 0, result);
  return next;
}

function games(row: OpponentRecord) {
  return row.wins + row.losses;
}

function margin(row: OpponentRecord) {
  return row.wins - row.losses;
}

// The source rows share a document with private ratings. Select only
// public fields and keep the three highlights in their original shape.
function highlight({ id, name, wins, losses }: OpponentRecord): OpponentRecord {
  return { id, name, wins, losses };
}

export function summarizeCareer(opponents: OpponentRecord[], partial = false): CareerSummary {
  const matchups = opponents.map(row => ({
    ...highlight(row), ...(row.scores && { scores: copyScores(row.scores) }),
  }));
  let wins = 0, losses = 0;
  let mostPlayed: OpponentRecord | null = null;
  let toughest: OpponentRecord | null = null;
  let favourite: OpponentRecord | null = null;
  for (const row of matchups) {
    wins += row.wins;
    losses += row.losses;
    if (!mostPlayed || games(row) > games(mostPlayed)) mostPlayed = row;
    if (margin(row) < 0 && (!toughest || margin(row) < margin(toughest) ||
        (margin(row) === margin(toughest) && games(row) > games(toughest)))) toughest = row;
    if (margin(row) > 0 && (!favourite || margin(row) > margin(favourite) ||
        (margin(row) === margin(favourite) && games(row) > games(favourite)))) favourite = row;
  }
  return {
    wins, losses, matchups, partial,
    mostPlayed: mostPlayed && highlight(mostPlayed),
    toughest: toughest && highlight(toughest),
    favourite: favourite && highlight(favourite),
  };
}

// Keep the stored order stable for subsequent match writes and tiebreaks.
export function mostPlayedFirst(matchups: OpponentRecord[]) {
  return [...matchups].sort((a, b) => games(b) - games(a));
}

export function summarizeSeason(
  opponents: OpponentRecord[], { wins, losses }: Pick<SeasonFinish, 'wins' | 'losses'>, uncertain = false,
) {
  const summary = summarizeCareer(opponents, uncertain);
  summary.partial ||= summary.wins !== wins || summary.losses !== losses;
  return summary;
}

export function recordPerformance(
  player: Player, previous: OpponentRecord[] | undefined, opponentId: string, name: string, won: boolean,
  currentOpponents?: OpponentRecord[], score?: Score,
) {
  // Don't label a first incremental update on an existing league as all time.
  const partial = player.career?.partial ?? (player.totalMatches > 0 || !!player.lastSeasonRank ||
    !!player.lastSeasonTier || !!player.seasonHistory?.length);
  const opponents = addResult(previous ?? [], opponentId, name, won, score);
  const seasonOpponents = addResult(currentOpponents ?? [], opponentId, name, won, score);
  const seasonStats = summarizeSeason(seasonOpponents, {
    wins: player.wins + Number(won), losses: player.losses + Number(!won),
  });
  return { opponents, career: summarizeCareer(opponents, partial), seasonOpponents, seasonStats };
}

export function seasonFinish(
  { rank, tier, lp, wins, losses }: Pick<Player, 'rank' | 'tier' | 'lp' | 'wins' | 'losses'>,
  name: string, id: string,
): SeasonFinish {
  return { id, name, rank, tier, lp, wins, losses };
}

// Preserve the last known finish before rollover replaces lastSeasonRank.
// Leave unavailable fields out instead of displaying them as zero.
export function completedSeasons(player: Player, previousName = 'Previous season'): SeasonFinish[] {
  if (player.seasonHistory?.length) return player.seasonHistory;
  if (!player.lastSeasonRank || player.lastSeasonRank < 1) return [];
  return [{ id: 'legacy-rank', name: previousName, rank: player.lastSeasonRank,
    ...(player.lastSeasonTier && { tier: player.lastSeasonTier }) }];
}

function score(row: SeasonFinish) {
  return row.tier ? ladderScore({ tier: row.tier, lp: row.lp ?? 0 }) : -1;
}

// The current rank already accounts for other players' matches and inactivity.
// Compare it with saved finishes only. Placements never count as rank zero.
export function seasonStandings(player: Player) {
  // Snapshot titles can be dates or custom names. Use the league's season
  // number even if this duelist skipped seasons or joined late.
  let previousNumber = 0;
  const seasons = completedSeasons(player).map(finish => {
    if (finish.id === 'legacy-rank') return finish;
    const parsed = Number(/^Season (\d+)$/i.exec(finish.name.trim())?.[1]);
    previousNumber = Math.max(previousNumber + 1, finish.number ?? (parsed || 0));
    return { ...finish, name: `Season ${previousNumber}` };
  });
  seasons.push({ ...seasonFinish(player, 'Current season', 'live'), headToHead: player.seasonStats });
  let firstRank: number | undefined;
  let lastRank: number | undefined;
  let peak: SeasonFinish | undefined;
  const rows = seasons.map(season => {
    const change = season.rank > 0 && lastRank ? lastRank - season.rank : null;
    if (season.rank > 0) {
      firstRank ??= season.rank;
      lastRank = season.rank;
      if (!peak || season.rank < peak.rank || (season.rank === peak.rank && score(season) >= score(peak))) {
        peak = season;
      }
    }
    return { ...season, change };
  });
  return { rows: rows.reverse(), firstRank, lastRank, peak };
}

// Send the tab only the visible opponents' public identities. The full
// roster includes Firestore timestamps and other players' histories.
export function performanceView(player: Player, players: Player[]) {
  const standings = seasonStandings(player);
  const ids = new Set<string>();
  for (const summary of [player.career, ...standings.rows.map(row => row.headToHead)]) {
    if (!summary) continue;
    for (const opponent of summary.matchups ?? [summary.mostPlayed, summary.toughest, summary.favourite]) {
      if (opponent) ids.add(opponent.id);
    }
  }
  const opponents = players.filter(p => ids.has(p.id)).map(({ id, name, avatar, lastSeasonTier }) =>
    ({ id, name, avatar, lastSeasonTier }));
  return { ...standings, career: player.career, opponents };
}

export type PerformanceView = ReturnType<typeof performanceView>;
