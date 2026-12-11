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
