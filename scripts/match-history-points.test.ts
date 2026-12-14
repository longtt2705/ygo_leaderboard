import assert from 'node:assert/strict';
import test from 'node:test';
import { matchHistoryPoints } from '../src/lib/matchHistoryPoints';
import { MatchType, PlayerTier as T, type Match } from '../src/types';

const match: Match = {
  id: 'one', ladderVersion: 1, player1Id: 'a', player2Id: 'b', winnerId: 'b',
  player1Name: 'A', player2Name: 'B', player1Deck: 'Destiny Hero', player2Deck: 'Invoked',
  date: new Date('2026-12-05'), winnerScore: 2, loserScore: 1, duration: 30, matchType: MatchType.RANKED,
};

test('uses each seat’s public standings before and after the match', () => {
  const current = { ...match,
    player1Ladder: { before: { tier: T.GOLD, lp: 8 }, after: { tier: T.GOLD, lp: 0 } },
    player2Ladder: { before: { tier: T.MASTER, lp: 198 }, after: { tier: T.GRANDMASTER, lp: 218 } },
  };
  assert.deepEqual(matchHistoryPoints(current, 'a'), { label: '-8 LP' });
  assert.deepEqual(matchHistoryPoints(current, 'b'), { label: '+20 LP', transition: 'Master → Grandmaster' });
  const drop = { ...match, player1Ladder: { before: { tier: T.GOLD, lp: 0 }, after: { tier: T.SILVER, lp: 82 } } };
  assert.deepEqual(matchHistoryPoints(drop, 'a'), { label: '-18 LP', transition: 'Gold → Silver' });
});

test('handles zero, unfinished placements, first placement result and legacy records', () => {
  assert.equal(matchHistoryPoints(match, 'a'), null);
  const pos = { tier: T.SILVER, lp: 0 };
  assert.deepEqual(matchHistoryPoints({ ...match, player1Ladder: { before: null, after: null } }, 'a'), { label: 'Placement' });
  assert.deepEqual(matchHistoryPoints({ ...match, player1Ladder: { before: null, after: pos } }, 'a'), { label: 'Silver 0 LP', transition: 'Placement complete' });
  assert.deepEqual(matchHistoryPoints({ ...match, player1Ladder: { before: pos, after: pos } }, 'a'), { label: '0 LP' });
});

test('shows the signed base and each adjustment for the selected player only', () => {
  const current = { ...match, loserScore: 0,
    player1Ladder: {
      before: { tier: T.GOLD, lp: 0 }, after: { tier: T.GOLD, lp: 0 },
      breakdown: { base: -12, lossProtection: 12 },
    },
    player2Ladder: {
      before: { tier: T.SILVER, lp: 63 }, after: { tier: T.GOLD, lp: 0 },
      breakdown: { base: 9, dominantWinBonus: 5, streakBonus: 4, bountyBonus: 7, catchUpBonus: 12 },
    },
  };
  assert.deepEqual(matchHistoryPoints(current, 'a'), {
    label: '0 LP', breakdown: [{ label: 'Base LP', amount: '-12' }, { label: 'Loss protection', amount: '+12' }],
  });
  assert.deepEqual(matchHistoryPoints(current, 'b'), {
    label: '+37 LP', transition: 'Silver → Gold',
    breakdown: [
      { label: 'Base LP', amount: '+9' }, { label: '2–0 bonus', amount: '+5' },
      { label: 'Streak bonus', amount: '+4' }, { label: 'Bounty', amount: '+7' },
      { label: 'Catch-up', amount: '+12' },
    ],
  });
  assert.equal(matchHistoryPoints(current, 'other'), null);
});

test('omits zero bonuses and unrelated fields, and keeps the total if the breakdown is inconsistent', () => {
  const before = { tier: T.GOLD, lp: 20 };
  const after = { tier: T.GOLD, lp: 29 };
  const breakdown = { base: 9, streakBonus: 0, winnerElo: 1550 };
  assert.deepEqual(matchHistoryPoints({ ...match, player2Ladder: { before, after, breakdown } }, 'b'), {
    label: '+9 LP', breakdown: [{ label: 'Base LP', amount: '+9' }],
  });
  for (const invalid of [{ base: 7 }, { base: 8.5, streakBonus: 0.5 }, { base: 10, streakBonus: -1 }]) {
    assert.deepEqual(matchHistoryPoints({ ...match, player2Ladder: { before, after, breakdown: invalid } }, 'b'), { label: '+9 LP' });
  }
  assert.deepEqual(matchHistoryPoints({ ...match, player2Ladder: { before: null, after, breakdown } }, 'b'),
    { label: 'Gold 29 LP', transition: 'Placement complete' });
});
