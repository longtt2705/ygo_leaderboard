import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { withLpBreakdown } from '../src/lib/lpBreakdown';
import { calculateElo } from '../src/lib/utils';
import { PlayerTier as T } from '../src/types';
import { backfillLpBreakdowns } from './backfill-lp-breakdowns';

const before = { tier: T.MASTER, lp: 198 };
const after = { tier: T.GRANDMASTER, lp: 201 };

test('the public base accounts for the minimum gain and excludes private fields', () => {
  const points = calculateElo(2900, 800, 16, 2, 0, 0, 0, 0, 50, 50);
  assert.equal(points.eloChange, 3);
  assert.deepEqual(withLpBreakdown({ before, after }, points.eloChange, points),
    { before, after, breakdown: { base: 1, dominantWinBonus: 2 } });
  const plain = calculateElo(2900, 800, 16, 2, 1, 0, 0, 0, 50, 50);
  assert.deepEqual(withLpBreakdown({ before, after }, plain.eloChange, plain).breakdown, { base: 3 });
});

test('missing, invalid or contradictory awards never create a breakdown', () => {
  const bonuses = { dominantWinBonus: 0, streakBonus: 0, bountyBonus: 0 };
  const ladder = { before, after };
  for (const win of [{}, { ...bonuses, bountyBonus: 4 }, { ...bonuses, streakBonus: -1 },
    { ...bonuses, dominantWinBonus: 1.5 }]) {
    assert.equal(withLpBreakdown(ladder, 3, win), ladder);
  }
  assert.equal(withLpBreakdown(ladder, 4, bonuses), ladder);
  assert.equal(withLpBreakdown(ladder, -3), ladder);
  assert.equal(withLpBreakdown({ before: null, after }, 3, bonuses).breakdown, undefined);
});

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
test('backfill previews changes, fills both seats and preserves existing and unavailable history', { skip: !emulator }, async t => {
  assert.match(emulator!, /^127\.0\.0\.1:\d+$/);
  const app = initializeApp({ projectId: 'demo-breakdown-' + Date.now() });
  t.after(() => deleteApp(app));
  const db = getFirestore(app);
  const match = { ladderVersion: 1, matchType: 'ranked', player1Id: 'a', player2Id: 'b', winnerId: 'b' };
  const ranked = { ...match,
    player1Ladder: { before, after: { tier: T.MASTER, lp: 193 } },
    player2Ladder: { before, after: { tier: T.GRANDMASTER, lp: 230 } },
  };
  const privateData = { winnerElo: 2220, loserElo: 2200, player1EloChange: -12, player2EloChange: 28,
    dominantWinBonus: 5, streakBonus: 2, bountyBonus: 9, other: { elo: 2345 } };
  const saved = db.doc('matches/played');
  const rating = db.doc('matchRatings/played');
  await Promise.all([
    saved.set(ranked), rating.set(privateData), db.doc('matches/legacy').set(match),
    db.doc('matches/missing').set(ranked),
    db.doc('matches/placement').set({ ...match, player1Ladder: { before: null, after },
      player2Ladder: { before, after, breakdown: { base: 3 } } }),
  ]);
  const expected = { matches: 1, breakdowns: 2, skippedSeats: 2 };
  assert.deepEqual(await backfillLpBreakdowns(db), expected);
  assert.deepEqual((await saved.get()).data(), ranked);
  assert.deepEqual(await backfillLpBreakdowns(db, true), expected);
  assert.deepEqual((await saved.get()).data(), {
    ...ranked,
    player1Ladder: { ...ranked.player1Ladder, breakdown: { base: -12, lossProtection: 7 } },
    player2Ladder: { ...ranked.player2Ladder, breakdown: {
      base: 12, dominantWinBonus: 5, streakBonus: 2, bountyBonus: 9, catchUpBonus: 4,
    } },
  });
  assert.deepEqual((await rating.get()).data(), privateData);
  assert.deepEqual((await db.doc('matches/legacy').get()).data(), match);
  assert.deepEqual((await db.doc('matches/missing').get()).data(), ranked);
  assert.deepEqual(await backfillLpBreakdowns(db, true), { matches: 0, breakdowns: 0, skippedSeats: 2 });
});
