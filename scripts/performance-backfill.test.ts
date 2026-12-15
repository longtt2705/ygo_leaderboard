import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { summarizeCareer } from '../src/lib/playerPerformance';
import { backfillPlayerPerformance } from './backfill-player-performance';

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
test('performance backfill imports only selected finishes and rebuilds both seats once', { skip: !emulator }, async t => {
  assert.match(emulator!, /^127\.0\.0\.1:\d+$/);
  const app = initializeApp({ projectId: 'demo-career-' + Date.now() });
  t.after(() => deleteApp(app));
  const db = getFirestore(app);
  const standing = { rank: 2, tier: 'gold', lp: 30, wins: 1, losses: 0 };
  const saved = { ...standing, name: 'Season 3', id: 'no-snapshot', number: 3,
    headToHead: summarizeCareer([{ id: 'b', name: 'Binh', wins: 1, losses: 0 }]) };
  const earlier = { id: 'legacy-rank', name: 'Earlier season', rank: 2, tier: 'gold' };
  const player = { ladderVersion: 1, name: 'An', wins: 0, losses: 1, seasonHistory: [earlier, saved] };
  const rating = { elo: 1250, peakElo: 1500, catchUpWinsLeft: 1 };
  const match = { ladderVersion: 1, player1Id: 'a', player1Name: 'Old name', player2Id: 'b', winnerId: 'b' };
  const snapshot = { ladderVersion: 1, players: [{ ...standing, id: 'a', decks: [], elo: 1234 }] };
  const seed = db.batch();
  seed.set(db.doc('players/a'), player);
  seed.set(db.doc('players/b'), { ladderVersion: 1, name: 'Binh', wins: 1, losses: 0 });
  seed.set(db.doc('players/new'), { ladderVersion: 1, name: 'Newcomer' });
  seed.set(db.doc('players/missing'), { ladderVersion: 1, name: 'No rating' });
  seed.set(db.doc('playerRatings/a'), rating);
  seed.set(db.doc('playerRatings/b'), rating);
  seed.set(db.doc('settings/currentSeason'), { number: 4, startedAt: new Date('2026-12-01') });
  seed.set(db.doc('snapshots/autumn'), { ...snapshot, name: 'January', startDate: '2026-01-01', endDate: '2026-02-01',
    players: [{ ...snapshot.players[0], rank: 4 }] });
  seed.set(db.doc('snapshots/backup'), { ...snapshot, name: 'Manual backup' });
  seed.set(db.doc('snapshots/winter'), { ...snapshot, name: 'February', startDate: '2026-02-01', endDate: '2026-04-01' });
  // Legacy scores were sometimes stored in seat order. B won 2–1 from the second seat.
  seed.set(db.doc('matches/legacy'), { ...match, winnerScore: 1, loserScore: 2, createdAt: new Date('2026-12-01') });
  seed.set(db.doc('matches/game'), { ...match, matchType: 'ranked', winnerId: 'a',
    winnerScore: 2, loserScore: 0, date: Date.parse('2026-05-01') });
  // A one-off opponent who will not qualify for any of the three highlights.
  seed.set(db.doc('matches/guest'), { ...match, player2Id: 'guest', player2Name: 'Guest', winnerId: 'a',
    winnerScore: 1, loserScore: 0, date: '2025-12-01' });
  seed.set(db.doc('matches/friendly'), { ...match, matchType: 'casual' });
  seed.set(db.doc('matches/invalid'), { ...match, winnerId: 'x' });
  seed.set(db.doc('matches/self'), { ...match, player1Id: 'b' });
  seed.set(db.doc('matches/unpublished'), { ...match, ladderVersion: 0 });
  seed.set(db.doc('matches/missing'), { ...match, player1Id: 'missing' });
  for (const [id, player2Name, date] of [['early', 'Old', '2026-01-01'], ['late', 'Retired', '2026-02-01T07:00:00+07:00']]) {
    seed.set(db.doc('matches/' + id), { ...match, player2Id: 'retired', player2Name, winnerId: 'a',
      winnerScore: 2, loserScore: id === 'early' ? 0 : 1, date });
  }
  await seed.commit();

  const ids = ['autumn', 'winter'];
  const preview = { matches: 6, players: 2, ratings: 2, finishes: 2, missingRatings: 1, unknownSeasonStart: false };
  assert.deepEqual(await backfillPlayerPerformance(db), { ...preview, finishes: 0 });
  assert.deepEqual(await backfillPlayerPerformance(db, false, ids), preview);
  await assert.rejects(backfillPlayerPerformance(db, true, ['unknown']), /unpublished/);
  await assert.rejects(backfillPlayerPerformance(db, true, ['winter', 'autumn']), /oldest first/);
  assert.deepEqual((await db.doc('players/a').get()).data(), player);
  assert.deepEqual((await db.doc('playerRatings/a').get()).data(), rating);

  assert.deepEqual(await backfillPlayerPerformance(db, true, ['autumn']), { ...preview, finishes: 1 });
  assert.deepEqual((await db.doc('players/a').get()).get('seasonHistory')[1], earlier);
  // A previous import may already have a rank, but no number or head-to-head data.
  await db.doc('players/a').update({ seasonHistory: [{ ...standing, id: 'autumn', rank: 4, name: 'January' }, earlier, saved] });
  assert.deepEqual(await backfillPlayerPerformance(db, true, ids), { ...preview, players: 1, ratings: 0, finishes: 1 });
  const a = (await db.doc('players/a').get()).data()!;
  const retired = { id: 'retired', name: 'Retired', wins: 2, losses: 0 };
  const early = { ...retired, name: 'Old', wins: 1, scores: { '2-0': 1, '2-1': 0, '1-2': 0, '0-2': 0 } };
  const late = { ...retired, wins: 1, scores: { '2-0': 0, '2-1': 1, '1-2': 0, '0-2': 0 } };
  assert.deepEqual(a.seasonHistory, [
    { ...standing, id: 'autumn', name: 'Season 1', number: 1, rank: 4,
      headToHead: summarizeCareer([early]) },
    { ...standing, id: 'winter', name: 'Season 2', number: 2, headToHead: summarizeCareer([late]) },
    saved,
  ]);
  const current = { id: 'b', name: 'Binh', wins: 0, losses: 1,
    scores: { '2-0': 0, '2-1': 0, '1-2': 1, '0-2': 0 } };
  const guest = { id: 'guest', name: 'Guest', wins: 1, losses: 0 };
  const matchups = [{ ...current, wins: 1, scores: { ...current.scores, '2-0': 1 } }, guest,
    { ...retired, scores: { '2-0': 1, '2-1': 1, '1-2': 0, '0-2': 0 } }];
  assert.deepEqual(a.seasonStats, summarizeCareer([current]));
  assert.deepEqual(a.seasonStats.matchups, [current]);
  assert.deepEqual(a.seasonHistory.map(({ headToHead }) => headToHead.matchups), [
    [early], [late], [{ id: 'b', name: 'Binh', wins: 1, losses: 0 }],
  ]);
  assert.deepEqual(a.career.matchups, matchups);
  assert.deepEqual([a.career.wins, a.career.losses, a.career.partial, a.career.favourite], [4, 1, false, retired]);
  assert.doesNotMatch(JSON.stringify(a), /elo|catchUpWinsLeft|opponents/i);
  assert.deepEqual((await db.doc('playerRatings/a').get()).data(), {
    ...rating, opponents: matchups, seasonOpponents: [current],
  });
  const b = (await db.doc('players/b').get()).data()!;
  const againstAn = { id: 'a', name: 'An', wins: 1, losses: 1 };
  assert.deepEqual(b.career.mostPlayed, againstAn);
  assert.deepEqual(b.career.matchups, [
    { ...againstAn, scores: { '2-0': 0, '2-1': 1, '1-2': 0, '0-2': 1 } },
    { id: 'missing', name: 'No rating', wins: 1, losses: 0 },
  ]);
  assert.deepEqual(b.seasonStats.matchups, [
    { ...againstAn, losses: 0, scores: { '2-0': 0, '2-1': 1, '1-2': 0, '0-2': 0 } },
  ]);
  const bRating = await db.doc('playerRatings/b').get();
  assert.deepEqual(bRating.get('opponents'), b.career.matchups);
  assert.deepEqual(bRating.get('seasonOpponents'), b.seasonStats.matchups);
  for (const id of ['new', 'missing']) {
    assert.equal((await db.doc('playerRatings/' + id).get()).exists, false);
    assert.equal((await db.doc('players/' + id).get()).get('career'), undefined);
  }
  assert.deepEqual(await backfillPlayerPerformance(db, true, ids), { ...preview, players: 0, ratings: 0, finishes: 0 });
  assert.deepEqual(await backfillPlayerPerformance(db, true), { ...preview, players: 0, ratings: 0, finishes: 0 });
});

