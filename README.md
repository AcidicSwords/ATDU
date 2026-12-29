# ATDU · Agency Through Deterministic Uncertainty

ATDU is a local-first Progressive Web App for binding a finite set of binary Wagers, resolving one Day at a time, and retaining the exact result in an append-only Ledger.

## Product surfaces

Four surfaces carry the procedure.

- **Wagers** defines, revises, retires, and restores bounded Wagers.
- **Today** reconciles the bound Day. `You decide` offers both Sides. `Coin decided` presents the fixed reading. Either can become Null if availability changes.
- **Coin** reviews Tomorrow's availability and commits the next Day through one deliberate gesture. The result is generated and persisted before its staged reveal.
- **Ledger** shows immutable history, newest Day first.

**Rules** is a secondary utility containing the exact distributions, memory mechanism, constructor grammar, Null behavior, and convergence simulation.

## Reading the Day

The Side and the authority to decide it are separate. Both letters use equal controls and matched brightness. A single line marks Open and a double line marks Constrained. An outlined letter shows a reading or reference. A filled letter shows a supplied or fixed Side. A dashed frame and ∅ mean Null.

Open leaves the choice to the participant. The first Constrained Side is also supplied by the participant, even after a run of Open entries. It remains Constrained. Once that Side is recorded, a Constrained result takes an independent fair toss between Last Side and Last Constrained Side, even when they agree. The Coin inverts the referenced Side.

Only a recorded Side changes memory. Open updates Last Side. Constrained updates both references. Revisions and retirement keep the Code and its history. A Day keeps the definition it bound.

## Interactions

- While defining a Wager, both readings update from the same terms. A draft stays in memory when you visit another surface or open Rules. Closing the editor, cancelling or reloading discards an unbound draft.
- Today saves each resolution in order. After the last save, a short pause lets the Side settle before Coin opens. A new interaction interrupts the handoff. Returning from a blocked Flip brings the first unresolved Wager into view. Authored choices remain revisable until commitment. Retiring the last Wager leaves an already bound Day to be reconciled and recorded.
- Lift the Coin and release past the mark. To lift without dragging, tap the Coin or the chevrons, then choose Flip or Cancel. On a keyboard, the arrow keys adjust the lift, End raises it fully and Escape lowers it. Enter or Space lifts the Coin when down and commits when armed. Leaving the page or opening Rules drops an uncommitted grip.
- Each live toss turns the Coin and stops one reel. The first reveals the Condition. A second, when due, reveals the reference. The Day and Side match the source in the Ledger. The inversion then uses the readings bound for the new Day. The faces carry no A or B value. The motion, sound and gesture cannot affect the draw.
- Tap or click the stage to advance, or choose Show ticket for the saved result. Reduced motion keeps the sequence and removes the moving Coin and reels.
- In the Ledger, select a column to inspect memory. Select either reference to read its source Day. A Code retains its column and memory even in an older record with no definition. Select an entry to read its bound Scope and revision. The arrow keys move across a Day or along a Wager. From a Code heading, press Down to reach the newest entry for that Wager. Press Up from there to return to the heading. Enter opens an entry and Escape closes it.

## Canonical data model

One versioned `AppStateV3` is authoritative in local storage. It contains the current Wager definitions, bound Day, append-only Ledger, Tomorrow availability declarations, and any pending reveal receipt.

A Wager stores only:

```text
code · scope · constructor · variables · revision · retired
```

Its two complete Side readings are derived from the constructor and shared variables wherever they are displayed. Active Days and Ledger records retain immutable definition snapshots, so later revisions or retirement never rewrite history.

The four constructors derive these exact pairs.

- `DO X / DO NOT DO X`
- `X THROUGH Y / X THROUGH Z`
- `X AT MOST Y / X AT LEAST Y`
- `X BEFORE Y / X AFTER Y`

Validation normalizes whitespace and Unicode, enforces bounded lengths and unique codes, requires every constructor variable, rejects identical Route terms, and verifies every hydrated or migrated boundary. The participant determines the meaning of the terms.

Existing `atdu2-*` data migrates without rewriting the old keys. Canonical definitions are converted directly. Losslessly parseable legacy Side pairs are rebound to the grammar. Unparseable active definitions remain read-only historical snapshots and must be rebound or retired before another Coin event.

## Commitment and recovery

At the nightly boundary, ATDU validates and writes the reconciled Day, generated Tomorrow, definition snapshots, upcoming availability, and reveal receipt as one state transition. The reveal begins after that write. Refreshing during disclosure returns to the fixed Tomorrow Ticket.

Null before Coin bypasses both tosses and is fixed for the Day. Null today suspends the comparison if availability changes later. Restoring it brings back a fixed Side or reopens an authored choice. Both kinds of Null leave memory unchanged.

### Multiple tabs

Tabs in the same browser storage partition share one history. Each edit must match the saved revision and the exact state on which it was made. A short IndexedDB read/write transaction serializes writers. It stores only the latest revision number, so even a tab whose local storage cache is behind cannot issue another Flip for the same state. The sole record of the Wagers, Day, Ledger and pending Ticket remains `atdu3-state`.

A conflicting action stops before drawing. Tabs refresh on changes and when returning to the page. An incoming Ticket stays covered until requested or acknowledged. Only the tab that made the Flip plays the toss. An unrelated update leaves a draft in place. Revising or retiring the same Wager elsewhere keeps the draft readable and blocks binding it over the new definition.

When upgrading from a build without this guard, refresh any other open copies once. Browser profiles, devices and separate origins have independent histories.

## Run and verify

```bash
npm install
npm run dev
```

Run the full production check with the following command.

```bash
npm run check
```

This runs ESLint, the unit and contract suite, and the production PWA build. For browser coverage, install Playwright’s Chromium with `npx playwright install chromium` and run `npm run test:e2e`. Use `PLAYWRIGHT_CHANNEL=msedge` to run against an installed Edge instead.

The `workbox-build@7.4.1` override selects a patched `glob` for build-time file discovery. Check the generated precache when updating Workbox. Each install icon is already covered by the PNG pattern.

Use `npm run dev:host` or `npm run preview:host` to expose the app to another device on the same network.

## GitHub Pages

The workflow at `.github/workflows/pages.yml` builds `dist/` and deploys it when explicitly run by the repository's configured trigger. Set `VITE_BASE_PATH=/` for a custom domain or `/ATDU/` for repository Pages.

## Local data

- State is stored in the current browser profile and device.
- Clearing site data resets that local state.
- If a save is refused or tabs cannot coordinate, existing history remains readable. The attempted edit stays uncommitted. A saved Ticket remains available until acknowledgement succeeds. If saved data cannot be read without discarding records or reopening a choice, ATDU leaves the stored bytes alone.
- When storage is unavailable on a first visit, a warning identifies a temporary tab. Its changes disappear on reload or close and never replace a saved history.

Hanken Grotesk and Newsreader are bundled for offline use. Their SIL Open Font Licenses are in `public/fonts/`.
