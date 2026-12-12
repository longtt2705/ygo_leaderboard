import Link from 'next/link';
import { getPrimaryDeck } from '@/lib/decks';
import { PLACEMENT_MATCHES } from '@/lib/utils';
import type { DeckArchetype, Player } from '@/types';
import { DogBadge, DuelistAvatar, MatchRecord, Streak, TierMark } from './DuelistIdentity';
import { PlayerArtwork } from './PlayerArtwork';

interface LeaderboardTableProps {
  players: Player[];
  archetypes: DeckArchetype[];
  bottomTwoIds: ReadonlySet<string>;
}

export function LeaderboardTable({ players, archetypes, bottomTwoIds }: LeaderboardTableProps) {
  return (
    <div className="duel-standings duel-panel">
      <table>
        <caption className="sr-only">Duelist standings and placement matches</caption>
        <thead>
          <tr>
            <th scope="col">Rank</th>
            <th scope="col">Duelist</th>
            <th scope="col" className="standings-tier">Tier</th>
            <th scope="col" className="standings-points">League points</th>
            <th scope="col" className="standings-record">Record</th>
            <th scope="col" className="standings-streak">Streak</th>
          </tr>
        </thead>
        <tbody>
          {players.map(player => {
            const deck = getPrimaryDeck(player);
            const ranked = player.rank > 0;
            const isBottomTwo = bottomTwoIds.has(player.id);
            const tierMark = <TierMark player={player} />;
            return (
              <tr key={player.id} className={ranked ? undefined : 'standings-unranked'} data-bottom-two={isBottomTwo || undefined}>
                <td className="standings-rank">
                  <span className="standings-art" aria-hidden="true">
                    <PlayerArtwork player={player} archetypes={archetypes} />
                  </span>
                  {ranked ? String(player.rank).padStart(2, '0') : '—'}
                </td>
                <td>
                  <Link className="standings-player" href={`/player/${player.id}`}>
                    <DuelistAvatar player={player} />
                    <div>
                      <strong>{player.name}{isBottomTwo && <DogBadge />}</strong>
                      <span>{deck?.archetypeName || 'No primary deck'}</span>
                      <div className="standings-mobile-tier">{tierMark}</div>
                    </div>
                  </Link>
                </td>
                <td className="standings-tier">{tierMark}</td>
                <td className="standings-points">
                  {ranked ? <>{player.lp?.toLocaleString('en-US') ?? '—'} <small>LP</small></> : <><span>Placement</span><small>{player.totalMatches}/{PLACEMENT_MATCHES}</small></>}
                  <span className="standings-mobile-record"><MatchRecord player={player} /></span>
                </td>
                <td className="standings-record"><MatchRecord player={player} /><small>{player.winRate}%</small></td>
                <td className="standings-streak"><Streak player={player} compact /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
