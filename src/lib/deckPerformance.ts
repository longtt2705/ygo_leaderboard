import { MatchType, type Match, type MatchScoreCounts } from '@/types';
import { recordedDeckName } from './decks';
import { scoreKey } from './playerPerformance';

type DeckMatch = Pick<Match, 'player1Id' | 'player2Id' | 'winnerId'> &
  Partial<Pick<Match, 'player1Deck' | 'player2Deck' | 'matchType' | 'winnerScore' | 'loserScore'>>;

export interface DeckRecord {
  name: string;
  wins: number;
  losses: number;
}

interface DeckResults extends DeckRecord {
  scores: MatchScoreCounts;
  matchups: Map<string, DeckRecord>;
}

function mostPlayedFirst(a: DeckRecord, b: DeckRecord) {
  return (b.wins + b.losses) - (a.wins + a.losses) || a.name.localeCompare(b.name, 'en');
}

// The roster can change between matches. Both deck names come from the match itself.
export function summarizeDecks(playerId: string, matches: readonly DeckMatch[]) {
  const records = new Map<string, DeckResults>();
  let unrecorded = 0;
  for (const match of matches) {
    const { player1Id, player2Id, winnerId, matchType } = match;
    if ((matchType && matchType !== MatchType.RANKED) || typeof player1Id !== 'string' || typeof player2Id !== 'string' ||
        !player1Id || !player2Id || player1Id === player2Id ||
        (playerId !== player1Id && playerId !== player2Id) || (winnerId !== player1Id && winnerId !== player2Id)) continue;

    const first = playerId === player1Id;
    const name = recordedDeckName(first ? match.player1Deck : match.player2Deck);
    if (!name) {
      unrecorded++;
      continue;
    }
    const key = name.toLowerCase();
    const deck = records.get(key) ?? {
      name, wins: 0, losses: 0, scores: { '2-0': 0, '2-1': 0, '1-2': 0, '0-2': 0 },
      matchups: new Map<string, DeckRecord>(),
    };
    const won = winnerId === playerId;
    const outcome = won ? 'wins' : 'losses';
    deck[outcome]++;
    const score = scoreKey(won, match);
    if (score) deck.scores[score]++;
    records.set(key, deck);

    const opposing = recordedDeckName(first ? match.player2Deck : match.player1Deck);
    if (!opposing) continue;
    const opponentKey = opposing.toLowerCase();
    const matchup = deck.matchups.get(opponentKey) ?? { name: opposing, wins: 0, losses: 0 };
    matchup[outcome]++;
    deck.matchups.set(opponentKey, matchup);
  }
  const decks = Array.from(records.values(), deck => ({
    ...deck, matchups: Array.from(deck.matchups.values()).sort(mostPlayedFirst),
  })).sort(mostPlayedFirst);
  return { decks, unrecorded };
}

export type DeckSummary = ReturnType<typeof summarizeDecks>;
