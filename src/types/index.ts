export interface PlayerDeck {
  archetypeId: string;
  archetypeName: string;
  isMain: boolean; // Main deck for display
}

export type BackgroundView = 'card' | 'detail' | 'standings';

/** Whole percentages of the source image, measured from the top left. */
export interface BackgroundFocus {
  x: number;
  y: number;
  /** Magnification in whole percentages, from 100 to 300. */
  zoom?: number;
}

export interface BackgroundImage {
  url: string;
  focus?: BackgroundFocus;
}

export interface BackgroundSettings {
  focus?: BackgroundFocus;
  variants?: Partial<Record<BackgroundView, BackgroundImage>>;
}

export interface LadderPosition {
  tier: PlayerTier;
  lp: number;
}

export interface LpBreakdown {
  base: number;
  dominantWinBonus?: number;
  streakBonus?: number;
  bountyBonus?: number;
  catchUpBonus?: number;
  lossProtection?: number;
}

export interface LadderChange {
  before: LadderPosition | null;
  after: LadderPosition | null;
  breakdown?: LpBreakdown;
}

export interface PlayerRating {
  elo: number;
  peakElo: number;
  catchUpWinsLeft?: number;
  lastSeasonElo?: number;
  lastSeasonPeakElo?: number;
}

export const MATCH_SCORES = ['2-0', '2-1', '1-2', '0-2'] as const;
export type MatchScoreCounts = Record<typeof MATCH_SCORES[number], number>;

export interface OpponentRecord {
  id: string;
  name: string;
  wins: number;
  losses: number;
  scores?: MatchScoreCounts;
}

export interface CareerSummary {
  wins: number;
  losses: number;
  // Older profiles only have the three highlights until their next import.
  matchups?: OpponentRecord[];
  mostPlayed: OpponentRecord | null;
  toughest: OpponentRecord | null;
  favourite: OpponentRecord | null;
  partial: boolean;
}

export interface SeasonFinish {
  id: string;
  name: string;
  number?: number;
  headToHead?: CareerSummary;
  rank: number;
  // Older leagues sometimes retained only the previous rank and tier.
  tier?: PlayerTier;
  lp?: number;
  wins?: number;
  losses?: number;
}

export interface Player extends LadderPosition {
  ladderVersion: 1;
  id: string;
  userId?: string; // Firebase Auth user ID
  name: string;
  avatar: string;
  backgroundImageUrl?: string;
  backgroundSettings?: BackgroundSettings | null;
  rank: number;
  wins: number;
  losses: number;
  winRate: number;
  lastRankedAt?: number; // Epoch milliseconds at the start of this inactivity period
  migrationRank?: number; // Original standing among players tied after conversion
  locals: string[]; // Array of local IDs
  decks: PlayerDeck[]; // Array of player's decks
  mainDeck?: string; // Main deck archetype name for backward compatibility
  totalMatches: number;
  streak: number; // Current win/loss streak
  recentMatches: Match[];
  career?: CareerSummary;
  seasonStats?: CareerSummary;
  seasonHistory?: SeasonFinish[]; // Completed seasons, oldest first
  // Last season statistics
  lastSeasonTier?: PlayerTier;
  lastSeasonRank?: number; // Final rank from previous season
}

export interface Match {
  ladderVersion: 1;
  id: string;
  player1Id: string;
  player2Id: string;
  player1Name: string;
  player2Name: string;
  player1Deck: string;
  player2Deck: string;
  winnerId: string;
  player1Ladder?: LadderChange;
  player2Ladder?: LadderChange;
  date: Date;
  duration: number; // in minutes
  matchType: MatchType;
  winnerScore: number;
  loserScore: number;
}

export interface MatchRating {
  loserElo: number;
  winnerElo: number;
  eloChange: number;
  player1EloChange?: number;
  player2EloChange?: number;
  dominantWinBonus?: number;
  streakBonus?: number;
  bountyBonus?: number;
}

export interface MatchHistory {
  playerId: string;
  matches: Match[];
  totalMatches: number;
  wins: number;
  losses: number;
  winRate: number;
  averageMatchDuration: number;
}

export enum PlayerTier {
  WOOD = 'wood',
  IRON = 'iron',
  BRONZE = 'bronze',
  SILVER = 'silver',
  GOLD = 'gold',
  PLATINUM = 'platinum',
  EMERALD = 'emerald',
  DIAMOND = 'diamond',
  MASTER = 'master',
  GRANDMASTER = 'grandmaster',
  CHALLENGER = 'challenger'
}

export enum MatchType {
  RANKED = 'ranked',
  CASUAL = 'casual',
  TOURNAMENT = 'tournament'
}

export interface LeaderboardStats {
  totalPlayers: number;
  totalMatches: number;
  mostPlayedDeck: string;
}

export interface EloCalculation {
  newWinnerElo: number;
  newLoserElo: number;
  eloChange: number;
  dominantWinBonus?: number;
  streakBonus?: number;
  bountyBonus?: number;
}

export interface Local {
  id: string;
  name: string;
  location: string;
  description?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface DeckArchetype {
  id: string;
  name: string;
  description?: string;
  imageUrl?: string; // Archetype image URL
  bossMonsterImageUrl?: string; // Boss monster image for background
  backgroundSettings?: BackgroundSettings | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface Snapshot {
  ladderVersion: 1;
  id: string;
  name: string;
  number?: number;
  startDate: Date;
  endDate: Date;
  createdAt: Date;
  totalPlayers: number;
  players: Player[]; // Full player data at the time of snapshot
  metadata?: {
    totalMatches: number;
    mostPlayedDeck: string;
  };
}

export interface SeasonConfig {
  seasonNumber: number;
  seasonName: string;
  startDate: Date;
  endDate?: Date;
  resetElo?: number;
  resetTier?: PlayerTier;
  preservePeakElo?: boolean;
} 
