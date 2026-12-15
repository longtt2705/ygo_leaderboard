# Firebase Setup Guide

## Prerequisites
- A Google account
- Node.js installed on your machine

## Step 1: Create Firebase Project

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Click "Create a project"
3. Enter project name: `yugioh-leaderboard` (or your preferred name)
4. Disable Google Analytics (optional for this project)
5. Click "Create project"

## Step 2: Enable Authentication

1. In your Firebase project, go to **Authentication** in the left sidebar
2. Click "Get started"
3. Go to the **Sign-in method** tab
4. Enable the following providers:
   - **Email/Password**: Click and toggle "Enable"
   - **Google**: Click, toggle "Enable", and add your project support email

## Step 3: Create Firestore Database

1. Go to **Firestore Database** in the left sidebar
2. Click "Create database"
3. Choose production mode and deploy the repository rules in Step 7.
4. Select your preferred location
5. Click "Done"

## Step 4: Get Firebase Configuration

1. Go to **Project Settings** (gear icon in sidebar)
2. Scroll down to "Your apps" section
3. Click the web icon `</>`
4. Register your app with name: `yugioh-leaderboard-admin`
5. Copy the configuration object

## Step 5: Configure Environment Variables

1. In your project root, copy `.env.local.example` to `.env.local`:
   ```bash
   cp .env.local.example .env.local
   ```

2. Fill in your Firebase configuration in `.env.local`:
   ```env
   NEXT_PUBLIC_FIREBASE_API_KEY=your_api_key_here
   NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your_project_id.firebaseapp.com
   NEXT_PUBLIC_FIREBASE_PROJECT_ID=your_project_id
   NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your_project_id.appspot.com
   NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
   NEXT_PUBLIC_FIREBASE_APP_ID=your_app_id
   ```

## Step 6: Create Admin User

Create a Firebase Authentication account for the organizer using either method below.

### Option 1: Using Firebase Console
1. Go to **Authentication** > **Users**
2. Click "Add user"
3. Enter your admin email and password
4. Click "Add user"

### Option 2: Using Google Sign-in
1. Just use the "Sign in with Google" button on the login page
2. Your Google account will be automatically added

### Grant organizer access

In the Firebase console or with trusted Admin SDK credentials, create an empty document at `admins/<Firebase Authentication UID>` for each organizer. The document's existence grants admin access, including Elo details. Removing it revokes that access. Other signed-in accounts can maintain their own profile.

### Link an existing duelist to a sign-in

An organizer with Firestore project access can link an existing leaderboard entry. Players can find their Firebase account ID in **My profile → Link my existing duelist to this account**.

1. Verify the player’s identity and the public profile they use for matches. Confirm their account ID against the user in Firebase Authentication.
2. In Firestore, open the `players` collection and the document whose ID is the last segment of the player’s public `/player/<id>` URL. Check that its existing `userId` is empty or absent, and query `players` for documents with `userId` equal to the intended UID. Also check for a legacy player document whose ID is that UID. Resolve a conflicting association with the affected players before making changes.
3. Set the existing document’s `userId` string to the verified Firebase UID. This keeps its player ID, recorded matches, and standings together.
4. Ask the player to select **Check for a linked profile** in My profile or reload the page.

## Step 7. Deploy rules and migrate existing data

Install the Firebase CLI and authenticate with project access. Use Application Default Credentials for the migration script, for example by running `gcloud auth application-default login` with an account that has Firestore data access. Set `PROJECT_ID` to the exact target project.

1. Run a read-only preview. This scans the players, matches and snapshots collections, validates conversions and reports document counts. Compare each player’s existing rank and tier with their starting LP and projected standing after inactivity. Placement players have no published standing. Retain a Firestore export or existing backup before changing production data.

   ```bash
   npx tsx scripts/migrate-ladder.ts --project "$PROJECT_ID"
   ```

2. Deploy the checked-in rules and indexes before converting data or releasing the new client. Wait for the composite indexes to finish building. The rules publish versioned ladder documents and keep older rows private during the transition. The previous client will lose access to its legacy queries.

   ```bash
   firebase deploy --only firestore:rules,firestore:indexes --project "$PROJECT_ID"
   ```

3. Convert the target project. During this window, pause other Admin SDK imports or direct console edits. The migration locks application writes to players, matches, snapshots and the current season. Each public row and its private rating copy commit in one transaction. An interrupted run can resume with the same command and the original cutover time. If the script reports a document conflict, inspect that document and its private counterpart before retrying.

   ```bash
   npx tsx scripts/migrate-ladder.ts --project "$PROJECT_ID" --apply
   npx tsx scripts/migrate-ladder.ts --project "$PROJECT_ID"
   ```

4. Confirm the preview reports zero pending rows and `settings/ladderMigration.status` is `complete`. Release the updated client. Check a public leaderboard and an organizer's Elo detail panel. On an empty project with no historical players, matches or snapshots, deploying the rules/indexes and granting the organizer role is sufficient.

