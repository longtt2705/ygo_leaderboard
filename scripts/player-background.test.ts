import assert from 'node:assert/strict';
import test from 'node:test';
import { doc, getDoc, setDoc, terminate, Transaction, updateDoc } from 'firebase/firestore';
import { connectLadderEmulator } from './ladderEmulator';
import type { Player } from '../src/types';

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
test('a quota failure on the transaction read only permits a guarded background edit', { skip: !emulator }, async t => {
  const db = await connectLadderEmulator(emulator!);
  t.after(() => terminate(db));
  const { saveAdminPlayer, PlayerEditConflict } = await import('../src/lib/saveAdminPlayer');
  const { getPlayer, updateMyPlayerProfile } = await import('../src/lib/firebaseService');
  const { auth } = await import('../src/lib/firebase');
  const settings = { name: 'A', avatar: '', backgroundImageUrl: '', wins: 0, losses: 3, locals: [],
    decks: [{ archetypeId: 'hero', archetypeName: 'Hero', isMain: true }] };
  const ref = doc(db, 'players/a');
  const rating = doc(db, 'playerRatings/a');
  await setDoc(ref, { ...settings, ladderVersion: 1, userId: 'organizer', mainDeck: 'Hero',
    totalMatches: 3, winRate: 0, rank: 0, recentMatches: [], streak: -3, tier: 'silver', lp: 0 });
  await setDoc(rating, { elo: 1140, peakElo: 1200 });
  const player = await getPlayer('a') as Player;
  const background = { ...settings, backgroundImageUrl: 'https://example.org/art.png' };
  // A result is recorded after the admin opens the form.
  await updateDoc(ref, { losses: 4, totalMatches: 4, streak: -4 });
  const before = (await getDoc(ref)).data()!;
  const quota = Object.assign(new Error('Quota exceeded.'), { code: 'resource-exhausted' });
  const reads = t.mock.method(Transaction.prototype, 'get', async () => { throw quota; });
  assert.equal(await saveAdminPlayer(player, background), false);
  assert.equal(reads.mock.callCount(), 1);
  const after = (await getDoc(ref)).data()!;
  assert.deepEqual(after, { ...before, backgroundImageUrl: background.backgroundImageUrl, updatedAt: after.updatedAt });
  await saveAdminPlayer(player, background);
  assert.deepEqual((await getDoc(ref)).data(), after); // No duplicate write on retry.
  await assert.rejects(saveAdminPlayer(player, { ...background, backgroundImageUrl: 'https://example.org/stale' }), PlayerEditConflict);
  await assert.rejects(saveAdminPlayer(player, { ...background, wins: 1 }), quota);
  await assert.rejects(saveAdminPlayer(player, { ...background, elo: 1400 }, 1140), quota);
  assert.deepEqual((await getDoc(ref)).data(), after);
  assert.deepEqual((await getDoc(rating)).data(), { elo: 1140, peakElo: 1200 });

  const linked = await getPlayer('a') as Player;
  Object.assign(auth, { currentUser: { uid: 'organizer' } });
  t.after(() => { Object.assign(auth, { currentUser: null }); });
  await updateMyPlayerProfile(linked, settings);
  assert.equal((await getDoc(ref)).data()?.backgroundImageUrl, '');
  await updateDoc(ref, { userId: 'someone-else' });
  await assert.rejects(updateMyPlayerProfile(player, background), /no longer linked/);
  assert.equal((await getDoc(ref)).data()?.backgroundImageUrl, '');

  reads.mock.mockImplementation(async () => { throw new Error('Permission denied'); });
  await assert.rejects(saveAdminPlayer(player, background), /Permission denied/);
  assert.equal((await getDoc(ref)).data()?.backgroundImageUrl, '');
  reads.mock.restore();
  await saveAdminPlayer(player, background);
  assert.equal((await getDoc(ref)).data()?.backgroundImageUrl, background.backgroundImageUrl);
});
