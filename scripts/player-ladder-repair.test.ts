import assert from 'node:assert/strict';
import test from 'node:test';
import { doc, getDoc, setDoc, terminate, Timestamp } from 'firebase/firestore';
import { connectLadderEmulator } from './ladderEmulator';
import type { Player } from '../src/types';

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
test('manual Elo edits preserve LP and sync initializes the ladder when a repaired player finishes placement', { skip: !emulator }, async t => {
  const db = await connectLadderEmulator(emulator!);
  t.after(() => terminate(db));
  const { getPlayer, getPlayerRating, syncPlayerStats } = await import('../src/lib/firebaseService');
  const { saveAdminPlayer, PlayerEditConflict } = await import('../src/lib/saveAdminPlayer');
  const settings = { name: 'A', avatar: '', backgroundImageUrl: '', wins: 4, losses: 1, locals: [],
    decks: [{ archetypeId: 'hero', archetypeName: 'Hero', isMain: true }] };
  const ref = doc(db, 'players/a');
  const lastRankedAt = Date.now() - 15 * 86400000;
  await setDoc(ref, { ...settings, ladderVersion: 1, lastRankedAt, mainDeck: 'Hero', totalMatches: 5, winRate: 80,
    rank: 1, recentMatches: [], streak: 0, tier: 'diamond', lp: 26 });
  await setDoc(doc(db, 'playerRatings/a'), { elo: 1850, peakElo: 1900, catchUpWinsLeft: 1 });
  const player = await getPlayer('a') as Player;
  assert.equal(player.tier, 'emerald');
  assert.equal(await saveAdminPlayer(player, { ...settings, elo: 1718 }, 1850), false);
  await assert.rejects(saveAdminPlayer(player, { ...settings, elo: 1732 }, 1850), PlayerEditConflict);
  assert.deepEqual(await getPlayerRating('a'), { elo: 1718, peakElo: 1900 });
  const stored = (await getDoc(ref)).data()!;
  assert.deepEqual([stored.tier, stored.lp, stored.lastRankedAt], ['diamond', 26, lastRankedAt]);

  const newcomer = doc(db, 'players/b');
  await setDoc(newcomer, { ...stored, name: 'B', wins: 0, losses: 0, totalMatches: 0, rank: 0, streak: 0,
    tier: 'silver', lp: 0 });
  for (let index = 0; index < 6; index++) {
    const position = { tier: 'bronze', lp: 36 };
    await setDoc(doc(db, 'matches', String(index)), { player1Id: 'a', player2Id: 'b', winnerId: 'a',
      ladderVersion: 1, matchType: index === 5 ? 'casual' : 'ranked', date: Timestamp.fromMillis(lastRankedAt + index),
      ...(index === 4 ? { player2Ladder: { before: null, after: position } } : {}),
    });
  }
  await syncPlayerStats();
  const repaired = (await getDoc(newcomer)).data()!;
  assert.deepEqual([repaired.tier, repaired.lp, repaired.totalMatches, repaired.lastRankedAt], ['bronze', 36, 5, lastRankedAt + 4]);
  assert.deepEqual(await getPlayerRating('b'), { elo: 1200, peakElo: 1200 });
  assert.equal((await getPlayer('b'))?.tier, 'iron');
  await syncPlayerStats();
  assert.deepEqual((await getDoc(newcomer)).data(), repaired);
});
