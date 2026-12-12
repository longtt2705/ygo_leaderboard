import Link from 'next/link';
import Image from 'next/image';
import { Layers3 } from 'lucide-react';
import { getPrimaryDeck } from '@/lib/decks';
import { getRankedTier, getWinRateTier } from '@/lib/utils';
import type { DeckArchetype, Player } from '@/types';
import { DogBadge, DuelistAvatar, getStreakFire, MatchRecord, Streak, TierMark } from './DuelistIdentity';
import { PlayerArtwork } from './PlayerArtwork';
import fireStyles from './streak-fire.module.css';
import winRateStyles from './win-rate.module.css';

interface TopPlayerProps {
  player: Player;
  archetypes: DeckArchetype[];
  isBottomTwo: boolean;
}

export function TopPlayer({ player, archetypes, isBottomTwo }: TopPlayerProps) {
  const champion = player.rank === 1;
  const deck = getPrimaryDeck(player);
  const fire = getStreakFire(player.streak);
  const winRateTier = getWinRateTier(player);
  return (
    <Link
      href={`/player/${player.id}`}
      className={`duel-podium-card ${winRateStyles.card} ${champion ? 'duel-champion' : 'duel-contender'}`}
      data-place={player.rank}
      data-frame-tier={getRankedTier(player)}
      data-streak-fire={fire}
      data-win-rate-tier={winRateTier}
    >
      {fire && (
        <span className={fireStyles.aura} aria-hidden="true">
          <span className={fireStyles.top} />
          <span className={fireStyles.right} />
          <span className={fireStyles.bottom} />
          <span className={fireStyles.left} />
        </span>
      )}
      <div className="duel-podium-face ranked-frame-face">
        <div className="duel-podium-art">
          <PlayerArtwork player={player} archetypes={archetypes} priority={champion} />
          {winRateTier && <span className={winRateStyles.foil} aria-hidden />}
        </div>
        <div className="duel-podium-topline">
          <span className="duel-place-ribbon">
            {champion && <Image className="duel-champion-crown" src="/season-champion-crown.webp" alt="Season champion" width={234} height={158} unoptimized />}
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
              <div><dt>League points</dt><dd className="duel-podium-points">{player.lp?.toLocaleString('en-US') ?? '—'} <small>LP</small></dd></div>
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