test('ambiguous seasons preserve tracked results and never double-count overlaps', { skip: !emulator }, async t => {
  assert.match(emulator!, /^127\.0\.0\.1:\d+$/);
  const app = initializeApp({ projectId: 'demo-overlap-' + Date.now() });
  t.after(() => deleteApp(app));
  const db = getFirestore(app);
  const seed = db.batch();
  const player = db.doc('players/a');
  const rating = db.doc('playerRatings/a');
  const match = { ladderVersion: 1, player1Id: 'a', player2Id: 'b', player2Name: 'Bee', winnerId: 'a' };
  const archived = { ladderVersion: 1, players: [{ id: 'a', wins: 1, losses: 0, rank: 1, lp: 42, tier: 'gold' }] };
  const current = [{ id: 'b', name: 'Bee', wins: 1, losses: 0 }];
  seed.set(player, { ladderVersion: 1, name: 'An', wins: 1, losses: 0 });
  seed.set(rating, { elo: 1400 });
  seed.set(db.doc('matches/single'), { ...match, date: 500 });
  await seed.commit();
  assert.equal((await backfillPlayerPerformance(db, true)).unknownSeasonStart, false);
  assert.deepEqual((await player.get()).get('seasonStats'), summarizeCareer(current));

  await db.doc('settings/currentSeason').set({ number: 8 });
  await db.doc('snapshots/s6').set({ ...archived, number: 6, name: 'September', startDate: 1, endDate: 250 });
  await db.doc('snapshots/s7').set({ ...archived, players: [{ ...archived.players[0], wins: 2 }],
    name: 'Season 7', startDate: 150, endDate: 400 });
  await db.doc('matches/ambiguous').set({ ...match, date: 200 });
  await db.doc('matches/known').set({ ...match, date: 120 });
  const result = await backfillPlayerPerformance(db, true, ['s6', 's7']);
  assert.equal(result.unknownSeasonStart, true);
  const updated = (await player.get()).data()!;
  assert.equal(updated.career.wins, 3);
  assert.equal(updated.career.partial, true);
  assert.deepEqual(updated.seasonStats, summarizeCareer(current));
  assert.deepEqual((await rating.get()).get('seasonOpponents'), current);
  const [six, seven] = updated.seasonHistory;
  assert.deepEqual([six.name, seven.name], ['Season 6', 'Season 7']);
  assert.deepEqual(six.headToHead, summarizeCareer(current, true));
  assert.deepEqual(seven.headToHead, summarizeCareer([], true));
});
