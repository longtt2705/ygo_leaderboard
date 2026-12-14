import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, terminate, Transaction, updateDoc, type Firestore } from 'firebase/firestore';
import { connectLadderEmulator } from './ladderEmulator';
import type { BackgroundSettings, Player } from '../src/types';

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const settings = { name: 'A', avatar: '', backgroundImageUrl: '', wins: 0, losses: 3, locals: [],
  decks: [{ archetypeId: 'hero', archetypeName: 'Hero', isMain: true }] };
const background = { ...settings, backgroundImageUrl: 'https://example.org/art.png' };
const card = { url: 'https://example.org/card.png', focus: { x: 15, y: 50 } };
const detail = { url: 'https://example.org/detail.png' };
const standings = { url: 'https://example.org/standings.png', focus: { x: 80, y: 20 } };
const artwork: BackgroundSettings = { focus: { x: 0, y: 100 }, variants: { detail, standings } };
let db: Firestore;
before(async () => {
  if (emulator) db = await connectLadderEmulator(emulator);
});
after(async () => {
  if (db) await terminate(db);
});

test('a quota failure on the transaction read only permits a guarded background edit', { skip: !emulator }, async t => {
  const { saveAdminPlayer, PlayerEditConflict } = await import('../src/lib/saveAdminPlayer');
  const { getPlayer, updateMyPlayerProfile } = await import('../src/lib/firebaseService');
  const { auth } = await import('../src/lib/firebase');
  const ref = doc(db, 'players/a');
  const rating = doc(db, 'playerRatings/a');
  await setDoc(ref, { ...settings, ladderVersion: 1, userId: 'organizer', mainDeck: 'Hero',
    totalMatches: 3, winRate: 0, rank: 0, recentMatches: [], streak: -3, tier: 'silver', lp: 0 });
  await setDoc(rating, { elo: 1140, peakElo: 1200 });
  const player = await getPlayer('a') as Player;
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
  await saveAdminPlayer(linked, { ...background, losses: linked.losses, backgroundSettings: artwork });
  const customized = await getPlayer('a') as Player;
  assert.deepEqual(customized.backgroundSettings, artwork);
  await assert.rejects(updateMyPlayerProfile(linked, settings), PlayerEditConflict);
  await updateMyPlayerProfile(customized, { ...settings, backgroundSettings: { variants: { card } } });
  const cardOnly = await getPlayer('a') as Player;
  assert.equal(cardOnly.backgroundImageUrl, '');
  assert.deepEqual(cardOnly.backgroundSettings, { variants: { card } });
  await updateMyPlayerProfile(cardOnly, { ...settings, backgroundSettings: null });
  assert.equal((await getDoc(ref)).data()?.backgroundImageUrl, '');
  assert.equal((await getDoc(ref)).data()?.backgroundSettings, null);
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

test('background conflicts include variant changes but unrelated form edits preserve newer artwork', { skip: !emulator }, async t => {
  const { saveAdminPlayer, PlayerEditConflict } = await import('../src/lib/saveAdminPlayer');
  const { getPlayer, updateMyPlayerProfile, createPlayerProfile } = await import('../src/lib/firebaseService');
  const { auth } = await import('../src/lib/firebase');
  Object.assign(auth, { currentUser: { uid: 'member' } });
  t.after(() => { Object.assign(auth, { currentUser: null }); });
  const registered = { ...background, losses: 0, backgroundSettings: artwork };
  const id = await createPlayerProfile('member', registered);
  const ref = doc(db, 'players', id);
  const original = await getPlayer(id) as Player;
  assert.deepEqual(original.backgroundSettings, artwork);
  const before = (await getDoc(ref)).data();
  const equivalent: BackgroundSettings = {
    variants: { standings: { focus: { y: 20, x: 80 }, url: standings.url }, detail }, focus: { y: 100, x: 0 },
  };
  await saveAdminPlayer(original, { ...registered, backgroundSettings: equivalent });
  await updateMyPlayerProfile(original, { ...registered, backgroundSettings: equivalent });
  assert.deepEqual((await getDoc(ref)).data(), before);

  const replacement = { ...background, losses: 0, backgroundImageUrl: 'https://example.org/other.png' };
  const latest = { ...artwork, variants: { card, detail, standings } };
  await updateDoc(ref, { backgroundSettings: latest });
  await assert.rejects(saveAdminPlayer(original, { ...replacement, name: 'B' }), PlayerEditConflict);
  await assert.rejects(updateMyPlayerProfile(original, { ...replacement, name: 'B' }), PlayerEditConflict);
  await updateMyPlayerProfile(original, { ...original, name: 'B' });
  await saveAdminPlayer(original, { ...registered, avatar: 'portrait' });
  const changed = await getPlayer(id) as Player;
  assert.deepEqual([changed.name, changed.avatar, changed.backgroundSettings], ['B', 'portrait', latest]);

  await saveAdminPlayer(changed, { ...replacement, avatar: changed.avatar, name: 'C' });
  const replaced = await getPlayer(id) as Player;
  assert.equal(replaced.backgroundImageUrl, replacement.backgroundImageUrl);
  assert.deepEqual(replaced.backgroundSettings, { variants: latest.variants });
  await assert.rejects(saveAdminPlayer(changed, { ...registered, name: changed.name, avatar: changed.avatar }), PlayerEditConflict);
  await updateMyPlayerProfile(replaced, { ...background, backgroundSettings: artwork });
  assert.deepEqual((await getDoc(ref)).get('backgroundSettings'), artwork);
  const restored = await getPlayer(id) as Player;
  await updateMyPlayerProfile(restored, { ...background, backgroundSettings: null });
  assert.equal((await getDoc(ref)).get('backgroundSettings'), null);
});

test('variants work without a shared image and survive replacing or clearing it', { skip: !emulator }, async t => {
  const { getPlayer, updateMyPlayerProfile, createPlayerProfile } = await import('../src/lib/firebaseService');
  const { auth } = await import('../src/lib/firebase');
  Object.assign(auth, { currentUser: { uid: 'variant' } });
  t.after(() => { Object.assign(auth, { currentUser: null }); });
  const variants = { card, detail, standings };
  const id = await createPlayerProfile('variant', { ...settings, backgroundSettings: { variants } });
  const original = await getPlayer(id) as Player;
  assert.deepEqual(original.backgroundSettings, { variants });
  await updateMyPlayerProfile(original, { ...background, backgroundSettings: { variants, focus: { x: 5, y: 15 } } });
  const shared = await getPlayer(id) as Player;
  await updateMyPlayerProfile(shared, { ...background, name: 'B' });
  assert.deepEqual((await getPlayer(id))?.backgroundSettings, shared.backgroundSettings);
  await updateMyPlayerProfile(shared, settings);
  const cleared = await getPlayer(id) as Player;
  assert.equal(cleared.backgroundImageUrl, '');
  assert.deepEqual(cleared.backgroundSettings, { variants });
});

test('shared and per-view zoom persist independently and can be reset', { skip: !emulator }, async t => {
  const { getPlayer, createPlayerProfile, updateMyPlayerProfile } = await import('../src/lib/firebaseService');
  const { saveAdminPlayer, PlayerEditConflict } = await import('../src/lib/saveAdminPlayer');
  const { auth } = await import('../src/lib/firebase');
  Object.assign(auth, { currentUser: { uid: 'zoom' } });
  t.after(() => { Object.assign(auth, { currentUser: null }); });
  const initial = { focus: { x: 20, y: 70, zoom: 100 }, variants: { card } };
  const id = await createPlayerProfile('zoom', { ...background, backgroundSettings: initial });
  const original = await getPlayer(id) as Player;
  assert.deepEqual(original.backgroundSettings, initial);
  const cropped = { ...initial, variants: { card: { ...card, focus: { ...card.focus, zoom: 300 } } } };
  await saveAdminPlayer(original, { ...background, losses: 0, backgroundSettings: cropped });
  const updated = await getPlayer(id) as Player;
  assert.deepEqual(updated.backgroundSettings, cropped);
  const reset = { ...background, backgroundSettings: { focus: { x: 20, y: 70 }, variants: { card } } };
  await assert.rejects(updateMyPlayerProfile(original, reset), PlayerEditConflict);
  await updateMyPlayerProfile(updated, reset);
  assert.deepEqual((await getPlayer(id))?.backgroundSettings, reset.backgroundSettings);
});

test('profile owners can save bounded focus and valid views only on their own profile', { skip: !emulator }, async t => {
  const app = initializeApp(db.app.options, 'duelist');
  t.after(() => deleteApp(app));
  const owner = getFirestore(app);
  connectFirestoreEmulator(owner, '127.0.0.1', Number(emulator!.split(':')[1]), { mockUserToken: { sub: 'duelist' } });
  const ref = doc(owner, 'players/duelist');
  await setDoc(ref, { ...background, backgroundSettings: artwork, ladderVersion: 1, userId: 'duelist', mainDeck: 'Hero',
    wins: 0, losses: 0, totalMatches: 0, winRate: 0, rank: 0, recentMatches: [], streak: 0, tier: 'silver', lp: 0 });
  await updateDoc(ref, { backgroundImageUrl: '', backgroundSettings: { variants: { card, detail, standings } } });
  const denied = { code: 'permission-denied' };
  for (const value of [
    { focus: { x: -1, y: 0 } }, { focus: { x: 10, y: 101 } }, { focus: { x: 0.5, y: 60 } },
    { focus: { x: 50, y: 50, zoom: 99 } }, { focus: { x: 50, y: 50, zoom: 150.5 } },
    { variants: { card: { ...card, focus: { ...card.focus, zoom: 301 } } } },
    { variants: { unknown: card } }, { variants: { detail: { url: 'http://example.org/image' } } },
    { variants: { standings: { ...standings, focus: { x: 1, y: 101 } } } },
    { variants: { card: { url: 'https://' } } }, { variants: { card: { url: 'https://invalid url' } } },
    { variants: { detail: { ...detail, extra: true } } }, { extra: true }, 'wrong-type',
  ]) {
    await assert.rejects(updateDoc(ref, { backgroundSettings: value }), denied);
  }
  await assert.rejects(updateDoc(ref, { backgroundSettings: artwork, wins: 99 }), denied);
  await setDoc(doc(db, 'players/other'), { ...(await getDoc(ref)).data(), userId: 'other' });
  await assert.rejects(updateDoc(doc(owner, 'players/other'), { backgroundSettings: artwork }), denied);
  await updateDoc(ref, { backgroundSettings: null });
  assert.equal((await getDoc(ref)).get('backgroundSettings'), null);
});
