import type { DeckArchetype, Player } from '@/types';
import { TopPlayer } from './TopPlayer';

interface FeaturedPlayersProps {
  players: Player[];
  archetypes: DeckArchetype[];
}

export function FeaturedPlayers({ players, archetypes }: FeaturedPlayersProps) {
  const [champion, ...contenders] = players;
  if (!champion) return null;

  return (
    <section className="duel-podium" aria-label="Season podium">
      <TopPlayer player={champion} archetypes={archetypes} />
      {contenders.length > 0 && (
        <div className="duel-contenders">
          {contenders.map(player => <TopPlayer key={player.id} player={player} archetypes={archetypes} />)}
        </div>
      )}
    </section>
  );
}
