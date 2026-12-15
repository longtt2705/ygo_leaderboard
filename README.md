# Yu-Gi-Oh! Leaderboard 🃏

A modern, competitive ranking system for local Yu-Gi-Oh! tournaments and matches. Built with Next.js 15, TypeScript, and Tailwind CSS, inspired by popular MOBA game leaderboards.

## ✨ Features

### 🏆 Core Functionality
- **Dynamic Leaderboard**: Live standings by tier and LP, including inactivity demotions
- **Player Profiles**: Detailed individual statistics, match history, and deck information
- **Tier System**: 11 tiers from Wood to Challenger
- **Match History**: Comprehensive tracking of wins, losses, and LP changes
- **Deck Archetypes**: Support for popular Yu-Gi-Oh! deck types

### 🎨 User Interface
- **Modern Dark Theme**: Sleek, gaming-inspired UI design
- **Responsive Layout**: Optimized for desktop, tablet, and mobile devices
- **Interactive Components**: Hover effects, animations, and smooth transitions
- **Professional Typography**: Clean, readable fonts with proper hierarchy

### 📊 Statistics & Analytics
- **Private Elo**: Admins can view ratings in player details
- **Win Rate Tracking**: Visual progress bars and percentage displays
- **Streak Indicators**: Current winning/losing streaks
- **Peak Rating**: Historical highest rating achievement
- **Regional Divisions**: Support for different geographic regions

## 🛠️ Technology Stack

