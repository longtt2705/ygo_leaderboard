import assert from 'node:assert/strict';
import test from 'node:test';
import { doc, getDoc, setDoc, terminate } from 'firebase/firestore';
import { DECAY_INTERVAL_MS } from '../src/lib/ladder';
import { matchHistoryPoints } from '../src/lib/matchHistoryPoints';
import { PlayerTier as T, type Match } from '../src/types';
import { connectLadderEmulator } from './ladderEmulator';

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
test('three wins restore Bronze to Gold without changing private Elo gains or counting retries', { skip: !emulator }, async t => {
  const db = await connectLadderEmulator(emulator!);
  t.after(() => terminate(db));
  const { recordRankedMatch } = await import('../src/lib/recordRankedMatch');
  const winner = doc(db, 'players/returning');
  const loser = doc(db, 'players/opponent');
  const rating = doc(db, 'playerRatings/returning');
  const profile = {
    ladderVersion: 1, lp: 50, mainDeck: 'Drytron', decks: [], wins: 15, losses: 15, totalMatches: 30, streak: 0,
  };
  await Promise.all([
    setDoc(winner, { ...profile, name: 'Returning', tier: T.SILVER, lastRankedAt: Date.now() - DECAY_INTERVAL_MS }),
    setDoc(loser, { ...profile, name: 'Opponent', tier: T.BRONZE }),
    setDoc(rating, { elo: 1400, peakElo: 1400 }),
    setDoc(doc(db, 'playerRatings/opponent'), { elo: 1100, peakElo: 1100 }),
  ]);
  const game = { player1Id: winner.id, player2Id: loser.id, winnerId: winner.id,
    player1Deck: 'Drytron', player2Deck: 'Drytron', winnerScore: 2, loserScore: 1 };
  const wins = [
    [T.SILVER, 4, 1405, 5, 2, '+54 LP'],
    [T.SILVER, 56, 1412, 7, 1, '+52 LP'],
    [T.GOLD, 0, 1419, 7, undefined, '+44 LP'],
    [T.GOLD, 9, 1428, 9, undefined, '+9 LP'],
  ] as const;
  for (const [index, [tier, lp, elo, gain, pending, label]] of wins.entries()) {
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
    assert.equal(matchHistoryPoints(match.data() as Match, winner.id)?.label, label);
    assert.doesNotMatch(JSON.stringify([player.data(), match.data()]), /elo|bonus|catchUp/i);
  }
});
