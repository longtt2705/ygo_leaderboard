import assert from 'node:assert/strict';
import test from 'node:test';
import { doc, getDoc, setDoc, terminate, Timestamp } from 'firebase/firestore';
import { connectLadderEmulator } from './ladderEmulator';
import { fromElo } from '../src/lib/ladder';
import { calculateElo, rankPlayers } from '../src/lib/utils';
import type { Player } from '../src/types';

function player(id: string, elo: number, totalMatches: number): Player {
  return {
    id, name: id, ladderVersion: 1, ...fromElo(elo), rank: 0, totalMatches, wins: totalMatches, losses: 0, winRate: 100,
    avatar: '', locals: [], decks: [], mainDeck: 'Drytron',
    streak: 0, recentMatches: [],
  };
}

test('awards a rank on placement five and orders tied players consistently', () => {
  const placing = player('placing', 2800, 4);
  const newRanked = player('new', 1650, 5);
  const priorRanked = { ...player('returning', 1650, 8), lastSeasonRank: 2 };
  const input = [newRanked, placing, priorRanked];
  assert.deepEqual(rankPlayers(input).map(p => [p.id, p.rank]), [['returning', 1], ['new', 2], ['placing', 0]]);
  assert.deepEqual(input.map(p => p.rank), [0, 0, 0]);
  const placement = calculateElo(1500, 1500, 40, 2, 1, 0, 0, 0, 4, 4);
  const ranked = calculateElo(1500, 1500, 40, 2, 1, 0, 0, 0, 5, 5);
  assert.equal(placement.eloChange, 100);
  assert.equal(ranked.eloChange, 20);
  const minimum = calculateElo(2900, 800, 32, 2, 1, 0, 0, 0, 50, 50);
  assert.equal(minimum.eloChange, 3);
  assert.equal(minimum.newWinnerElo - 2900, minimum.eloChange);
});

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
test('repairs the active season, preserves archives, and calculates bounties using the live rank', { skip: !emulator }, async t => {
  const db = await connectLadderEmulator(emulator!);
  t.after(() => terminate(db));
  const service = await import('../src/lib/firebaseService');
  const { recordRankedMatch } = await import('../src/lib/recordRankedMatch');
  const a = doc(db, 'players', 'a');
  const b = doc(db, 'players', 'b');
  const ratingA = doc(db, 'playerRatings', 'a');
  const ratingB = doc(db, 'playerRatings', 'b');
  await setDoc(ratingA, { elo: 1300, peakElo: 1300, lastSeasonElo: 1300 });
  await setDoc(ratingB, { elo: 1900, peakElo: 2100 });
  await setDoc(a, { ...player('a', 1300, 5), lastSeasonTier: 'silver' });
  await setDoc(b, { ...player('b', 1900, 6), streak: 3, rank: 0 });
  const match = { player1Id: 'a', player2Id: 'b', winnerId: 'a', winnerScore: 2, loserScore: 1,
    player1Deck: 'Drytron', player2Deck: 'Drytron' };
  await recordRankedMatch('bounty', match);
  await recordRankedMatch('bounty', match);
  assert.equal((await getDoc(a)).get('wins'), 6);
  await assert.rejects(recordRankedMatch('bounty', { ...match, loserScore: 0 }), /already recorded/);
  assert.equal((await getDoc(doc(db, 'matchRatings', 'bounty'))).get('bountyBonus'), 15);
  assert.equal((await getDoc(b)).get('streak'), -1);
  const recorded = (await getDoc(doc(db, 'matches', 'bounty'))).data()!;
  assert.equal(recorded.winnerElo, undefined);
  assert.deepEqual(recorded.player1Ladder.breakdown, { base: 39, bountyBonus: 15 });
  assert.deepEqual(recorded.player1Ladder.before, fromElo(1300));
  assert.deepEqual(recorded.player1Ladder.after, { tier: (await getDoc(a)).get('tier'), lp: (await getDoc(a)).get('lp') });
  const savedLp = (await getDoc(a)).get('lp');
  await setDoc(doc(db, 'matches', 'last-season'), { ...match, ladderVersion: 1, date: Timestamp.fromDate(new Date('2026-03-01T00:00:00Z')) });
  await setDoc(doc(db, 'matches', 'iso-last-season'), { ...match, ladderVersion: 1, date: '2026-03-04T09:59:59+07:00' });
  await setDoc(doc(db, 'matches', 'iso-current'), { ...match, ladderVersion: 1, winnerId: 'b', date: '2026-03-04T10:00:01+07:00' });
  const cutoff = new Date('2026-03-04T03:00:00Z');
  await assert.rejects(service.syncPlayerStats(), service.SeasonStartRequired);
  // Manual backups can occur mid-season and don't establish a cutoff.
  await setDoc(doc(db, 'snapshots', 'manual'), {
    ladderVersion: 1, metadata: { totalMatches: 0, mostPlayedDeck: 'Unknown' }, name: 'Manual backup', createdAt: '2026-03-04T10:00:00+07:00', startDate: '2026-01-01', endDate: '2026-03-04', players: [],
  });
  assert.equal((await service.getAllSnapshots())[0].createdAt.toISOString(), '2026-03-04T03:00:00.000Z');
  const before = await service.getCurrentSeasonDetails();
  assert.equal(before.allTime, true);
  assert.equal(before.matchCount, 4);
  await service.syncPlayerStats(cutoff);
  assert.equal((await getDoc(a)).get('wins'), 1);
  assert.equal((await getDoc(a)).get('losses'), 1);
  assert.equal((await getDoc(a)).get('lp'), savedLp);
  assert.equal((await getDoc(a)).get('streak'), 1);
  assert.equal((await getDoc(a)).get('rank'), 0);
  assert.equal((await service.getCurrentSeasonDetails()).matchCount, 2);
  await setDoc(ratingB, { catchUpWinsLeft: 1 }, { merge: true });
  const { snapshotId } = await service.startNewSeason({ seasonName: 'Season test', preservePeakElo: false }, true);
  const snapshot = await service.getSnapshot(snapshotId!);
  assert.equal(snapshot?.name, 'Season 1');
  assert.doesNotMatch(JSON.stringify(snapshot), /elo/i);
  assert.equal((await getDoc(doc(db, 'snapshotRatings', snapshotId!))).exists(), true);
  assert.equal((await service.getCurrentSeasonDetails()).seasonName, 'Season test');
  assert.equal(snapshot?.metadata?.totalMatches, 2);
  assert.equal(snapshot?.startDate.getTime(), cutoff.getTime());
  assert.equal((await getDoc(ratingB)).get('peakElo'), 1200);
  assert.equal((await getDoc(ratingB)).get('lastSeasonPeakElo'), 2100);
  assert.equal((await getDoc(ratingB)).get('catchUpWinsLeft'), undefined);
  await service.syncPlayerStats();
  assert.equal((await getDoc(a)).get('totalMatches'), 0);
  assert.equal((await service.getCurrentSeasonDetails()).matchCount, 0);
  assert.equal((await service.getPlayerMatches('a')).length, 4);
  await recordRankedMatch('new-season', match);
  await service.syncPlayerStats();
  assert.equal((await getDoc(a)).get('wins'), 1);
  assert.equal((await getDoc(b)).get('streak'), -1);
  const beforePeak = (await getDoc(ratingA)).get('peakElo');
  await service.startNewSeason({ preservePeakElo: true });
  assert.equal((await getDoc(ratingA)).get('peakElo'), beforePeak);
  assert.equal(await service.getCurrentSeasonNumber(), 3);

  const result = await fetch(`http://${emulator}/emulator/v1/projects/${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID}:securityRules`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rules: { files: [{ content: `rules_version = '2'; service cloud.firestore {
      match /databases/{db}/documents {
        match /players/{id} { allow read: if true; }
        match /matches/{id} { allow read: if true; }
      }
    }` }] } }),
  });
  assert.equal(result.ok, true);
  const publicDetails = await service.getCurrentSeasonDetails(true);
  assert.equal(publicDetails.allTime, true);
  assert.equal(publicDetails.matchCount, 5);
});
