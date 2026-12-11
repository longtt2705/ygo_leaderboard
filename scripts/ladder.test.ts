import assert from 'node:assert/strict';
import test from 'node:test';
import { doc, getDoc, setDoc, terminate } from 'firebase/firestore';
import { PlayerTier as T, type Player } from '../src/types';
import { connectLadderEmulator } from './ladderEmulator';
import {
  applyMatchPoints, DECAY_INTERVAL_MS, effectiveLadder, fromElo,
  ladderScore, matchLadderChange, nextDecayAt, rankPlayers,
} from '../src/lib/ladder';

const pos = (tier: T, lp: number) => ({ tier, lp });
const start = Date.UTC(2026, 11, 11);
const at = (intervals: number) => start + intervals * DECAY_INTERVAL_MS;

function player(id: string, tier: T, lp: number): Player {
  return { id, name: id, ...pos(tier, lp), ladderVersion: 1, lastRankedAt: start, avatar: '', rank: 0,
    totalMatches: 5, wins: 3, losses: 2, winRate: 60, streak: 1, locals: [], decks: [], recentMatches: [] };
}

test('conversion keeps the displayed tier, scales the old intervals and uses a shared high-tier pool', () => {
  assert.deepEqual(fromElo(-5), pos(T.WOOD, 0));
  assert.deepEqual(fromElo(400), pos(T.WOOD, 50));
  assert.deepEqual(fromElo(999), pos(T.IRON, 99));
  assert.deepEqual(fromElo(1662), pos(T.PLATINUM, 62));
  assert.deepEqual(fromElo(1999), pos(T.DIAMOND, 99));
  assert.deepEqual(fromElo(2000), pos(T.MASTER, 0));
  assert.deepEqual(fromElo(2305), pos(T.GRANDMASTER, 305));
  assert.deepEqual(fromElo(3000), pos(T.CHALLENGER, 1000));
  assert.deepEqual(fromElo(1550, T.SILVER), pos(T.SILVER, 99));
});

test('ranked wins promote at 100 with overflow, losses stop at zero before demotion', () => {
  assert.deepEqual(applyMatchPoints(pos(T.SILVER, 80), 20), pos(T.GOLD, 0));
  assert.deepEqual(applyMatchPoints(pos(T.SILVER, 90), 20), pos(T.GOLD, 10));
  const protectedLoss = applyMatchPoints(pos(T.GOLD, 10), -24);
  assert.deepEqual(protectedLoss, pos(T.GOLD, 0));
  assert.deepEqual(applyMatchPoints(protectedLoss, -24), pos(T.SILVER, 76));
  assert.deepEqual(applyMatchPoints(protectedLoss, -100), pos(T.SILVER, 0));
  assert.deepEqual(applyMatchPoints(pos(T.WOOD, 0), -24), pos(T.WOOD, 0));
});

test('high-tier LP crosses shared-pool titles in either direction', () => {
  assert.deepEqual(applyMatchPoints(pos(T.DIAMOND, 90), 21), pos(T.MASTER, 11));
  assert.deepEqual(applyMatchPoints(pos(T.MASTER, 0), -12), pos(T.DIAMOND, 88));
  assert.deepEqual(applyMatchPoints(pos(T.MASTER, 190), 10), pos(T.GRANDMASTER, 200));
  assert.deepEqual(applyMatchPoints(pos(T.GRANDMASTER, 200), -18), pos(T.MASTER, 182));
  assert.deepEqual(applyMatchPoints(pos(T.GRANDMASTER, 391), 16), pos(T.CHALLENGER, 407));
  assert.deepEqual(applyMatchPoints(pos(T.CHALLENGER, 400), -20), pos(T.GRANDMASTER, 380));
  assert.deepEqual(applyMatchPoints(pos(T.CHALLENGER, 5000), 13), pos(T.CHALLENGER, 5013));
  assert.equal(ladderScore(pos(T.MASTER, 10)) - ladderScore(pos(T.DIAMOND, 95)), 15);
});

test('decay uses full 14-day intervals and carries the within-tier progress down to Wood', () => {
  const gold = player('a', T.GOLD, 42);
  assert.deepEqual(effectiveLadder(gold, at(1) - 1), pos(T.GOLD, 42));
  assert.deepEqual(effectiveLadder(gold, at(1)), pos(T.SILVER, 42));
  assert.deepEqual(effectiveLadder(gold, at(2)), pos(T.BRONZE, 42));
  assert.deepEqual(effectiveLadder(gold, at(100)), pos(T.WOOD, 42));
  assert.equal(nextDecayAt(gold, at(1) - 1), at(1));
  assert.equal(nextDecayAt(gold, at(1)), at(2));
  assert.equal(nextDecayAt(gold, at(4)), null);
  const challenger = player('b', T.CHALLENGER, 830);
  assert.deepEqual(effectiveLadder(challenger, at(1)), pos(T.GRANDMASTER, 399));
  assert.deepEqual(effectiveLadder(challenger, at(2)), pos(T.MASTER, 199));
  assert.deepEqual(effectiveLadder(challenger, at(3)), pos(T.DIAMOND, 99));
});