- **Framework**: [Next.js 15](https://nextjs.org/) with App Router
- **Language**: [TypeScript](https://www.typescriptlang.org/) for type safety
- **Styling**: [Tailwind CSS](https://tailwindcss.com/) for utility-first styling
- **UI Components**: [Radix UI](https://www.radix-ui.com/) for accessible components
- **Icons**: [Lucide React](https://lucide.dev/) for beautiful icons
- **Deployment Ready**: Optimized for Vercel deployment

## 🚀 Getting Started

### Prerequisites
- Node.js 18.16.0 or higher
- npm or yarn package manager

### Installation

1. **Clone the repository**
   ```bash
   git clone <your-repo-url>
   cd yugioh-leaderboard
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Run the development server**
   ```bash
   npm run dev
   ```

4. **Open your browser**
   Navigate to [http://localhost:3000](http://localhost:3000)

### Build for Production
```bash
npm run build
npm start
```

## 🎮 Usage

### Main Leaderboard
- View the current #1 ranked player with detailed statistics
- View contender cards for the players ranked second and third
- Browse the table for ranks 4 and below and players completing placement matches

### Player Profiles
- Click on any player name or avatar to view their detailed profile
- See comprehensive match history with win/loss records
- See base LP, each earned bonus, loss protection and tier changes in recorded matches
- Open **Decks** to compare ranked match counts, records and win rates for every deck the player has used
- Open **Performance** beside **Recent matches** to compare seasons and head-to-head records

**Decks** opens on **All time**. Choose **Current season** when the league has a saved start date. Sort by **Ranked matches** or **Win rate**, then expand a deck to see score counts and records against opposing decks. The tab uses the deck names saved with each result, including decks that have left the roster. It counts matches without a recorded deck separately. Results load on first opening the tab and cover the player's full published ranked history, including legacy results without a match type.

Performance opens on **Current season**. Choose a numbered season to see its record, rank change, tier and head-to-head results. Choose **All time** to compare seasons and view career totals. **All opponents** lists everyone the player faced in that period, most played first, with match counts, wins, losses and win rates. The 2–0, 2–1, 1–2 and 0–2 columns count results from the profile player’s perspective. Other scores count toward the record only. Switching periods uses the saved summaries without querying Firestore.

Each rank change compares a season's final or live rank with the previous ranked season. All-time movement runs from the earliest saved rank to the latest. Placements are skipped. The peak season is the best rank, with ties going to the higher ladder position and then the more recent season.

The all-time record counts recorded ranked matches. Most played is the opponent faced most often. Toughest opponent is the largest deficit in wins against a single opponent, and favourite prey is the largest lead. Tied margins favour more matches, then player ID. An even record qualifies for neither. Select an opponent to open their profile.

New results and season resets save these summaries in the existing transactions. See [importing earlier results](FIREBASE_SETUP.md#player-performance) for leagues with existing matches or archives.

### Archetype catalog

Deck suggestions use the names from the [YGOPRODeck archetype API](https://ygoprodeck.com/api-guide/#all-card-archetypes). The **Sync archetype catalog** GitHub Actions workflow runs daily at 03:17 UTC and can also be run from the Actions tab. It publishes changed names to `archetypes.json` at the root of the dedicated `archetype-data` branch. The workflow needs repository contents write access. A failed download, invalid name, empty list, or loss of more than 10% of the previous names aborts publication.

`GET /api/archetypes` returns a JSON array of names. It caches the validated publication for an hour and serves the bundled seed if there is no available cached publication. To verify the sync locally, run `node scripts/sync-archetypes.mjs /tmp/archetypes.json` and compare the output with `src/data/archetypes.json`. Admins can open **Deck Archetypes** to save shared artwork on a synced or custom archetype. These settings live in Firestore and survive catalog refreshes.

### Navigation
- Use the navigation buttons to move between views
- All components are fully interactive and responsive

## 📁 Project Structure

```
yugioh-leaderboard/
├── src/
│   ├── app/                    # Next.js App Router pages
│   │   ├── player/[id]/       # Dynamic player profile pages
│   │   ├── globals.css        # Global styles and themes
│   │   ├── layout.tsx         # Root layout component
│   │   └── page.tsx           # Main leaderboard page
│   ├── components/            # Reusable UI components
│   │   ├── ui/               # Base UI components (Avatar, etc.)
│   │   ├── TopPlayer.tsx     # Featured #1 player component
│   │   ├── FeaturedPlayers.tsx # Top contender cards
│   │   └── LeaderboardTable.tsx # Main rankings table
│   ├── lib/                  # Utility functions and data
│   │   ├── utils.ts          # Helper functions and ELO calculations
│   │   └── mockData.ts       # Sample data for development
│   └── types/                # TypeScript type definitions
│       └── index.ts          # Interface definitions
├── public/                   # Static assets
├── package.json             # Dependencies and scripts
└── README.md               # This file
```

## Ranked ladder

The fifth ranked match places a duelist. Wood through Diamond promote at 100 LP and carry excess points into the next tier. A loss from positive LP stops at zero. At zero, a further LP deduction drops the player one tier and applies the deduction from 100 LP. Wood has a floor of zero.

Master, Grandmaster and Challenger share a cumulative LP pool with thresholds of 0, 200 and 400. Crossing either upper threshold changes the title immediately. Losing LP from Master 0 LP returns the duelist to Diamond. Ranked results start with each player's signed Elo adjustment, including the winner's bonuses.

Recent matches shows the net LP change and, when recorded, the base LP and separate 2–0, streak, bounty and catch-up bonuses. The base includes rounding and any minimum award. Loss protection shows how much of a deduction the cap or zero floor prevented. Placements have no starting LP to compare. The profile reads these amounts from the public match document. Elo ratings remain private. See [backfilling LP breakdowns](FIREBASE_SETUP.md#backfill-lp-breakdowns) for existing matches.

Every 14 full days since the last ranked match costs one tier down to Wood. The player keeps progress within the tier up to the destination tier's maximum. Inactivity leaves private Elo intact. Archived standings preserve the positions at the time of the snapshot.

After placements, players who start a ranked match below their private Elo tier can earn catch-up LP by winning. A one-tier gap takes up to two wins to close. A larger gap takes up to three. Each win awards normal LP first. The bonus equals the remaining LP needed to reach the updated Elo tier divided by the wins left, rounded up. It stops at that tier and never changes Elo. A new inactivity demotion starts a fresh recovery.

Loss protection uses the gap at the start of each match, after any inactivity demotion. Players one tier below their Elo tier lose at most 5 LP. Two tiers below, they lose at most 1 LP. Three or more tiers below, they lose no LP, even at zero. Players at or above their Elo tier lose LP as usual. Losses always reduce private Elo normally and never use up a recovery win.

During conversion, 1,500 Elo in Gold becomes Gold 50 LP and 2,830 Elo in Challenger becomes Challenger 830 LP. The migration determines each player's last ranked match and previews the effective standings before an operator applies the changes. See the [Firebase setup and migration guide](FIREBASE_SETUP.md).

## 🎯 Future Enhancements

- **Database Integration**: Replace mock data with real database
- **User Authentication**: Login system for players
- **Tournament Brackets**: Structured tournament organization
- **Live Match Updates**: Real-time match result reporting
- **Advanced Statistics**: More detailed analytics and charts
- **Mobile App**: Native mobile application
- **API Endpoints**: RESTful API for external integrations

## 🤝 Contributing

Contributions are welcome! Please feel free to submit pull requests or open issues for:
- Bug fixes
- Feature requests
- UI/UX improvements
- Performance optimizations
- Documentation updates

## 📄 License

This project is created for educational and local tournament use. Feel free to fork and modify for your own Yu-Gi-Oh! community.

## 🙏 Acknowledgments

- Inspired by League of Legends and other competitive game leaderboards
- Built with modern web development best practices
- Designed for the Yu-Gi-Oh! trading card game community

---

**Happy Dueling!** 🃏✨
# ygo_leaderboard
