import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp, getApp, initializeApp } from 'firebase/app';
import {
  connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, setLogLevel, terminate, updateDoc,
} from 'firebase/firestore';
import { connectLadderEmulator } from './ladderEmulator';

const host = process.env.FIRESTORE_EMULATOR_HOST;

test('ranked results update each season and career once, preserving finishes with or without an archive',
  { skip: !host }, async t => {
    const db = await connectLadderEmulator(host!);
    t.after(() => terminate(db));
    const { recordRankedMatch } = await import('../src/lib/recordRankedMatch');
    const { startNewSeason, getSnapshot } = await import('../src/lib/firebaseService');
    const ownerApp = initializeApp(getApp().options, 'profile-owner');
    const owner = getFirestore(ownerApp);
    connectFirestoreEmulator(owner, '127.0.0.1', Number(host!.split(':')[1]), { mockUserToken: { sub: 'a' } });
    t.after(async () => { await terminate(owner); await deleteApp(ownerApp); });
    setLogLevel('silent');

    const profile = {
      ladderVersion: 1, tier: 'silver', lp: 0, rank: 0, wins: 0, losses: 0, winRate: 0, totalMatches: 0,
      streak: 0, recentMatches: [], mainDeck: 'Drytron', decks: [], locals: [], name: 'Alice', userId: 'a',
    };
    const a = doc(owner, 'players/a');
    const b = doc(owner, 'players/b');
    const rating = doc(db, 'playerRatings/a');
    const denied = /permission|insufficient/i;
    const fake = { wins: 99, losses: 0, mostPlayed: null, toughest: null, favourite: null, partial: false, matchups: [] };
    await assert.rejects(setDoc(a, { ...profile, career: fake }), denied);
    await assert.rejects(setDoc(a, { ...profile, seasonStats: fake }), denied);
    await assert.rejects(setDoc(a, { ...profile, seasonHistory: [] }), denied);
    await setDoc(a, profile);
    await setDoc(doc(db, 'players/b'), { ...profile, userId: 'b', name: 'Ben' });
    await setDoc(doc(db, 'players/c'), { ...profile, userId: 'c', name: 'Cam' });
    const inactive = doc(db, 'players/inactive');
    await setDoc(inactive, { ...profile, userId: 'inactive', name: 'Mai', lastSeasonRank: 3, lastSeasonTier: 'gold' });
    await setDoc(doc(db, 'players/legacy'), { ...profile, userId: 'legacy', name: 'Lan', wins: 1,
      totalMatches: 1, lastSeasonRank: 1 });
    await setDoc(doc(db, 'playerRatings/legacy'), { elo: 1200, peakElo: 1500 });
    const game = { player1Id: 'a', player2Id: 'b', winnerId: 'a', player1Deck: 'Drytron',
      player2Deck: 'Drytron', winnerScore: 2, loserScore: 1 };
    for (let i = 0; i < 5; i++) {
      await recordRankedMatch(String(i), { ...game, winnerId: i === 2 ? 'b' : 'a' });
    }
    await recordRankedMatch('0', game);
    const alice = (await getDoc(a)).data()!;
    const ben = (await getDoc(b)).data()!;
    const againstBen = { id: 'b', name: 'Ben', wins: 4, losses: 1 };
    const againstAlice = { id: 'a', name: 'Alice', wins: 1, losses: 4 };
    const benSeries = { ...againstBen, scores: { '2-0': 0, '2-1': 4, '1-2': 1, '0-2': 0 } };
    const aliceSeries = { ...againstAlice, scores: { '2-0': 0, '2-1': 1, '1-2': 4, '0-2': 0 } };
    assert.deepEqual(alice.career, { wins: 4, losses: 1, mostPlayed: againstBen, toughest: null,
      favourite: againstBen, partial: false, matchups: [benSeries] });
    assert.deepEqual(ben.career, { wins: 1, losses: 4, mostPlayed: againstAlice, toughest: againstAlice,
      favourite: null, partial: false, matchups: [aliceSeries] });
    assert.deepEqual(alice.seasonStats, alice.career);
    assert.deepEqual(ben.seasonStats, ben.career);
    assert.deepEqual((await getDoc(rating)).get('seasonOpponents'), [benSeries]);
    assert.deepEqual((await getDoc(doc(db, 'playerRatings/b'))).get('opponents'), [aliceSeries]);
    assert.doesNotMatch(JSON.stringify([alice, ben]), /opponents|elo/i);
    await assert.rejects(getDoc(doc(owner, 'playerRatings/a')), denied);
    await assert.rejects(updateDoc(a, { 'career.wins': 99 }), denied);
    await assert.rejects(updateDoc(a, { 'seasonStats.wins': 99 }), denied);
    await assert.rejects(updateDoc(a, { 'career.matchups': [] }), denied);
    await assert.rejects(updateDoc(a, { 'seasonStats.matchups': [{ ...againstBen, wins: 99 }] }), denied);
    await assert.rejects(updateDoc(doc(db, 'players/a'), { 'career.mostPlayed.elo': 1500 }), denied);
    await assert.rejects(updateDoc(doc(db, 'players/a'), { 'seasonStats.mostPlayed.elo': 1500 }), denied);
    await assert.rejects(updateDoc(inactive, { seasonHistory: [{ id: 'x', name: 'X', rank: 3, elo: 1500 }] }), denied);

    await startNewSeason({ seasonName: 'Winter' });
    const reset = (await getDoc(a)).data()!;
    assert.deepEqual([reset.rank, reset.wins, reset.losses, reset.career], [0, 0, 0, alice.career]);
    assert.equal(reset.seasonStats, undefined);
    const resetRating = await getDoc(rating);
    assert.equal(resetRating.get('seasonOpponents'), undefined);
    assert.deepEqual(resetRating.get('opponents'), [benSeries]);
    assert.equal(reset.seasonHistory.length, 1);
    const { id, ...first } = reset.seasonHistory[0];
    assert.ok(id);
    assert.deepEqual(first, { name: 'Season 1', number: 1, rank: 1, tier: alice.tier, lp: alice.lp,
      wins: 4, losses: 1, headToHead: alice.seasonStats });
    assert.equal((await getDoc(b)).get('seasonHistory')[0].rank, 2);
    const legacy = (await getDoc(doc(db, 'players/legacy'))).get('seasonHistory');
    assert.equal(legacy.length, 2);
    assert.equal(legacy[0].rank, 1);
    assert.equal(legacy[1].rank, 0);
    const earlier = (await getDoc(inactive)).get('seasonHistory');
    assert.deepEqual(earlier, [{ id: 'legacy-rank', name: 'Earlier season', rank: 3, tier: 'gold' }]);
    assert.deepEqual((await getDoc(doc(owner, 'players/c'))).get('seasonHistory') ?? [], []);
    await assert.rejects(updateDoc(a, { seasonHistory: [] }), denied);
    await assert.rejects(updateDoc(a, { seasonHistory: [{ ...reset.seasonHistory[0],
      headToHead: { ...first.headToHead, matchups: [] } }] }), denied);
    await updateDoc(a, { name: 'Alice II' });

    await recordRankedMatch('winter', { ...game, player2Id: 'c', winnerId: 'c', loserScore: 0 });
    const againstCam = { id: 'c', name: 'Cam', wins: 0, losses: 1 };
    const camSeries = { ...againstCam, scores: { '2-0': 0, '2-1': 0, '1-2': 0, '0-2': 1 } };
    const sweep = { '2-0': 1, '2-1': 0, '1-2': 0, '0-2': 0 };
    const winter = (await getDoc(a)).data()!;
    assert.deepEqual(winter.seasonStats, { wins: 0, losses: 1, mostPlayed: againstCam, toughest: againstCam,
      favourite: null, partial: false, matchups: [camSeries] });
    assert.deepEqual(winter.career, { ...alice.career, losses: 2, toughest: againstCam, matchups: [benSeries, camSeries] });
    assert.deepEqual((await getDoc(doc(owner, 'players/c'))).get('seasonStats.matchups'),
      [{ id: 'a', name: 'Alice II', wins: 1, losses: 0, scores: sweep }]);
    assert.deepEqual((await getDoc(rating)).get('seasonOpponents'), [camSeries]);
    const { snapshotId } = await startNewSeason({ seasonName: 'Spring' }, true);
    const archived = await getSnapshot(snapshotId!);
    assert.ok(archived);
    assert.equal(archived.number, 2);
    assert.doesNotMatch(JSON.stringify(archived.players), /career|seasonHistory|seasonStats|opponents|elo/i);
    const next = (await getDoc(a)).data()!;
    assert.deepEqual(next.seasonHistory[0], reset.seasonHistory[0]);
    assert.deepEqual((await getDoc(inactive)).get('seasonHistory'), earlier);
    assert.equal(next.seasonHistory.length, 2);
    const finish = next.seasonHistory[1];
    assert.deepEqual([finish.id, finish.name, finish.number, finish.rank, finish.wins, finish.losses],
      [snapshotId, 'Winter', 2, 0, 0, 1]);
    assert.deepEqual(finish.headToHead, winter.seasonStats);
    assert.deepEqual(next.career, winter.career);
    assert.equal(next.seasonStats, undefined);
    const nextRating = await getDoc(rating);
    assert.equal(nextRating.get('seasonOpponents'), undefined);
    assert.deepEqual(nextRating.get('opponents'), [benSeries, camSeries]);

    await recordRankedMatch('spring', { ...game, loserScore: 0 });
    await recordRankedMatch('spring-single', { ...game, player2Id: 'c', winnerScore: 1, loserScore: 0 });
    const spring = (await getDoc(a)).data()!;
    assert.deepEqual(spring.seasonStats.matchups, [
      { ...againstBen, wins: 1, losses: 0, scores: sweep }, { ...againstCam, wins: 1, losses: 0 },
    ]);
    assert.deepEqual(spring.career.matchups, [
      { ...againstBen, wins: 5, scores: { ...benSeries.scores, '2-0': 1 } }, { ...camSeries, wins: 1 },
    ]);
    assert.deepEqual(spring.seasonHistory, next.seasonHistory);
  });
