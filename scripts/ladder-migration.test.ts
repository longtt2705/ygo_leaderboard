import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { initializeApp as adminApp, deleteApp as deleteAdminApp } from 'firebase-admin/app';
import { getFirestore as adminDb, Timestamp } from 'firebase-admin/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore,
  orderBy, query, setDoc, setLogLevel, terminate, updateDoc, where,
} from 'firebase/firestore';
import { migrateLadder } from './migrate-ladder';

const host = process.env.FIRESTORE_EMULATOR_HOST;
test('migrates old standings and enforces private ratings across every Firestore read path', { skip: !host }, async t => {
  assert.match(host!, /^127\.0\.0\.1:\d+$/);
  setLogLevel('silent');
  const port = Number(host!.split(':')[1]);
  const projectId = 'demo-ladder-' + Date.now().toString(36);
  const admin = adminApp({ projectId }, projectId);
  const db = adminDb(admin);
  t.after(() => deleteAdminApp(admin));

  const rules = await readFile('firestore.rules', 'utf8');
  const installed = await fetch(`http://${host}/emulator/v1/projects/${projectId}:securityRules`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rules: { files: [{ content: rules }] } }),
  });
  assert.equal(installed.ok, true, await installed.text());
  function client(uid?: string) {
    const app = initializeApp({ projectId, apiKey: 'demo-key', appId: 'demo-app' }, projectId + (uid ?? '-guest'));
    const clientDb = getFirestore(app);
    connectFirestoreEmulator(clientDb, '127.0.0.1', port, uid ? { mockUserToken: { sub: uid } } : undefined);
    t.after(async () => { await terminate(clientDb); await deleteApp(app); });
    return clientDb;
  }
  const guest = client();
  const owner = client('owner');
  const organizer = client('organizer');
  const cutover = Date.parse('2026-06-14T12:00:00Z');
  const lastGame = cutover - 86_400_000;
  const oldMatch = { player1Id: 'a', player2Id: 'owner', winnerId: 'a', date: Timestamp.fromMillis(lastGame),
    matchType: 'ranked', winnerElo: 1501, loserElo: 1500, eloChange: 17, streakBonus: 1, player1EloChange: 17 };
  const oldPlayer = { name: 'Alice', elo: 1501, peakElo: 1600, lastSeasonElo: 1300, tier: 'gold', rank: 99,
    wins: 5, losses: 0, totalMatches: 5, winRate: 100, streak: 5, avatar: '', locals: ['local'],
    decks: [{ archetypeId: '1', archetypeName: 'Hero', isMain: true, elo: 333 }], recentMatches: [oldMatch] };
  const oldSnapshot = { name: 'Legacy', startDate: new Date(cutover - 100000), endDate: new Date(cutover),
    createdAt: new Date(cutover), totalPlayers: 2,
    players: [{ ...oldPlayer, id: 'owner', rank: 8 }, { ...oldPlayer, id: 'a', rank: 2 }],
    metadata: { averageElo: 1500, topPlayerElo: 1600, totalMatches: 1, mostPlayedDeck: 'Hero' } };
  await Promise.all([
    db.doc('players/a').set(oldPlayer),
    db.doc('players/owner').set({ ...oldPlayer, elo: 1500, rank: 0, userId: 'owner' }),
    db.doc('players/inactive').set({ ...oldPlayer, totalMatches: 4 }),
    db.doc('matches/old').set(oldMatch),
    db.doc('matches/friendly').set({ ...oldMatch, matchType: 'casual', date: new Date(cutover) }),
    db.doc('snapshots/s1').set(oldSnapshot),
    db.doc('admins/organizer').set({}),
  ]);
  const denied = /permission|insufficient/i;
  for (const [group, id] of [['players', 'a'], ['matches', 'old'], ['snapshots', 's1']]) {
    await assert.rejects(getDoc(doc(guest, group, id)), denied);
    await assert.rejects(getDocs(collection(guest, group)), denied);
    assert.equal((await getDocs(query(collection(guest, group), where('ladderVersion', '==', 1)))).empty, true);
  }
  assert.equal((await getDoc(doc(owner, 'players/new-uid'))).exists(), false);
  const counts = { players: 3, matches: 2, snapshots: 1 };
  assert.deepEqual(await migrateLadder(db, false, cutover + 14 * 86_400_000, rows => {
    assert.deepEqual(rows[0], { playerId: 'a', player: 'Alice', legacyRank: 1, legacyTier: 'gold', baseTier: 'gold',
      baseLP: 50, effectiveRank: 1, effectiveTier: 'silver', effectiveLP: 50 });
    assert.equal(rows.at(-1)?.effectiveRank, null);
  }), counts);
  assert.equal((await db.doc('settings/ladderMigration').get()).exists, false);
  assert.equal((await db.doc('playerRatings/a').get()).exists, false);

  // A collision with an independently prepared rating fails without overwriting it.
  // "a" commits before this row, so retry also exercises interrupted migration.
  await db.doc('playerRatings/owner').create({ elo: 9999 });
  await assert.rejects(migrateLadder(db, true, cutover), /players\/owner/);
  assert.equal((await db.doc('settings/ladderMigration').get()).get('status'), 'running');
  assert.equal((await db.doc('players/owner').get()).get('elo'), 1500);
  assert.equal((await db.doc('playerRatings/owner').get()).get('elo'), 9999);
  await assert.rejects(updateDoc(doc(organizer, 'players/a'), { wins: 23 }), denied);
  await db.doc('playerRatings/owner').delete();
  await migrateLadder(db, true, cutover + 10000);
  const finished = (await db.doc('settings/ladderMigration').get()).updateTime!;
  assert.deepEqual(await migrateLadder(db, true, cutover + 50000), { players: 0, matches: 0, snapshots: 0 });
  assert.equal((await db.doc('settings/ladderMigration').get()).updateTime?.isEqual(finished), true);
  const publicA = (await getDoc(doc(guest, 'players/a'))).data()!;
  assert.equal(publicA.migrationRank, 1);
  assert.equal(publicA.lp, 50);
  assert.equal(publicA.lastSeasonTier, 'silver');
  assert.equal(publicA.lastRankedAt, lastGame);
  assert.equal((await getDoc(doc(guest, 'players/owner'))).get('lastRankedAt'), lastGame);
  assert.equal((await getDoc(doc(guest, 'players/owner'))).get('migrationRank'), 2);
  assert.equal((await getDoc(doc(guest, 'players/inactive'))).get('lastRankedAt'), cutover);
  const publicMatch = (await getDoc(doc(guest, 'matches/old'))).data()!;
  const publicSnapshot = (await getDoc(doc(guest, 'snapshots/s1'))).data()!;
  assert.equal(publicMatch.player1Ladder, undefined);
  assert.deepEqual(publicSnapshot.players.map((p: {rank: number}) => p.rank), [8,2]);
  assert.doesNotMatch(JSON.stringify([publicA, publicMatch, publicSnapshot]), /elo|bountyBonus|streakBonus/i);
  for (const [group, id] of [['playerRatings', 'a'], ['matchRatings', 'old'], ['snapshotRatings', 's1']]) {
    for (const reader of [guest, owner]) {
      await assert.rejects(getDoc(doc(reader, group, id)), denied);
      await assert.rejects(getDocs(collection(reader, group)), denied);
    }
  }
  assert.equal((await getDoc(doc(organizer, 'playerRatings/a'))).get('elo'), 1501);
  assert.equal((await getDoc(doc(organizer, 'matchRatings/old'))).get('player1EloChange'), 17);
  assert.deepEqual((await db.doc('snapshotRatings/s1').get()).get('players')[0].recentMatches[0], oldMatch);
  assert.equal((await getDoc(doc(organizer, 'admins/organizer'))).exists(), true);
  assert.equal((await getDoc(doc(owner, 'admins/owner'))).exists(), false);
  await assert.rejects(setDoc(doc(owner, 'admins/owner'), {}), denied);
  await assert.rejects(setDoc(doc(organizer, 'admins/owner'), {}), denied);
  await assert.rejects(setDoc(doc(owner, 'playerRatings/owner'), { elo: 2000 }), denied);
  await assert.rejects(updateDoc(doc(organizer, 'players/a'), { elo: 1800 }), denied);
  await assert.rejects(updateDoc(doc(organizer, 'matches/old'), { eloChange: 10 }), denied);
  await assert.rejects(updateDoc(doc(organizer, 'snapshots/s1'), { 'metadata.averageElo': 1250 }), denied);
  await updateDoc(doc(owner, 'players/owner'), { name: 'Updated' });
  await assert.rejects(updateDoc(doc(owner, 'players/a'), { name: 'Updated' }), denied);
  await assert.rejects(updateDoc(doc(owner, 'players/owner'), { lp: 99 }), denied);
  await assert.rejects(updateDoc(doc(owner, 'players/owner'), { userId: 'impostor' }), denied);
  const linked = await getDocs(query(collection(owner, 'players'), where('ladderVersion', '==', 1), where('userId', '==', 'owner')));
  assert.equal(linked.size, 1);
  for (const seat of ['player1Id','player2Id']) {
    const id = seat === 'player1Id' ? 'a' : 'owner';
    assert.equal((await getDocs(query(collection(guest, 'matches'), where('ladderVersion', '==', 1),
      where(seat, '==', id), orderBy('date', 'desc')))).size, 2);
  }
  assert.equal((await getDocs(query(collection(guest, 'snapshots'), where('ladderVersion', '==', 1), orderBy('createdAt','desc')))).size, 1);
  assert.equal((await getDocs(query(collection(guest, 'matches'), where('ladderVersion', '==', 1),
    where('date', '>=', new Date(lastGame))))).size, 2);

  // Public LP details can be added to a ranked match without publishing its private rating.
  const ranked = doc(organizer, 'matches/ranked');
  const before = { tier: 'silver', lp: 50 };
  await setDoc(ranked, { ...publicMatch,
    player1Ladder: { before, after: { tier: 'silver', lp: 81 } },
    player2Ladder: { before, after: { tier: 'silver', lp: 45 } },
  });
  const win = { base: 12, dominantWinBonus: 5, streakBonus: 2, bountyBonus: 9, catchUpBonus: 3 };
  const loss = { base: -12, lossProtection: 7 };
  await updateDoc(ranked, { 'player1Ladder.breakdown': win, 'player2Ladder.breakdown': loss });
  await setDoc(doc(organizer, 'matchRatings/ranked'), { winnerElo: 1400, loserElo: 1300 });
  const visible = await getDoc(doc(guest, 'matches/ranked'));
  assert.deepEqual(visible.get('player1Ladder.breakdown'), win);
  assert.deepEqual(visible.get('player2Ladder.breakdown'), loss);
  assert.doesNotMatch(JSON.stringify(visible.data()), /elo/i);
  await assert.rejects(getDoc(doc(guest, 'matchRatings/ranked')), denied);
  await assert.rejects(updateDoc(doc(owner, 'matches/ranked'), { 'player2Ladder.breakdown.base': -10 }), denied);
  for (const field of ['player1Ladder.winnerElo', 'player2Ladder.before.elo', 'player1Ladder.after.elo',
    'player2Ladder.breakdown.eloChange', 'player1Ladder.breakdown.catchUpWinsLeft']) {
    await assert.rejects(updateDoc(ranked, { [field]: 123 }), denied);
  }
  await assert.rejects(updateDoc(ranked, { 'player1Ladder.breakdown.base': { elo: 1500 } }), denied);
  await assert.rejects(updateDoc(ranked, { 'player2Ladder.breakdown.lossProtection': { elo: 1500 } }), denied);

  const newcomer = client('new-player');
  const registration = { ladderVersion: 1, tier: 'silver', lp: 0, rank: 0, wins: 0, losses: 0, winRate: 0,
    totalMatches: 0, streak: 0, recentMatches: [], userId: 'new-player', name: 'New player', decks: [], locals: [] };
  await assert.rejects(setDoc(doc(newcomer, 'players/new-player'), { ...registration, lastSeasonRank: 1 }), denied);
  await setDoc(doc(newcomer, 'players/new-player'), registration);
  await db.doc('players/new-player').update({ userId: null }); // Legacy account using UID as its document ID.
  await updateDoc(doc(newcomer, 'players/new-player'), { name: 'UID owner' });
});
