import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getStreakEffect, Streak, TierMark } from '../src/components/DuelistIdentity';
import { PlayerTier } from '../src/types';

test('tier badges show ranked LP or placement progress', () => {
  const badge = (rank: number, lp: number) => renderToStaticMarkup(createElement(TierMark, {
    player: { rank, tier: PlayerTier.CHALLENGER, lp, totalMatches: rank ? 10 : 3 },
  })).replace(/<[^>]+>/g, '');

  assert.equal(badge(1, 1234), 'challenger· 1,234 LP');
  assert.equal(badge(2, 0), 'challenger· 0 LP');
  assert.equal(badge(0, 12), 'Unranked· Placement matches 3/5');
});

function render(streak: number, compact: boolean) {
  return renderToStaticMarkup(createElement(Streak, { player: { streak }, compact }));
}

test('single results keep their icon and label without a streak effect', () => {
  for (const compact of [true, false]) {
    const win = render(1, compact);
    const loss = render(-1, compact);
    assert.match(win, /aria-label="1 win"/);
    assert.match(win, /lucide-flame/);
    assert.match(loss, /aria-label="1 loss"/);
    assert.match(loss, /duel-streak-crystal/);
    assert.doesNotMatch(win + loss, /data-streak-effect/);
  }
  assert.match(render(1, true), />1W</);
  assert.match(render(-1, true), />1L</);
});

test('effects begin at two consecutive results and preserve the win tiers', () => {
  assert.match(render(0, true), /No current streak/);
  assert.match(render(2, false), /aria-label="2-win streak"/);
  assert.match(render(-2, false), /aria-label="2-loss streak"/);
  assert.deepEqual([-4, -2, -1, 0, 1, 2, 3, 5, 10].map(getStreakEffect),
    ['frost', 'frost', undefined, undefined, undefined, 'orange', 'red', 'blue', 'purple']);
});
