import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PlayerArtwork } from '../src/components/PlayerArtwork';
import type { BackgroundImage, BackgroundView, DeckArchetype } from '../src/types';

const deck = { id: 'drytron', name: 'Drytron' };
const player = { decks: [], mainDeck: deck.name };
const shared = { url: 'https://example.org/shared.webp', focus: { x: 32, y: 41 } };
const card = { url: 'https://example.org/card.webp', focus: { x: 73, y: 21 } };
const detail = { url: 'https://example.org/detail.webp' };
const standings = { url: 'https://example.org/row.webp', focus: { x: 24, y: 68 } };

function checkViews(
  player: ComponentProps<typeof PlayerArtwork>['player'],
  archetypes: DeckArchetype[],
  expected: Record<BackgroundView, BackgroundImage>,
) {
  for (const variant of ['champion', 'contender', 'detail', 'standings'] as const) {
    const { url, focus } = expected[variant === 'champion' || variant === 'contender' ? 'card' : variant];
    const html = renderToStaticMarkup(createElement(PlayerArtwork, { player, archetypes, variant }));
    assert.deepEqual(Array.from(html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g), match => match[1]), [url], variant);
    assert.ok(html.includes(`data-variant="${variant}"`), variant);
    if (focus) {
      assert.match(html, new RegExp(`object-position:[^;]*${focus.x}%[^;]*${focus.y}%`), variant);
    } else {
      assert.doesNotMatch(html, /object-position:/, variant);
    }
  }
}

test('each player upload uses its own focus and both podium ranks share the card upload', () => {
  const variants = { card, detail, standings };
  checkViews({
    ...player, backgroundImageUrl: shared.url,
    backgroundSettings: { focus: shared.focus, variants },
  }, [{ ...deck, bossMonsterImageUrl: 'https://example.org/boss.webp' }], variants);
});

test('a crop can reuse the shared URL without changing how other views display it', () => {
  const cropped = { url: shared.url, focus: { x: 76, y: 15, zoom: 175 } };
  const subject = {
    ...player, backgroundImageUrl: shared.url,
    backgroundSettings: { focus: shared.focus, variants: { detail: cropped } },
  };
  checkViews(subject, [], { card: shared, detail: cropped, standings: shared });
  const html = renderToStaticMarkup(createElement(PlayerArtwork, { player: subject, archetypes: [], variant: 'detail' }));
  assert.match(html, /transform-origin:76% 15%/);
  assert.match(html, /transform:scale\(1\.75\)/);
});

test('missing player uploads use the shared player image before any deck override', () => {
  const archetype = { ...deck, backgroundSettings: { variants: { card, standings } } };
  checkViews({
    ...player, backgroundImageUrl: shared.url,
    backgroundSettings: { focus: shared.focus, variants: { detail } },
  }, [archetype], { card: shared, detail, standings: shared });
});

test('deck overrides stay in their own views and do not inherit the shared focus', () => {
  const variants = { card, detail, standings };
  checkViews(player, [{
    ...deck, bossMonsterImageUrl: shared.url, backgroundSettings: { focus: shared.focus, variants },
  }], variants);
});

test('a single player upload leaves other views on their respective deck images', () => {
  const boss = { url: '/deck-art/invoked.webp', focus: { x: 63, y: 39 } };
  checkViews({ ...player, backgroundSettings: { variants: { standings } } }, [{
    ...deck, bossMonsterImageUrl: 'https://images.ygoprodeck.com/images/cards/74063034.jpg',
    backgroundSettings: {
      focus: boss.focus,
      variants: {
        card: { ...card, url: 'https://images.ygoprodeck.com/images/cards_cropped/72309040.jpg' },
        standings: detail,
      },
    },
  }], { card: { ...card, url: '/deck-art/ghoti.webp' }, detail: boss, standings });
});

test('older records still use the archetype image, bundled deck art or duel field', () => {
  const bundled = { url: '/deck-art/drytron.webp' };
  const field = { url: '/duel-field.webp' };
  checkViews(player, [{ ...deck, imageUrl: detail.url }], { card: detail, detail, standings: detail });
  checkViews(player, [], { card: bundled, detail: bundled, standings: bundled });
  checkViews({ decks: [] }, [], { card: field, detail: field, standings: field });
});
