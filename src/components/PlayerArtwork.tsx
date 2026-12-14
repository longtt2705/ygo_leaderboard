import React from 'react';
import { getPrimaryDeck } from '@/lib/decks';
import { getDeckArtwork, getSharedArtwork } from '@/lib/deckArtwork';
import type { BackgroundFocus, BackgroundImage, DeckArchetype, Player } from '@/types';
import { ArtworkImage, type ArtworkVariant } from './ArtworkImage';

interface PlayerArtworkProps {
  player: Pick<Player, 'decks' | 'mainDeck' | 'backgroundImageUrl' | 'backgroundSettings'>;
  archetypes: ReadonlyArray<Pick<DeckArchetype, 'id' | 'name' | 'bossMonsterImageUrl' | 'imageUrl' | 'backgroundSettings'>>;
  variant: ArtworkVariant;
  className?: string;
  priority?: boolean;
}

export function PlayerArtwork({ player, archetypes, variant, className, priority }: PlayerArtworkProps) {
  const primary = getPrimaryDeck(player);
  const archetype = primary && (
    archetypes.find(item => item.id === primary.archetypeId) ??
    archetypes.find(item => item.name.trim().toLowerCase() === primary.archetypeName.toLowerCase())
  );
  const view = variant === 'champion' || variant === 'contender' ? 'card' : variant;
  const personal = player.backgroundSettings?.variants?.[view];
  const deck = archetype?.backgroundSettings?.variants?.[view];
  const sources: BackgroundImage[] = [];
  function add(url?: string, focus?: BackgroundFocus) {
    if (url && !sources.some(source => source.url === url)) sources.push({ url, focus });
  }

  // A broken override falls back within this view. Never reuse its focus on another image.
  add(personal?.url.trim(), personal?.focus);
  add(player.backgroundImageUrl?.trim(), player.backgroundSettings?.focus);
  add(getSharedArtwork(deck?.url), deck?.focus);
  add(getSharedArtwork(archetype?.bossMonsterImageUrl), archetype?.backgroundSettings?.focus);
  add(getSharedArtwork(archetype?.imageUrl));
  add(getDeckArtwork(primary?.archetypeName));
  add('/duel-field.webp');

  return <ArtworkImage key={JSON.stringify(sources.map(source => source.url))} sources={sources} variant={variant} className={className} priority={priority} />;
}
