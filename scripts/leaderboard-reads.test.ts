import assert from 'node:assert/strict';
import test from 'node:test';
import { doc, QuerySnapshot, setDoc, terminate, Timestamp, writeBatch } from 'firebase/firestore';
import { connectLadderEmulator } from './ladderEmulator';

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
test('leaderboard counts and limited profiles handle both seats and legacy dates', { skip: !emulator }, async t => {
  const db = await connectLadderEmulator(emulator!);
  t.after(() => terminate(db));
  const { getLeaderboardSummary, getPlayerMatches } = await import('../src/lib/firebaseService');
  const base = Date.parse('2026-01-01T03:00:00Z');
  const match = { ladderVersion: 1, player1Id: 'a', player2Id: 'b' };
  const batch = writeBatch(db);
  for (let i = 0; i < 30; i++) {
    batch.set(doc(db, 'matches', String(i)), {
      ...match, ...(i % 2 ? { player1Id: 'c', player2Id: 'a' } : {}),
      date: Timestamp.fromMillis(base + i * 1000),
    });
  }
  batch.set(doc(db, 'matches', 'other'), { ...match, player1Id: 'd', date: Timestamp.fromMillis(base + 50000) });
  await batch.commit();
  // Inspect the Firestore results before any local sorting or slicing.
  const docs = t.mock.getter(QuerySnapshot.prototype, 'docs');
  const returned = () => docs.mock.calls.reduce((sum, call) => sum + (call.result?.length ?? 0), 0);
  assert.deepEqual(await getLeaderboardSummary([]), { matchCount: 31, allTime: false, seasonName: null });
  assert.equal(returned(), 0);
  const recent = await getPlayerMatches('a');
  assert.equal(returned(), 10);
  assert.deepEqual(recent.map(m => m.id), Array.from({ length: 10 }, (_, i) => String(29 - i)));
  assert.deepEqual(await getPlayerMatches('a', 0), []);
  assert.deepEqual(await getPlayerMatches('missing'), []);

  await setDoc(doc(db, 'matches', 'old'), { ...match, date: '2026-01-01T10:00:19+07:00' });
  await setDoc(doc(db, 'matches', 'new'), { ...match, date: '2026-01-01T01:00:40-02:00' });
  docs.mock.resetCalls();
  assert.deepEqual((await getPlayerMatches('a', 3)).map(m => m.id), ['new', '29', '28']);
  assert.equal(returned(), 5); // Three recent timestamps and two ISO imports.
  await setDoc(doc(db, 'matches', 'undated'), { ...match, createdAt: Timestamp.fromMillis(base + 31000) });
  await setDoc(doc(db, 'matches', 'invalid'), { ...match, date: 'not a date' });
  assert.equal((await getLeaderboardSummary([])).matchCount, 33);
  assert.deepEqual((await getPlayerMatches('a', 3)).map(m => m.id), ['new', 'undated', '29']);
  await setDoc(doc(db, 'settings/currentSeason'), { startedAt: Timestamp.fromMillis(base + 20000), name: 'Winter' });
  assert.deepEqual(await getLeaderboardSummary([]), { matchCount: 12, allTime: false, seasonName: 'Winter' });
});
