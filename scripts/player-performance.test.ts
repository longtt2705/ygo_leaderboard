import assert from 'node:assert/strict';
import test from 'node:test';
import { addResult, mostPlayedFirst, performanceView, recordPerformance, seasonStandings, summarizeCareer } from '../src/lib/playerPerformance';
import { PlayerTier as Tier, type Player } from '../src/types';

function season(id: string, rank: number, lp = 10) {
  return { id, name: id, rank, lp, tier: Tier.GOLD, wins: rank ? 5 : 1, losses: 0 };
}

const player: Player = {
  ...season('player', 3), totalMatches: 5, winRate: 100, ladderVersion: 1, avatar: '',
  locals: [], decks: [], recentMatches: [], streak: 5,
};

test('compares ranked seasons in order, skipping placements and breaking peak ties by ladder position', () => {
  const seasonHistory = [season('first', 6), season('second', 2), season('unplaced', 0), season('third', 2, 80)];
  const current = seasonStandings({ ...player, seasonHistory });
  assert.deepEqual(current.rows.map(row => row.change), [-1, 0, null, 4, null]);
  assert.equal(current.peak?.name, 'Season 4');
  assert.deepEqual([current.firstRank, current.lastRank], [6, 3]);
  const reset = seasonStandings({ ...player, seasonHistory, rank: 0 });
  assert.deepEqual([reset.firstRank, reset.lastRank, reset.rows[0].change], [6, 2, null]);
  assert.equal(seasonStandings({ ...player, seasonHistory, rank: 1 }).peak?.name, 'Current season');
  assert.equal(seasonHistory[0].name, 'first');
});

test('the performance selector uses league season numbers and keeps each set of opponents separate', () => {
  const summary = (id: string) => summarizeCareer([{ id, name: id, wins: 5, losses: 1 }]);
  const seasonHistory = [
    { ...season('one', 4), name: 'Season 3' },
    { ...season('two', 1), name: 'October 2026', number: 8, headToHead: summary('old') },
  ];
  const view = performanceView({ ...player, seasonHistory, career: summary('all'), seasonStats: summary('now') },
    ['all', 'now', 'old', 'unrelated'].map(id => ({ ...player, id, seasonHistory })));
  assert.deepEqual(view.rows.map(row => row.name), ['Current season', 'Season 8', 'Season 3']);
  assert.equal(view.peak?.name, 'Season 8');
  assert.equal(view.career?.mostPlayed?.id, 'all');
  assert.deepEqual(view.rows.map(row => row.headToHead?.mostPlayed?.id), ['now', 'old', undefined]);
  assert.deepEqual(view.opponents.map(row => row.id), ['all', 'now', 'old']);
  assert.doesNotMatch(JSON.stringify(view), /October|seasonHistory/);
});

test('uses the previous rank when that is all that survives, without inventing LP or wins', () => {
  const previous = seasonStandings({ ...player, lastSeasonRank: 5, lastSeasonTier: Tier.SILVER });
  assert.equal(previous.rows[0].change, 2);
  assert.equal(previous.rows[1].wins, undefined);
  assert.equal(previous.rows[1].lp, undefined);
  const unranked = seasonStandings({ ...player, rank: 0, lastSeasonRank: 0 });
  assert.equal(unranked.rows.length, 1);
  assert.equal(unranked.peak, undefined);
  assert.equal(unranked.firstRank, undefined);
});

test('lists every matchup by volume, including tied and retired opponents, without changing the stored order', () => {
  const records = [
    { id: 'a', name: 'Old name', wins: 2, losses: 2, elo: 1500 },
    { id: 'b', name: 'Binh', wins: 1, losses: 6 },
    { id: 'c', name: 'Cam', wins: 5, losses: 2 },
    { id: 'd', name: 'Former player', wins: 1, losses: 0 },
  ];
  const summary = summarizeCareer(records);
  const view = performanceView({ ...player, seasonStats: summary }, [{ ...player, id: 'a', name: 'An' }]);
  const rows = view.rows[0].headToHead!.matchups!;
  assert.deepEqual(mostPlayedFirst(rows).map(row => row.id), ['b', 'c', 'a', 'd']);
  assert.deepEqual(rows.map(row => row.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(view.opponents.map(row => row.name), ['An']);
  assert.equal(rows[3].name, 'Former player');
  assert.doesNotMatch(JSON.stringify(view), /"elo"/i);
  const legacy = { ...summary, matchups: undefined };
  assert.deepEqual(performanceView({ ...player, career: legacy }, [{ ...player, id: 'b' }])
    .opponents.map(row => row.id), ['b']);
});

test('separates volume from winning and losing margins, preferring more games for tied margins', () => {
  const records = [
    { id: 'a', name: 'A', wins: 10, losses: 10 },
    { id: 'b', name: 'B', wins: 1, losses: 5 },
    { id: 'c', name: 'C', wins: 3, losses: 7 },
    { id: 'd', name: 'D', wins: 6, losses: 2, elo: 1900 },
    { id: 'e', name: 'E', wins: 2, losses: 0 },
  ];
  const summary = summarizeCareer(records);
  assert.deepEqual([summary.wins, summary.losses], [22, 24]);
  assert.equal(summary.mostPlayed?.id, 'a');
  assert.equal(summary.toughest?.id, 'c');
  assert.equal(summary.favourite?.id, 'd');
  assert.doesNotMatch(JSON.stringify(summary), /elo/i);
  const even = summarizeCareer(records.slice(0, 1));
  assert.equal(even.toughest, null);
  assert.equal(even.favourite, null);
});

test('renames keep the same opponent record and incomplete histories stay marked until imported', () => {
  const initial = recordPerformance(player, undefined, 'b', 'Ben', true);
  const renamed = recordPerformance({ ...player, career: initial.career }, initial.opponents, 'b', 'Bình', false);
  assert.equal(renamed.career.partial, true);
  assert.deepEqual(renamed.opponents, [{ id: 'b', name: 'Bình', wins: 1, losses: 1 }]);
  assert.equal(initial.opponents[0].losses, 0);
  const tied = addResult(addResult(renamed.opponents, 'a', 'An', true), 'a', 'An', false);
  assert.equal(summarizeCareer(tied).mostPlayed?.id, 'a');
  const newcomer = { ...player, totalMatches: 0, lastSeasonRank: 0 };
  assert.equal(recordPerformance(newcomer, undefined, 'b', 'Ben', true).career.partial, false);
});

test('counts each best-of-three score from the profile perspective, independent of legacy score order', () => {
  const first = addResult([], 'b', 'Ben', true, { winnerScore: 0, loserScore: 2 });
  let rows = first;
  for (const [won, winnerScore, loserScore] of [
    [true, 2, 0], [true, 2, 1], [false, 1, 2], [false, 2, 0], [false, 2, 0], [false, 0, 2],
    [true, 1, 0], [false, 2, 2], [false, 3, 0],
  ] as const) {
    rows = addResult(rows, 'b', 'Ben', won, { winnerScore, loserScore });
  }
  const scores = { '2-0': 2, '2-1': 1, '1-2': 1, '0-2': 3 };
  assert.deepEqual(rows[0], { id: 'b', name: 'Ben', wins: 4, losses: 6, scores });
  assert.equal(first[0].scores?.['2-0'], 1);
  const privateScores = { ...scores, elo: 1700 };
  const summary = summarizeCareer([{ ...rows[0], scores: privateScores }]);
  assert.deepEqual(summary.matchups, rows);
  assert.doesNotMatch(JSON.stringify(summary), /"elo"/i);
  assert.equal(summary.mostPlayed?.scores, undefined);
});
