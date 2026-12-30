# ATDU · Agency Through Deterministic Uncertainty

ATDU is a web app that works offline. Each wager has two sides, A and B. When you start a day, each included wager shows either one assigned side or two sides to choose from.

## Using ATDU

1. In **Wagers**, select **New wager**. Enter a short code. In **Scope**, describe when the wager applies. Choose a structure, fill in the fields and check both sides in the preview.
2. In **Coin**, select a wager to see both sides. Skip it if it doesn’t apply or either side is unavailable. Drag the coin up past the marks and release it, or tap it and select **Flip**.
3. Select **Next** to advance one step or **Show results** to see all the results. Select **Go to Today** to open the day.
4. In **Today**, choose a side wherever both appear. You can change your selections until you record the day. When you’re ready to start the next day, select **Go to Coin**.
5. Starting the next day records the current one in **Ledger**. Select an entry to see the side recorded that day. Select a column heading to see the last recorded side and the last C entry for that wager.

Days stay open past midnight. If you skip every wager, select **Start day** to begin without a flip. If you retire the last wager, **Record** saves the current day without starting another.

### Writing a wager

The scope applies to both sides. In X, enter the words that follow “I will”. Start with a verb. The same letter stands for the same words on both sides.

| Structure | Side A | Side B | Example fields in order |
| --- | --- | --- | --- |
| Enactment | I will X | I will not X | open the window |
| Route | I will X through Y | I will X through Z | enter the hall · the east door · the west door |
| Range | I will X at most Y | I will X at least Y | wait for · 10 minutes |
| Precedence | I will X before Y | I will X after Y | make the call · lunch |
| With/Without | I will X with Y | I will X without Y | read · background music |

For Route, give two ways to reach the same result. For With/Without, the action stays the same on both sides. Only what accompanies it changes.

For Range, include any connecting word in X and the unit in Y. The exact amount satisfies both sides. For Precedence, simultaneous events satisfy neither.

Earlier wagers keep their original wording in the editor, current day and ledger. If you switch an earlier wager to a different structure, the new revision uses the wording above.

Codes use one or two letters or digits. The scope and each term can be up to 72 characters long. The editor normalizes spacing and Unicode. It flags repeated words where the fields meet the fixed wording. The examples in blank fields are never saved.

You can switch structures and return to the words you entered for each one. Only the selected structure is saved. Your draft stays open while you visit other parts of the app. To discard it, select **Cancel**, close the editor or reload the page.

Edits take effect when you start the next day. The current day and earlier entries keep their wording. Earlier entries for the same code still count when a side is assigned, even if you swap the wording of A and B. Use a new code to start a separate history. Retiring a wager preserves its code and history. Restoring it makes it available for the next day.

### Skipping a wager

- In **Coin**, select **Skip** to leave a wager out for the day. You can switch back to **Include** until the day starts. Skipped wagers get no flips.
- In **Today**, select **Skip today** if the wager no longer applies or either side becomes unavailable. **Undo skip** restores an assigned side or lets you choose again.

### Reading the ledger

The first letter shows the flip result, O or C. The second shows the recorded side, A or B. A skipped wager appears as **∅**.

| Entry | Flip | Available sides |
| --- | --- | --- |
| OA or OB | O | Both |
| CA or CB | C with no previous C entry for this wager | Both |
| CA or CB | C with a previous C entry for this wager | One |

Each included wager gets its own flip. O and C are equally likely. Once a wager has a C entry, each later C uses a second fair flip to select one of two entries.

- The most recent entry with a side.
- The most recent C entry.

The assigned side is the opposite of the selected side. The second flip takes place even when the two entries have the same side. Skipped entries have no effect on later flips.

**Rules** includes a separate simulation. With no skips and a fixed probability *p* of choosing A whenever both sides are available, the long-run share of A is `(2 + 3p) / 7`.

**Export** downloads a text file with the current wagers, their recorded revisions and the days, newest first. Each date is the day’s start date in UTC. The number after `r` identifies the revision used that day. Older entries without a saved definition have no revision number.

### Controls

- In the wager editor, press Enter to move to the next field. Use the arrow keys to switch structures. Enter in the last field saves the wager.
- With the coin focused, use the arrow keys to adjust its height, End to raise it fully and Escape to lower it. Enter or Space raises the coin. Press again to confirm. Opening Rules or leaving the page cancels an unfinished gesture.
- During a flip, tap the display to advance or press Escape to show all results. Reduced motion keeps the coin still.
- In the ledger, the arrow keys move between entries. From a column heading, press Down for its newest entry. Enter opens an entry and Escape closes it.

## Storage and recovery

ATDU saves data on this device. Each browser profile keeps a separate history for each site origin. Clearing site data removes it. If storage is unavailable on a first visit, a warning tells you that the tab is temporary.

In **Rules**, under **Data**, select **Save backup** to download a JSON file. It includes active and retired wagers, the ledger, the current day and skips for the next day. Save any edits first. Anyone with the file can read it.

To use a backup, select **Restore backup** in the same section. Choose the file and check the day and wager counts before confirming. Restoring replaces the saved data in this browser and discards open drafts across tabs. Download a backup first if you want to keep a copy of the current data. The text file from **Ledger** is for reading only.

If ATDU can’t open a saved history, you can restore a backup in a separate browser profile while keeping the original data intact.

`atdu3-state` in local storage holds the current wagers, day, ledger, pending results and skips for the next day. Each wager stores its code, scope, constructor, variables, revision and retirement status. The app derives both sides from those fields. Each day keeps a copy of the definitions it used.

The app saves the closing day and the next day together before showing the results. Reloading during a flip opens the saved results. Once you’ve viewed them, reopening the app takes you to **Today**, even after your last selection. If a save fails, the last saved version remains available. If ATDU can’t read an existing history safely, it leaves the data in place.

Tabs share a history within one storage partition. A short IndexedDB transaction serializes writes and stores the latest revision number. Before drawing or saving, each tab checks the revision and the exact state it last read. A conflicting action stops and the tab refreshes. Only the tab that started the flip shows the animation. Other tabs can open the saved results. If another tab changes a wager being edited, the draft stays readable but can’t overwrite the newer version.

Older `atdu2-*` keys remain intact during migration. If an older wager doesn’t fit a supported structure, the app preserves its wording. Edit or retire that wager before the next flip. When upgrading from a version without tab coordination, reload other open copies once.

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
