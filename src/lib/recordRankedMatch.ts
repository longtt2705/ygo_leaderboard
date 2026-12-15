import { collection, deleteField, doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { MatchType, type Match, type MatchRating, type Player } from '@/types';
import { getPlayerDecks } from './decks';
import { db } from './firebase';
import { readPlayersForUpdate, ratingForPlayer } from './firebaseService';
import { matchLadderChange, PLACEMENT_MATCHES, rankPlayers } from './ladder';
import { withLpBreakdown } from './lpBreakdown';
import { recordPerformance } from './playerPerformance';
import { calculateElo, getKFactor } from './utils';

export interface RankedMatchInput {
  player1Id: string;
  player2Id: string;
  player1Deck: string;
  player2Deck: string;
  winnerId: string;
  winnerScore: number;
  loserScore: number;
}

export function newRankedMatchId() {
  return doc(collection(db, 'matches')).id;
}

export async function recordRankedMatch(matchId: string, input: RankedMatchInput) {
  const { player1Id, player2Id, player1Deck, player2Deck, winnerId, winnerScore, loserScore } = input;
  if (!player1Id || !player2Id || player1Id === player2Id || ![player1Id, player2Id].includes(winnerId)) {
    throw new Error('Select two different duelists and the winner.');
  }
  if (![1, 2].includes(winnerScore) || ![0, 1].includes(loserScore) || winnerScore <= loserScore) {
    throw new Error('Choose a winning score of 1–0, 2–0 or 2–1.');
  }

  const matchRef = doc(db, 'matches', matchId);
  const firstRef = doc(db, 'players', player1Id);
  const secondRef = doc(db, 'players', player2Id);
  const firstRatingRef = doc(db, 'playerRatings', player1Id);
  const secondRatingRef = doc(db, 'playerRatings', player2Id);
  await runTransaction(db, async transaction => {
    const existing = await transaction.get(matchRef);
    if (existing.exists()) {
      const saved = existing.data();
      if (Object.entries(input).some(([field, value]) => saved[field] !== value)) {
        throw new Error('The earlier result was already recorded. Review it in match history before entering another match.');
      }
      return;
    }
    const [first, second, firstRating, secondRating] = await Promise.all([
      transaction.get(firstRef), transaction.get(secondRef),
      transaction.get(firstRatingRef), transaction.get(secondRatingRef),
    ]);
    if (!first.exists() || !second.exists()) throw new Error('One of these duelists is no longer available.');
    const player1 = first.data() as Player;
    const player2 = second.data() as Player;
    if (player1.ladderVersion !== 1 || player2.ladderVersion !== 1) {
      throw new Error('Convert both duelists to the LP ladder before recording a match.');
    }
    const hasDeck = (player: Player, name: string) => getPlayerDecks(player).some(deck => deck.archetypeName === name);
    if (!hasDeck(player1, player1Deck) || !hasDeck(player2, player2Deck)) {
      throw new Error('A deck list has changed. Reload the form and choose a saved deck for each duelist.');
    }

    const firstWon = winnerId === player1Id;
    const [winner, loser] = firstWon ? [player1, player2] : [player2, player1];
    const [winnerDoc, loserDoc] = firstWon ? [firstRating, secondRating] : [secondRating, firstRating];
    const winnerRating = ratingForPlayer(winner, winnerDoc.data());
    const loserRating = ratingForPlayer(loser, loserDoc.data());
    const kFactor = Math.max(getKFactor(winnerRating.elo, winner.totalMatches), getKFactor(loserRating.elo, loser.totalMatches));
    const asOf = Date.now();
    // Bounties use the pre-match standing, including any pending rank refresh.
    const loserId = firstWon ? player2Id : player1Id;
    const loserRank = loser.streak >= 3 && loser.totalMatches >= PLACEMENT_MATCHES
      ? rankPlayers(await readPlayersForUpdate(transaction), asOf).find(player => player.id === loserId)?.rank ?? 0
      : 0;
    const points = calculateElo(winnerRating.elo, loserRating.elo, kFactor, winnerScore, loserScore,
      Math.max(0, winner.streak ?? 0), Math.max(0, loser.streak ?? 0), loserRank, winner.totalMatches, loser.totalMatches);
    const gain = points.newWinnerElo - winnerRating.elo;
    const loss = points.newLoserElo - loserRating.elo;
    const winnerResult = matchLadderChange(winner, points.newWinnerElo, gain, asOf, winnerRating.catchUpWinsLeft);
    const loserResult = matchLadderChange(loser, points.newLoserElo, loss, asOf, loserRating.catchUpWinsLeft);
    const winnerLadder = withLpBreakdown(winnerResult.ladder, gain, points);
    const loserLadder = withLpBreakdown(loserResult.ladder, loss);
    const match: Omit<Match, 'id' | 'date'> = {
      ...input, ladderVersion: 1, player1Name: player1.name, player2Name: player2.name,
      player1Ladder: firstWon ? winnerLadder : loserLadder,
      player2Ladder: firstWon ? loserLadder : winnerLadder,
      duration: 30, matchType: MatchType.RANKED,
    };
    const matchRating: MatchRating = {
      winnerElo: winnerRating.elo, loserElo: loserRating.elo, eloChange: gain,
      player1EloChange: firstWon ? gain : loss, player2EloChange: firstWon ? loss : gain,
      dominantWinBonus: points.dominantWinBonus ?? 0, streakBonus: points.streakBonus ?? 0,
      bountyBonus: points.bountyBonus ?? 0,
    };
    const winnerStats = recordPerformance(winner, winnerDoc.get('opponents'), loserId, loser.name, true,
      winnerDoc.get('seasonOpponents'), input);
    const loserStats = recordPerformance(loser, loserDoc.get('opponents'), winnerId, winner.name, false,
      loserDoc.get('seasonOpponents'), input);
    transaction.set(matchRef, { ...match, date: serverTimestamp(), createdAt: serverTimestamp() });
    transaction.set(doc(db, 'matchRatings', matchId), matchRating);
    transaction.set(winnerDoc.ref, {
      opponents: winnerStats.opponents, seasonOpponents: winnerStats.seasonOpponents,
      elo: points.newWinnerElo, peakElo: Math.max(winnerRating.peakElo, points.newWinnerElo),
      catchUpWinsLeft: winnerResult.catchUpWinsLeft || deleteField(),
    }, { merge: true });
    transaction.set(loserDoc.ref, {
      opponents: loserStats.opponents, seasonOpponents: loserStats.seasonOpponents,
      elo: points.newLoserElo, peakElo: Math.max(loserRating.peakElo, loserRating.elo),
      catchUpWinsLeft: loserResult.catchUpWinsLeft || deleteField(),
    }, { merge: true });
    transaction.update(firstWon ? firstRef : secondRef, {
      career: winnerStats.career, seasonStats: winnerStats.seasonStats,
      ...winnerResult.ladder.after, lastRankedAt: asOf,
      wins: winner.wins + 1, totalMatches: winner.totalMatches + 1,
      winRate: Math.round(100 * (winner.wins + 1) / (winner.totalMatches + 1)),
      streak: Math.max(winner.streak ?? 0, 0) + 1, updatedAt: serverTimestamp(),
    });
    transaction.update(firstWon ? secondRef : firstRef, {
      career: loserStats.career, seasonStats: loserStats.seasonStats,
      ...loserResult.ladder.after, lastRankedAt: asOf,
      losses: loser.losses + 1, totalMatches: loser.totalMatches + 1,
      winRate: Math.round(100 * loser.wins / (loser.totalMatches + 1)),
      streak: Math.min(loser.streak ?? 0, 0) - 1, updatedAt: serverTimestamp(),
    });
  });
}
