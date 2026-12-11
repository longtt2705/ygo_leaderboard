import { getPrimaryDeck } from '@/lib/decks';
import { getDeckArtwork, getSharedArtwork } from '@/lib/deckArtwork';
import type { DeckArchetype, Player } from '@/types';
import { ArtworkImage } from './ArtworkImage';

interface PlayerArtworkProps {
  player: Pick<Player, 'decks' | 'mainDeck' | 'backgroundImageUrl'>;
  archetypes: ReadonlyArray<Pick<DeckArchetype, 'id' | 'name' | 'bossMonsterImageUrl' | 'imageUrl'>>;
  className?: string;
  priority?: boolean;
}

export function PlayerArtwork({ player, archetypes, className, priority }: PlayerArtworkProps) {
  const primary = getPrimaryDeck(player);
  const archetype = primary && (
    archetypes.find(item => item.id === primary.archetypeId) ??
    archetypes.find(item => item.name.trim().toLowerCase() === primary.archetypeName.toLowerCase())
  );
  const sources = [
    player.backgroundImageUrl,
    getSharedArtwork(archetype?.bossMonsterImageUrl),
    getSharedArtwork(archetype?.imageUrl),
    getDeckArtwork(primary?.archetypeName),
    '/duel-field.webp',
  ]
    .flatMap(url => url?.trim() ? [url.trim()] : []);

  return <ArtworkImage key={JSON.stringify(sources)} sources={[...new Set(sources)]} className={className} priority={priority} />;
}
