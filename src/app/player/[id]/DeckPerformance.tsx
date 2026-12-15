import { useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Layers3 } from 'lucide-react';
import { ArtworkImage } from '@/components/ArtworkImage';
import { MatchRecord } from '@/components/DuelistIdentity';
import { getDeckArtwork } from '@/lib/deckArtwork';
import type { DeckRecord, DeckSummary } from '@/lib/deckPerformance';
import { formatWinRate } from '@/lib/utils';
import { MATCH_SCORES } from '@/types';
import { WinBar } from './Performance';
import styles from './profile.module.css';

type Deck = DeckSummary['decks'][number];

function matches(record: DeckRecord) {
  return record.wins + record.losses;
}

function ResultCells({ record }: { record: DeckRecord }) {
  return <>
    <td>{matches(record)}</td>
    <td><MatchRecord player={record} /></td>
    <td><div className={styles.rate}>
      <WinBar record={record} />
      <strong>{formatWinRate(record.wins, record.losses)}</strong>
    </div></td>
  </>;
}

function DeckRow({ deck, image }: { deck: Deck; image?: string }) {
  const [open, setOpen] = useState(false);
  const art = typeof image === 'string' ? image : getDeckArtwork(deck.name);
  const count = matches(deck);
  const unknown = count - deck.matchups.reduce((sum, row) => sum + matches(row), 0);
  const otherScores = count - MATCH_SCORES.reduce((sum, score) => sum + deck.scores[score], 0);
  return (
    <tbody>
      <tr className={styles.deckRow} data-open={open}>
        <th scope="row">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
            <ChevronRight size={16} aria-hidden />
            <span className={styles.deckArt} aria-hidden>
              <Layers3 size={18} />
              {art && <ArtworkImage key={art} variant="standings" sources={[{ url: art }]} />}
            </span>
            <span>{deck.name}<small>{count} {count === 1 ? 'match' : 'matches'}</small></span>
          </button>
        </th>
        <ResultCells record={deck} />
      </tr>
      {open && <>
        <tr className={styles.deckScores}>
          <td colSpan={4}>
            <dl aria-label={`${deck.name} score breakdown`}>
              {MATCH_SCORES.map(score => <div key={score}>
                <dt data-win={score.startsWith('2')}>{score.replace('-', '–')}</dt>
                <dd>{deck.scores[score]}</dd>
              </div>)}
              {otherScores > 0 && <div><dt>Other</dt><dd>{otherScores}</dd></div>}
            </dl>
          </td>
        </tr>
        {deck.matchups.map(opponent => <tr className={styles.opposing} key={opponent.name}>
          <th scope="row"><span>vs</span> {opponent.name}
            <small>{matches(opponent)} {matches(opponent) === 1 ? 'match' : 'matches'}</small>
          </th>
          <ResultCells record={opponent} />
        </tr>)}
        {unknown > 0 && <tr className={styles.opposing}>
          <td colSpan={4}>Opponent’s deck missing in {unknown} {unknown === 1 ? 'match' : 'matches'}.</td>
        </tr>}
      </>}
    </tbody>
  );
}

const sortValues = {
  matches,
  rate: (row: DeckRecord) => row.wins / matches(row),
};

export function DeckPerformance({ data, artwork }: { data: DeckSummary; artwork: Record<string, string> }) {
  const [sort, setSort] = useState<{ column: keyof typeof sortValues; descending: boolean }>({
    column: 'matches', descending: true,
  });
  const { decks, unrecorded } = data;
  const value = sortValues[sort.column];
  const sorted = [...decks].sort((a, b) => (value(b) - value(a)) * (sort.descending ? 1 : -1));

  function sortHeader(column: keyof typeof sortValues, label: string) {
    const active = column === sort.column;
    const Icon = !active ? ArrowUpDown : sort.descending ? ArrowDown : ArrowUp;
    return <th scope="col" aria-sort={active ? sort.descending ? 'descending' : 'ascending' : undefined}>
      <button type="button" onClick={() => setSort({ column, descending: !active || !sort.descending })}>
        {label}<Icon size={13} aria-hidden />
      </button>
    </th>;
  }

  if (!decks.length) return <p className={styles.empty}>
    {unrecorded
      ? `No deck names recorded in ${unrecorded} ranked ${unrecorded === 1 ? 'match' : 'matches'}.`
      : 'No ranked matches in this period.'}
  </p>;
  return (
    <div className={styles.performance}>
      <table className={styles.deckTable}>
        <caption className="sr-only">Ranked results by deck. Expand a deck for match scores and opposing decks.</caption>
        <thead><tr>
          <th scope="col">Decks played ({decks.length})</th>
          {sortHeader('matches', 'Ranked matches')}
          <th scope="col">Record</th>
          {sortHeader('rate', 'Win rate')}
        </tr></thead>
        {sorted.map(deck => <DeckRow key={deck.name} deck={deck} image={artwork[deck.name.toLowerCase()]} />)}
      </table>
      {unrecorded > 0 && <p className={styles.scoreNote}>
        {unrecorded} ranked {unrecorded === 1 ? 'match is' : 'matches are'} excluded because the player’s deck wasn’t recorded.
      </p>}
    </div>
  );
}
