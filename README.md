# ATDU · Agency Through Deterministic Uncertainty

ATDU is an offline web app. Each wager has two sides, A and B. When you start a day, each included wager shows either one assigned side or two sides to choose from.

## Using ATDU

1. In **Wagers**, select **New wager**. Give it a short code, specify when it applies and choose a structure. Check both sides in the preview before saving.
2. In **Coin**, skip a wager if it won’t apply or if either side is unavailable. Drag the coin up past the marks and release it, or tap it and select **Flip**.
3. Select **Next** to advance through the results or **Show results** to see them all at once. **Go to Today** opens the current day.
4. In **Today**, choose one side wherever two appear. When every wager has a side or has been skipped, **Coin** opens. You can return to **Today** to change a selection until you record the day.
5. Starting the next day records the current one in **Ledger**. Select a cell to see the wager as it was that day. Select a column heading to see its most recent entries.

The current day stays open until you record it, even past midnight. If you skip every wager, **Start day** opens the day without any tosses. If you retire the last wager, **Record** saves the current day without starting another.

### Writing a wager

| Structure | A | B | What to enter |
| --- | --- | --- | --- |
| Enactment | Do X | Do not do X | An activity that fits after “do” |
| Route | X through Y | X through Z | A result and two different ways to get it |
| Range | X at most Y | X at least Y | What to measure and the amount, including units |
| Precedence | X before Y | X after Y | An action or event and a time or event to compare it with |

A letter stands for the same words on both sides. In Range, the exact amount satisfies both sides. In Precedence, simultaneous events satisfy neither.

Codes use one or two letters or digits. Each scope and each term can contain up to 72 characters. The editor normalizes Unicode and spacing. Your draft stays open while you visit other parts of the app. Cancel, close or reload to discard the draft.

Edits take effect the next time you start a day. The current day and earlier entries keep their wording. Retiring a wager keeps its code and history. Restoring it makes it available for the next day.

### Skipping a wager

- **Skip** before the flip leaves the wager out for that day. It gets no tosses.
- **Skip today** is available if circumstances change after the flip. **Undo skip** restores an assigned side or lets you choose again.

Skipped entries appear as **∅**. Later tosses ignore them.

### Reading the ledger

The first letter records the coin face, O or C. The second records the side, A or B. Either face can lead to either side.

| Entries | First toss | Available sides |
| --- | --- | --- |
| OA, OB | O · Open | Both |
| CA, CB | C · Coin | Both for the first recorded C, then one |

Each included wager gets a fair first toss. Once a wager has a C entry, each later C gets a second independent toss. It selects either the last recorded side or the side from the last C entry, with equal probability even when the two are the same. The wager gets the opposite side.

**Rules** includes a simulation. If the probability of choosing A whenever both sides are available is fixed at *p*, with no skips, the long-run fraction of A is `(2 + 3p) / 7`. The simulation runs separately from saved wagers.

**Export** downloads a text file with current wager definitions and a list of entries, newest first. It uses the same codes as the ledger. `r` followed by a number identifies the revision.

### Controls

- With the coin focused, use the arrow keys to adjust its height, End to raise it fully and Escape to lower it. Enter or Space raises the coin. Press again to confirm. Opening Rules or leaving the page cancels an unfinished gesture.
- During a flip, tap the display to advance or press Escape to show all results. Reduced motion keeps the coin still.
- In the ledger, the arrow keys move between entries. From a column heading, press Down for its newest entry. Enter opens an entry and Escape closes it.

## Storage and recovery

ATDU saves data on this device. Each browser profile and site origin has a separate history. Clearing site data removes it. If storage is unavailable on a first visit, a warning tells you that the tab is temporary.

`atdu3-state` in local storage holds the current wagers, day, ledger, pending results and skips for the next day. Each wager stores its code, scope, constructor, variables, revision and retirement status. The app derives both sides from those fields. Each day keeps a copy of the definitions it used.

The app saves the closing day and the next day together before showing the results. Reloading during a flip opens the saved results. If a save fails, the last saved version remains available. If ATDU can’t read an existing history safely, it leaves the data in place.

Tabs share a history within one storage partition. A short IndexedDB transaction serializes writes and stores the latest revision number. Before drawing or saving, each tab checks the revision and the exact state it last read. A conflicting action stops and the tab refreshes. Only the tab that started the flip shows the animation. Other tabs can open the saved results. If another tab changes a wager being edited, the draft stays readable but can’t overwrite the newer version.

Older `atdu2-*` keys remain intact during migration. If an older pair of sides can’t be converted to the four structures without losing text, the app preserves the wording. Edit or retire that wager before the next flip. When upgrading from a version without tab coordination, reload other open copies once.

## Development

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

`npm run check` runs ESLint, the unit and contract tests, and the production PWA build. For browser tests, run `npx playwright install chromium` followed by `npm run test:e2e`. Set `PLAYWRIGHT_CHANNEL=msedge` to use an installed copy of Edge.

Use `npm run dev:host` or `npm run preview:host` to test from another device on the same network.

The GitHub Pages workflow builds and deploys `dist/` on pushes to `main` and manual runs. Set `VITE_BASE_PATH` to `/ATDU/` for repository Pages or `/` for a custom domain.

The `workbox-build@7.4.1` override selects a patched version of `glob`. Check the generated precache after updating Workbox. The PNG pattern includes the install icons. Hanken Grotesk and Newsreader are bundled for offline use. Their SIL Open Font Licenses are in `public/fonts/`.