test('placement and a return from inactivity resolve against the correct starting points', () => {
  const returning = player('b', T.GOLD, 42);
  const placing = { ...returning, totalMatches: 3 };
  assert.equal(nextDecayAt(placing, at(10)), null);
  assert.deepEqual(matchLadderChange(placing, 1600, 50, at(10)), { before: null, after: null });
  assert.deepEqual(matchLadderChange({ ...placing, totalMatches: 4 }, 1610, 50, at(10)),
    { before: null, after: pos(T.PLATINUM, 10) });
  assert.deepEqual(matchLadderChange(returning, 1600, 21, at(1)),
    { before: pos(T.SILVER, 42), after: pos(T.SILVER, 63) });
});

test('standings sort effective positions, preserving migration tie order, without mutating players', () => {
  const inactive = player('a', T.GOLD, 88);
  const stable = { ...player('b', T.SILVER, 88), lastRankedAt: at(1), migrationRank: 3 };
  const placing = { ...player('new', T.CHALLENGER, 3000), totalMatches: 4 };
  const players = [inactive, placing, stable];
  assert.deepEqual(rankPlayers(players, at(1)).map(p => [p.id, p.rank, p.tier]),
    [['b', 1, T.SILVER], ['a', 2, T.SILVER], ['new', 0, T.CHALLENGER]]);
  assert.equal(inactive.tier, T.GOLD);
  assert.equal(inactive.rank, 0);
});

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
test('a single transaction settles decay, placement and bonuses once across concurrent retries', { skip: !emulator }, async t => {
  const db = await connectLadderEmulator(emulator!);
  t.after(() => terminate(db));
  const { recordRankedMatch } = await import('../src/lib/recordRankedMatch');
  const { getAllPlayers } = await import('../src/lib/firebaseService');
  const returning = doc(db, 'players', 'returning');
  const rookie = doc(db, 'players', 'rookie');
  const returningRating = doc(db, 'playerRatings', returning.id);
  const rookieRating = doc(db, 'playerRatings', rookie.id);
  const then = Date.now() - 2 * DECAY_INTERVAL_MS - 60_000;
  await Promise.all([
    setDoc(returning, { ...player(returning.id, T.DIAMOND, 70), mainDeck: 'Drytron', lastRankedAt: then, streak: 2 }),
    setDoc(rookie, { ...player(rookie.id, T.SILVER, 0), mainDeck: 'Drytron', totalMatches: 4, wins: 2 }),
    setDoc(returningRating, { elo: 1500, peakElo: 1600 }),
    setDoc(rookieRating, { elo: 1500, peakElo: 1500 }),
  ]);
  const [leader] = await getAllPlayers();
  assert.equal(leader.tier, T.PLATINUM);
  assert.equal(leader.lp, 70);
  assert.equal((await getDoc(returningRating)).get('elo'), 1500);

  const id = 'returning-wins';
  const game = { player1Id: rookie.id, player2Id: returning.id, winnerId: returning.id,
    player1Deck: 'Drytron', player2Deck: 'Drytron', winnerScore: 2, loserScore: 0 };
  await Promise.all([recordRankedMatch(id, game), recordRankedMatch(id, game)]);
  await assert.rejects(recordRankedMatch(id, { ...game, loserScore: 1 }), /already recorded/);
  const [winner, loser, winnerRating, loserRating, match, rating] = await Promise.all([
    getDoc(returning), getDoc(rookie), getDoc(returningRating), getDoc(rookieRating),
    getDoc(doc(db, 'matches', id)), getDoc(doc(db, 'matchRatings', id)),
  ]);
  assert.deepEqual([winner.get('tier'), winner.get('lp'), winner.get('totalMatches'), winnerRating.get('elo')],
    [T.EMERALD, 0, 6, 1530]);
  assert.deepEqual([loser.get('tier'), loser.get('lp'), loser.get('totalMatches'), loserRating.get('elo')],
    [T.GOLD, 30, 5, 1460]);
  assert.equal(winnerRating.get('peakElo'), 1600);
  assert.equal(rating.get('dominantWinBonus'), 6);
  assert.equal(rating.get('streakBonus'), 4);
  assert.deepEqual([rating.get('player1EloChange'), rating.get('player2EloChange')], [-40, 30]);
  assert.deepEqual(match.get('player1Ladder'), { before: null, after: pos(T.GOLD, 30) });
  assert.deepEqual(match.get('player2Ladder'), { before: pos(T.PLATINUM, 70), after: pos(T.EMERALD, 0) });
  assert.equal(typeof winner.get('lastRankedAt'), 'number');
  assert.equal(winner.get('lastRankedAt'), loser.get('lastRankedAt'));
  assert.doesNotMatch(JSON.stringify([winner.data(), loser.data(), match.data()]), /elo|bonus/i);
});
