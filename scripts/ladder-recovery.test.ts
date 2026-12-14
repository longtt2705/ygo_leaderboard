import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { doc, getDoc, setDoc, terminate, type Firestore } from 'firebase/firestore';
import { DECAY_INTERVAL_MS } from '../src/lib/ladder';
import { matchHistoryPoints } from '../src/lib/matchHistoryPoints';
import { PlayerTier as T, type Match } from '../src/types';
import { connectLadderEmulator } from './ladderEmulator';

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const profile = {
  ladderVersion: 1, lp: 50, mainDeck: 'Drytron', decks: [], wins: 15, losses: 15, totalMatches: 30, streak: 0,
};
let db: Firestore;
before(async () => {
  if (emulator) db = await connectLadderEmulator(emulator);
});
after(async () => {
  if (db) await terminate(db);
});

test('three wins restore Bronze to Gold without changing private Elo gains or counting retries', { skip: !emulator }, async () => {
  const { recordRankedMatch } = await import('../src/lib/recordRankedMatch');
  const winner = doc(db, 'players/returning');
  const loser = doc(db, 'players/opponent');
  const rating = doc(db, 'playerRatings/returning');
  await Promise.all([
    setDoc(winner, { ...profile, name: 'Returning', tier: T.SILVER, lastRankedAt: Date.now() - DECAY_INTERVAL_MS }),
    setDoc(loser, { ...profile, name: 'Opponent', tier: T.BRONZE }),
    setDoc(rating, { elo: 1400, peakElo: 1400 }),
    setDoc(doc(db, 'playerRatings/opponent'), { elo: 1100, peakElo: 1100 }),
  ]);
  const game = { player1Id: winner.id, player2Id: loser.id, winnerId: winner.id,
    player1Deck: 'Drytron', player2Deck: 'Drytron', winnerScore: 2, loserScore: 1 };
  const wins = [
    [T.SILVER, 4, 1405, 5, 2, '+54 LP', { base: 5, catchUpBonus: 49 }],
    [T.SILVER, 56, 1412, 7, 1, '+52 LP', { base: 5, streakBonus: 2, catchUpBonus: 45 }],
    [T.GOLD, 0, 1419, 7, undefined, '+44 LP', { base: 4, streakBonus: 3, catchUpBonus: 37 }],
    [T.GOLD, 9, 1428, 9, undefined, '+9 LP', { base: 4, streakBonus: 5 }],
  ] as const;
  for (const [index, [tier, lp, elo, gain, pending, label, breakdown]] of wins.entries()) {
    const id = 'win-' + index;
    await recordRankedMatch(id, game);
    await recordRankedMatch(id, game);
    const [player, privateRating, match, matchRating] = await Promise.all([
      getDoc(winner), getDoc(rating), getDoc(doc(db, 'matches', id)), getDoc(doc(db, 'matchRatings', id)),
    ]);
    assert.deepEqual([player.get('tier'), player.get('lp'), player.get('wins')], [tier, lp, 16 + index]);
    assert.deepEqual([privateRating.get('elo'), privateRating.get('peakElo'), privateRating.get('catchUpWinsLeft')],
      [elo, elo, pending]);
    assert.equal(matchRating.get('eloChange'), gain);
    assert.deepEqual(match.get('player1Ladder.breakdown'), breakdown);
    assert.equal(matchHistoryPoints(match.data() as Match, winner.id)?.label, label);
    assert.doesNotMatch(JSON.stringify([player.data(), match.data()]), /elo|catchUpWinsLeft/i);
  }
});

test('comeback losses cap public LP using the pre-match tier gap while private Elo drops a tier', { skip: !emulator }, async () => {
  const { recordRankedMatch } = await import('../src/lib/recordRankedMatch');
  for (const [intervals, tier, start, lp, label, breakdown] of [
    [0, T.GOLD, 50, 23, '-27 LP', { base: -27 }],
    [1, T.SILVER, 50, 45, '-5 LP', { base: -27, lossProtection: 22 }],
    [2, T.BRONZE, 50, 49, '-1 LP', { base: -27, lossProtection: 26 }],
    [3, T.IRON, 50, 50, '0 LP', { base: -27, lossProtection: 27 }],
    [1, T.SILVER, 2, 0, '-2 LP', { base: -27, lossProtection: 25 }],
  ] as const) {
    const id = 'loss-' + intervals + '-' + start;
    const loser = doc(db, 'players', id);
    const winner = doc(db, 'players', 'opponent-' + id);
    const rating = doc(db, 'playerRatings', loser.id);
    await Promise.all([
      setDoc(loser, { ...profile, name: 'Returning', tier: T.GOLD, lp: start, lastRankedAt: Date.now() - intervals * DECAY_INTERVAL_MS }),
      setDoc(winner, { ...profile, name: 'Opponent', tier: T.BRONZE }),
      setDoc(rating, { elo: 1400, peakElo: 1400 }),
      setDoc(doc(db, 'playerRatings', winner.id), { elo: 1100, peakElo: 1100 }),
    ]);
    await recordRankedMatch(id, { player1Id: loser.id, player2Id: winner.id, winnerId: winner.id,
      player1Deck: 'Drytron', player2Deck: 'Drytron', winnerScore: 2, loserScore: 0 });
    const [player, privateRating, match, matchRating] = await Promise.all([
      getDoc(loser), getDoc(rating), getDoc(doc(db, 'matches', id)), getDoc(doc(db, 'matchRatings', id)),
    ]);
    assert.deepEqual([player.get('tier'), player.get('lp'), player.get('losses')], [tier, lp, 16]);
    assert.deepEqual([privateRating.get('elo'), privateRating.get('peakElo')], [1373, 1400]);
    assert.equal(matchRating.get('player1EloChange'), -27);
    assert.deepEqual(match.get('player1Ladder'), { before: { tier, lp: start }, after: { tier, lp }, breakdown });
    assert.deepEqual(match.get('player2Ladder.breakdown'), { base: 27, dominantWinBonus: 5 });
    assert.equal(matchHistoryPoints(match.data() as Match, loser.id)?.label, label);
    assert.doesNotMatch(JSON.stringify([player.data(), match.data()]), /elo|catchUpWinsLeft/i);
  }
});
