import Link from 'next/link';
import { ArrowDown, ArrowRight, ArrowUp, Repeat2, Shield, Swords, Target, Trophy } from 'lucide-react';
import { DuelistAvatar, MatchRecord, TierMark } from '@/components/DuelistIdentity';
import type { PerformanceView } from '@/lib/playerPerformance';
import { formatWinRate, PLACEMENT_MATCHES } from '@/lib/utils';
import type { OpponentRecord } from '@/types';
import styles from './profile.module.css';

function RankChange({ value }: { value: number | null }) {
  if (value === null) return null;
  if (!value) return <span className={styles.change} title="No change"><span className="sr-only">No change</span>–</span>;
  const Arrow = value > 0 ? ArrowUp : ArrowDown;
  return <span className={styles.change} data-up={value > 0}>
    <Arrow size={14} strokeWidth={2.5} aria-hidden />
    <span className="sr-only">{value > 0 ? 'Up ' : 'Down '}</span>{Math.abs(value)}
  </span>;
}

const categories = {
  mostPlayed: { label: 'Most played', Icon: Repeat2, empty: 'No matches yet' },
  toughest: { label: 'Toughest opponent', Icon: Shield, empty: 'No losing records' },
  favourite: { label: 'Favourite prey', Icon: Target, empty: 'No winning records' },
};

function Rival({ category, record, players }: {
  category: keyof typeof categories;
  record: OpponentRecord | null;
  players: PerformanceView['opponents'];
}) {
  const { label, Icon, empty } = categories[category];
  const opponent = record && players.find(player => player.id === record.id);
  const total = record ? record.wins + record.losses : 0;
  const margin = record && Math.abs(record.wins - record.losses);
  return (
    <li className={styles.rival} data-category={category}>
      <div className={styles.category}>
        <Icon size={19} aria-hidden />
        <div>{label}
          {record && <small>{category === 'mostPlayed' ? `${total} ${total === 1 ? 'match' : 'matches'}`
            : category === 'toughest' ? `Behind by ${margin}` : `Ahead by ${margin}`}</small>}
        </div>
      </div>
      {record ? <>
        {opponent ? <Link href={`/player/${opponent.id}`} prefetch={false} className={styles.opponent}>
          <DuelistAvatar player={opponent} className={styles.rivalAvatar} />{opponent.name}
        </Link> : <span className={styles.opponent}>{record.name}</span>}
        <div className={styles.balance}>
          <MatchRecord player={record} />
          <strong>{formatWinRate(record.wins, record.losses)}</strong>
          <span aria-hidden className={styles.track}><span style={{ width: `${100 * record.wins / total}%` }} /></span>
        </div>
      </> : <span className={styles.noRival}>{empty}</span>}
    </li>
  );
}

type Season = PerformanceView['rows'][number];

function SeasonTier({ season }: { season: Season }) {
  const { rank, tier, lp, wins, losses, id } = season;
  const totalMatches = (wins ?? 0) + (losses ?? 0);
  if (!rank) return <small>{id === 'live' ? `Placements ${totalMatches}/${PLACEMENT_MATCHES}` : 'Unranked'}</small>;
  if (tier == null || lp == null) return <small>{tier ?? '–'}</small>;
  return <TierMark player={{ rank, tier, lp, totalMatches }} />;
}

function Overview({ data, season }: { data: PerformanceView; season?: Season }) {
  const { career, firstRank, lastRank, peak, rows } = data;
  const record = season ?? career;
  const start = season ? (season.change !== null ? season.rank + season.change : undefined) : firstRank;
  const end = season ? season.rank : lastRank;
  const compare = season ? season.change !== null : rows.some(row => row.change !== null);
  return (
    <dl className={styles.overview}>
      {record && <div>
        <dt>{season ? 'Season record' : career?.partial ? 'Tracked record' : 'All-time record'}</dt>
        <dd>{record.wins != null && record.losses != null ? <>
          <MatchRecord player={{ wins: record.wins, losses: record.losses }} />
          {record.wins + record.losses > 0 && <small>{formatWinRate(record.wins, record.losses)}</small>}
        </> : <small>Unavailable</small>}</dd>
      </div>}
      <div>
        <dt>{season ? 'Season rank change' : 'All-time rank change'}</dt>
        <dd>{start && end && compare
          ? <>#{start} <ArrowRight size={16} aria-label="to" /> #{end} <RankChange value={start - end} /></>
          : end ? <>#{end} <small>First rank</small></> : <small>Unranked</small>}</dd>
      </div>
      {season ? <div className={styles.seasonTier}>
        <dt>{season.id === 'live' ? 'Current tier' : 'Final tier'}</dt>
        <dd><SeasonTier season={season} /></dd>
      </div> : <div className={styles.peak}>
        <dt><Trophy size={15} aria-hidden />Peak season</dt>
        <dd>{peak ? <>#{peak.rank} <small>{peak.name}</small></> : <small>Unranked</small>}</dd>
      </div>}
    </dl>
  );
}

export function Performance({ data, season, onSelectSeason }: {
  data: PerformanceView;
  season?: Season;
  onSelectSeason(id: string): void;
}) {
  const { rows, career, opponents } = data;
  const highlights = season ? season.headToHead : career;
  const noGames = !rows[0].wins && !rows[0].losses;
  if (noGames && !career?.mostPlayed && rows.length === 1) {
    return <p className={styles.empty}>Play a ranked match to start tracking performance.</p>;
  }
  return (
    <div className={styles.performance}>
      <Overview data={data} season={season} />
      {!season && <table className={styles.seasons}>
        <caption className="sr-only">Rank compared with the previous ranked season. Select a season for head-to-head records.</caption>
        <thead><tr><th scope="col">Season</th><th scope="col">Rank</th><th scope="col">Record</th><th scope="col">Win rate</th></tr></thead>
        <tbody>{rows.map(row => {
          const { id, name, rank, wins, losses, change } = row;
          const rate = wins != null && losses != null && wins + losses ? formatWinRate(wins, losses) : '–';
          return <tr key={id}>
            <th scope="row"><div className={styles.season}>
              <button type="button" onClick={() => onSelectSeason(id)}>{name}</button>
              <SeasonTier season={row} />
            </div></th>
            <td>{rank > 0 ? <>#{rank} <RankChange value={change} /></> : '–'}</td>
            <td>{wins != null && losses != null ? <MatchRecord player={{ wins, losses }} /> : '–'}
              <small className={styles.mobileRate}>{rate}</small></td>
            <td>{rate}</td>
          </tr>;
        })}</tbody>
      </table>}
      <h2><Swords size={20} aria-hidden />Head-to-head <small>{season?.name ?? 'All time'}</small></h2>
      {highlights?.mostPlayed ? <>
        {highlights.partial && <p className={styles.note}>Only matches with recorded opponents are included. Some results are missing.</p>}
        <ul>
          <Rival category="mostPlayed" record={highlights.mostPlayed} players={opponents} />
          <Rival category="toughest" record={highlights.toughest} players={opponents} />
          <Rival category="favourite" record={highlights.favourite} players={opponents} />
        </ul>
      </> : <p className={styles.empty}>{season?.id === 'live' && noGames
        ? 'No ranked matches this season yet.'
        : 'Head-to-head records aren’t available for this period.'}</p>}
    </div>
  );
}
