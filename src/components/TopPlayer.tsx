import Link from 'next/link';
import Image from 'next/image';
import { Layers3 } from 'lucide-react';
import { getPrimaryDeck } from '@/lib/decks';
import { getRankedTier, getWinRateTier } from '@/lib/utils';
import type { DeckArchetype, Player } from '@/types';
import { DogBadge, DuelistAvatar, getStreakEffect, MatchRecord, Streak, TierMark } from './DuelistIdentity';
import { PlayerArtwork } from './PlayerArtwork';
import streakStyles from './streak-effects.module.css';
import winRateStyles from './win-rate.module.css';

interface TopPlayerProps {
  player: Player;
  archetypes: DeckArchetype[];
  isBottomTwo: boolean;
}

export function TopPlayer({ player, archetypes, isBottomTwo }: TopPlayerProps) {
  const champion = player.rank === 1;
  const deck = getPrimaryDeck(player);
  const effect = getStreakEffect(player.streak);
  const winRateTier = getWinRateTier(player);
  return (
    <Link
      href={`/player/${player.id}`}
      className={`duel-podium-card ${winRateStyles.card} ${champion ? 'duel-champion' : 'duel-contender'}`}
      data-place={player.rank}
      data-frame-tier={getRankedTier(player)}
      data-streak-effect={effect}
      data-win-rate-tier={winRateTier}
    >
      {effect === 'frost' ? (
        <span className={streakStyles.frost} aria-hidden />
      ) : effect && (
        <span className={streakStyles.fire} aria-hidden>
          <span className={streakStyles.top} />
          <span className={streakStyles.right} />
          <span className={streakStyles.bottom} />
          <span className={streakStyles.left} />
        </span>
      )}
      <div className="duel-podium-face ranked-frame-face">
        <div className="duel-podium-art">
          <PlayerArtwork player={player} archetypes={archetypes} priority={champion} />
          {winRateTier && <span className={winRateStyles.foil} aria-hidden />}
        </div>
        <div className="duel-podium-topline">
          <span className="duel-place-ribbon">
            {champion && (
              <span className="duel-champion-crown">
                <Image src="/season-champion-crown.webp" alt="Season champion" width={234} height={158} unoptimized />
                <span className="duel-crown-spark" aria-hidden />
              </span>
            )}
            <span className="sr-only">Rank </span>
            <span className="duel-place-number"><small aria-hidden>#</small>{player.rank}</span>
          </span>
        </div>
        <div className="duel-podium-details">
          <div className="duel-podium-identity">
            <DuelistAvatar player={player} />
            <div className="duel-podium-name">
              <h2 className="duel-heading">{player.name}{isBottomTwo && <DogBadge />}</h2>
              <TierMark player={player} />
            </div>
          </div>
          <div className="duel-podium-footer">
            <dl className="duel-podium-stats">
              <div><dt>Record</dt><dd><MatchRecord player={player} /></dd></div>
              <div><dt>Streak</dt><dd><Streak player={player} /></dd></div>
              <div><dt>Win rate</dt><dd><span className={winRateStyles.value}>{player.winRate}%</span></dd></div>
            </dl>
            <span className="duel-podium-deck">
              <Layers3 size={16} aria-hidden />
              <span>{deck ? <><span className="sr-only">Primary deck </span>{deck.archetypeName}</> : 'No primary deck'}</span>
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
