import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { QuerySnapshot, terminate } from 'firebase/firestore';
import { summarizeDecks } from '../src/lib/deckPerformance';
import { MatchType } from '../src/types';
import { connectLadderEmulator } from './ladderEmulator';

const first = { player1Id: 'a', player2Id: 'b', winnerId: 'a', player1Deck: 'Ghoti', player2Deck: 'Drytron' };
const second = { player1Id: 'b', player2Id: 'a', winnerId: 'b', player1Deck: 'Drytron', player2Deck: 'Ghoti' };

test('includes decks beyond the ten recent matches, sorted by volume then name', () => {
  const { decks, unrecorded } = summarizeDecks('a', [
    { ...first, player1Deck: 'Orcust' },
    ...Array.from({ length: 10 }, () => ({ ...second, matchType: MatchType.RANKED })),
    { ...second, player2Deck: 'Invoked' },
  ]);
  assert.equal(unrecorded, 0);
  assert.deepEqual(decks.map(({ name, wins, losses }) => [name, wins, losses]), [
    ['Ghoti', 0, 10], ['Invoked', 0, 1], ['Orcust', 1, 0],
  ]);
});

test('groups both seats and mirror matches, orienting legacy scores by the winner', () => {
  const { decks } = summarizeDecks('a', [
    { ...first, player2Deck: 'Orcust', winnerScore: 2, loserScore: 0 },
    { ...second, player2Deck: ' GHOTI ', winnerScore: 2, loserScore: 1 },
    { ...second, player1Deck: ' drytron ', winnerId: 'a', winnerScore: 1, loserScore: 2 },
    { ...second, winnerId: 'a', winnerScore: 0, loserScore: 2 },
    { ...first, winnerId: 'b', winnerScore: 2, loserScore: 1 },
    { ...first, player2Deck: 'Ghoti', winnerId: 'b', winnerScore: 2, loserScore: 0 },
    { ...first, player2Deck: 'Unknown', winnerScore: 1, loserScore: 0 },
  ]);
  assert.equal(decks.length, 1);
  const [deck] = decks;
  assert.deepEqual([deck.name.toLowerCase(), deck.wins, deck.losses], ['ghoti', 4, 3]);
  assert.deepEqual(deck.scores, { '2-0': 2, '2-1': 1, '1-2': 2, '0-2': 1 });
  assert.deepEqual(deck.matchups.map(({ name, wins, losses }) => [name.toLowerCase(), wins, losses]), [
    ['drytron', 2, 2], ['ghoti', 0, 1], ['orcust', 1, 0],
  ]);
});

test('counts only valid ranked results with missing player decks as unrecorded', () => {
  assert.deepEqual(summarizeDecks('a', [
    { ...first, player1Deck: ' UNKNOWN ' },
    { ...second, player2Deck: '  ' },
    { player1Id: 'a', player2Id: 'b', winnerId: 'a' },
    { ...first, matchType: MatchType.CASUAL },
    { ...second, matchType: MatchType.TOURNAMENT },
    { ...first, winnerId: 'other' },
    { ...first, player2Id: 'a' },
    { ...first, player2Id: '' },
    { ...second, player2Id: 'c' },
  ]), { decks: [], unrecorded: 3 });
  assert.deepEqual(summarizeDecks('a', []), { decks: [], unrecorded: 0 });
});

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
test('reads only the player’s published matches and splits seasons by instant', { skip: !emulator }, async t => {
  const db = await connectLadderEmulator(emulator!);
  t.after(() => terminate(db));
  const { getPlayerDeckPerformance } = await import('../src/lib/firebaseService');
  // Seed an unpublished match alongside the public history in this disposable emulator project.
  const admin = initializeApp({ projectId: db.app.options.projectId });
  t.after(() => deleteApp(admin));
  const store = getFirestore(admin);
  const start = Date.parse('2026-12-01T00:00:00Z');
  const seed = store.batch();
  for (let i = 0; i < 12; i++) {
    seed.set(store.doc('matches/' + i), {
      ...(i % 2 ? second : first), ladderVersion: 1, date: new Date(start + (i - 6) * 1000),
    });
  }
  seed.set(store.doc('matches/old'), { ...first, ladderVersion: 1, date: '2026-12-01T06:59:59+07:00' });
  seed.set(store.doc('matches/legacy'), { ...second, ladderVersion: 1, createdAt: start + 500 });
  seed.set(store.doc('matches/undated'), { ...first, ladderVersion: 1 });
  seed.set(store.doc('matches/other'), { ...second, player2Id: 'c', ladderVersion: 1, date: new Date(start) });
  seed.set(store.doc('matches/unpublished'), { ...first, ladderVersion: 0, date: new Date(start) });
  seed.set(store.doc('settings/currentSeason'), { number: 2 });
  await seed.commit();

  assert.equal((await getPlayerDeckPerformance('a')).current, null);
  await store.doc('settings/currentSeason').update({ startedAt: new Date(start) });
  const docs = t.mock.getter(QuerySnapshot.prototype, 'docs');
  const { allTime, current } = await getPlayerDeckPerformance('a');
  assert.deepEqual(docs.mock.calls.map(call => call.result?.length), [15]);
  assert.deepEqual(allTime.decks.map(deck => [deck.name, deck.wins, deck.losses]), [['Ghoti', 8, 7]]);
  assert.deepEqual(current?.decks.map(deck => [deck.name, deck.wins, deck.losses]), [['Ghoti', 3, 4]]);
});
