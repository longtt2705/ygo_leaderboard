import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { summarizeCareer } from '../src/lib/playerPerformance';
import { backfillPlayerPerformance } from './backfill-player-performance';

const emulator = process.env.FIRESTORE_EMULATOR_HOST;

test('legacy matchup import requires matching counters and preserves more complete archives',
  { skip: !emulator }, async t => {
    assert.match(emulator!, /^127\.0\.0\.1:\d+$/);
    const app = initializeApp({ projectId: 'demo-legacy-' + Date.now() });
    t.after(() => deleteApp(app));
    const db = getFirestore(app);
    const opponent = { id: 'b', name: 'Binh', wins: 2, losses: 1 };
    const complete = summarizeCareer([opponent]);
    const legacy = { ...complete };
    delete legacy.matchups;
    const base = { ladderVersion: 1, wins: 2, losses: 1 };
    const standing = { rank: 1, tier: 'gold', lp: 45, wins: 2, losses: 1 };
    const archive = { id: 'old', number: 1, name: 'Season 1', ...standing, headToHead: complete };
    const privateData = { elo: 1300, seasonOpponents: [{ ...opponent, elo: 1320 }] };
    const seed = db.batch();
    seed.set(db.doc('snapshots/old'), { ladderVersion: 1, name: 'Season 1', startDate: 10, endDate: 20,
      players: [{ id: 'a', ...standing }] });
    seed.set(db.doc('players/a'), { ...base, seasonStats: legacy, seasonHistory: [archive] });
    seed.set(db.doc('players/absent'), base);
    seed.set(db.doc('players/wrong-total'), { ...base, losses: 5 });
    const conflict = { ...legacy, mostPlayed: { ...opponent, id: 'other' } };
    seed.set(db.doc('players/conflict'), { ...base, seasonStats: conflict });
    for (const id of ['a', 'absent', 'wrong-total', 'conflict']) {
      seed.set(db.doc('playerRatings/' + id), privateData);
    }
    await seed.commit();

    const result = await backfillPlayerPerformance(db, true, ['old']);
    assert.equal(result.unknownSeasonStart, true);
    assert.equal(result.ratings, 0);
    const player = (await db.doc('players/a').get()).data()!;
    assert.deepEqual(player.seasonStats.matchups, [opponent]);
    assert.deepEqual(player.seasonHistory, [archive]);
    assert.deepEqual((await db.doc('playerRatings/a').get()).data(), privateData);
    assert.deepEqual((await db.doc('players/absent').get()).get('seasonStats'), complete);
    assert.equal((await db.doc('players/wrong-total').get()).get('seasonStats'), undefined);
    assert.deepEqual((await db.doc('players/conflict').get()).get('seasonStats'), conflict);
    assert.equal((await backfillPlayerPerformance(db, true, ['old'])).players, 0);
  });
