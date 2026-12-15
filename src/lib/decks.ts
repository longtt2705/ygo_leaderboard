import type { PlayerDeck } from '@/types';

type PlayerDeckSource = { decks?: PlayerDeck[]; mainDeck?: string };

export function recordedDeckName(value?: string) {
  const name = typeof value === 'string' ? value.trim() : '';
  return name && name.toLowerCase() !== 'unknown' ? name : undefined;
}

export function getPlayerDecks({ decks = [], mainDeck }: PlayerDeckSource): PlayerDeck[] {
  const byName = new Map<string, PlayerDeck>();
  for (const deck of decks ?? []) {
    const name = deck?.archetypeName?.trim();
    if (!name) continue;

    const key = name.toLowerCase();
    const existing = byName.get(key);
    if (existing) {
      existing.isMain ||= !!deck.isMain;
      existing.archetypeId ||= deck.archetypeId || '';
    } else {
      byName.set(key, { archetypeId: deck.archetypeId || '', archetypeName: name, isMain: !!deck.isMain });
    }
  }

  const legacyName = mainDeck?.trim();
  const legacyKey = legacyName?.toLowerCase();
  if (legacyName && legacyKey && !byName.has(legacyKey)) {
    byName.set(legacyKey, { archetypeId: '', archetypeName: legacyName, isMain: false });
  }

  const roster = Array.from(byName.values());
  const primary = roster.find(deck => deck.isMain) ?? byName.get(legacyKey || '') ?? roster[0];
  return roster.map(deck => ({ ...deck, isMain: deck === primary }));
}

export function getPrimaryDeck(player: PlayerDeckSource): PlayerDeck | undefined {
  return getPlayerDecks(player).find(deck => deck.isMain);
}