The migration preserves stored tiers and converts progress within each tier to LP. It reconstructs the old standing for tied players and preserves stored archive order and ranks. Inactivity starts at the most recent dated ranked match in either seat, or at cutover when the history has no qualifying result. Older matches keep their recorded scores. Public LP changes are recorded starting with the new ladder.

Private Elo is stored in `playerRatings`, `matchRatings` and `snapshotRatings`. Public list queries on `players`, `matches` and `snapshots` must include `where('ladderVersion', '==', 1)`. Owners can edit display fields on their own profile. Match results, rank data, archives and rating writes require an organizer. Only trusted project operators can grant organizers or manage the migration lock.

### Player performance

Deploy the updated Firestore rules **before** releasing the app or importing performance data. Older rules reject the new player fields, which would block match saves and season resets.

```bash
firebase deploy --only firestore:rules --project "$PROJECT_ID"
```

The match transaction keeps all-time and current-season opponent counters in `playerRatings.opponents` and `playerRatings.seasonOpponents`. Each public summary in `career` and `seasonStats` includes three highlights and a `matchups` list containing opponent ID, name, wins, losses and best-of-three score counts. Season resets save the season number, final standing and head-to-head summary in `seasonHistory` before clearing the current counters, even when the organizer skips the snapshot. The profile uses the existing roster read. Elo stays private. No additional indexes are required.

For existing leagues, use the Admin SDK credentials from Step 7. The following read-only preview lists snapshots and counts the proposed updates.

```bash
npx tsx scripts/backfill-player-performance.ts --project "$PROJECT_ID"
```

Select only completed seasons, excluding manual backups. Supply the full comma-separated list of snapshot IDs in chronological order, oldest first. Replace the example IDs below. For older snapshots without a season number or a title such as “Season 2”, the importer assigns numbers in this order. Omit `--seasons` to rebuild all-time and current-season stats while leaving archived results alone.

```bash
npx tsx scripts/backfill-player-performance.ts --project "$PROJECT_ID" --seasons ID1,ID2 --apply
```

Each run reads published players, opponent counters, the current season setting, published matches and the selected snapshots. Only changed fields are written. Running the same command again updates the selected finishes without duplicating results. If a concurrent edit interrupts the import, rerun it. A nonzero `missingRatings` count means a player with recorded matches lacks a private rating document. Repair the missing ratings before retrying that player's career import.

Matches that fall in overlapping archive windows count only toward the all-time total. A match at the exact handoff belongs to the newer season. A partial replay preserves a complete archived summary with matching totals. If the preview reports `unknownSeasonStart`, the import leaves private season counters untouched. It can still fill a missing public matchup list when saved counters exactly reproduce the current record and any existing highlights. Otherwise verify the season start before rebuilding. The profile marks incomplete matchup data and never substitutes all-time opponents for a missing season.

The import counts ranked matches and legacy results with no match type. Manual win/loss edits do not create head-to-head results. Rerun the import after editing or importing historical matches outside the ranked match form. Until the import, older profiles can show a partial record. When only the previous rank survives, its unknown stats stay blank.

### Backfill LP breakdowns

After deploying the updated rules and app, new ranked results include public LP details. To restore those details for matches already played on the LP ladder, use the Admin SDK credentials and project ID from Step 7. Preview the counts first.

```bash
npx tsx scripts/backfill-lp-breakdowns.ts --project "$PROJECT_ID"
```

The preview reads versioned matches and the saved adjustments for matches missing a breakdown. It reports how many matches and individual player breakdowns can be updated. `skippedSeats` counts players whose saved adjustments are missing or inconsistent. Pre-ladder matches and placements have no LP change to restore.

Apply the updates and repeat the preview to verify that no eligible matches remain.

```bash
npx tsx scripts/backfill-lp-breakdowns.ts --project "$PROJECT_ID" --apply
npx tsx scripts/backfill-lp-breakdowns.ts --project "$PROJECT_ID"
```

The script writes only missing `player1Ladder.breakdown` and `player2Ladder.breakdown` fields. It preserves existing breakdowns, results, standings and private ratings. If a match changes during the run, the write fails and you can rerun the script.

## Step 8. Run the application

`npm run dev` connects to the Firebase project configured in `.env.local`. For local UI testing without using that project's quota, start the Firebase emulators in one terminal and the app in another.

```bash
firebase emulators:start --only auth,firestore --project demo-ladder
```

```bash
NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true npm run dev
```

This development-only mode uses a separate `demo-ladder` project for both the browser and server. It starts with an empty database unless you import emulator data. Stopping the emulators leaves the app disconnected until they restart. Restart the app without the flag to use your configured Firebase project again.

To use your configured project directly, run

```bash
npm run dev
```

To exercise migration and access control locally, use a demo project and the Firestore emulator.

```bash
firebase emulators:exec --only firestore --project demo-ladder 'npx tsx --test scripts/ladder-migration.test.ts'
```

If a deployed query reports a missing index, check the index build status in Firestore. For a permission error, check the deployed rules, the user's `admins/<uid>` document for organizer actions, and the migration status.
