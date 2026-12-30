# ATDU · Agency Through Deterministic Uncertainty

ATDU is a web app that works offline. Each wager has two sides, A and B. A flip shows one side or gives you a choice between the two.

## Using ATDU

1. In **Wagers**, select **New wager**. Enter a short code. In **Scope**, describe when the wager applies. Choose a structure, fill in the fields and check both sides in the preview.
2. In **Coin**, select a wager to see both sides. Leave it **Available** only if it applies and both sides are possible. Drag the coin up past the marks and release it, or tap it and select **Flip**.
3. **Today** opens automatically after the last flip. Select **Next** to advance one step or **Show results** to open **Today** immediately.
4. Choose a side wherever both appear. You can change your selections until you record the day. When you’re ready to start the next day, select **Go to Coin**.
5. Starting the next day records the current one in **Ledger**. Select an entry to see the side recorded that day. Select a column heading to see the wager and both sides.

Days stay open past midnight. If every wager is unavailable, select **Start day** to begin without a flip. If you retire the last wager, **Record** saves the current day and opens **Ledger**.

### Writing a wager

The scope applies to both sides. In X, enter the words that follow “I will”. Start with a verb. The same letter stands for the same words on both sides.

| Structure | Side A | Side B | Example fields in order |
| --- | --- | --- | --- |
| Enactment | I will X | I will not X | open the window |
| Method | I will X via Y | I will X via Z | send the file · email · the portal |
| Range | I will X at most Y | I will X at least Y | wait for · 10 minutes |
| Precedence | I will X before Y | I will X after Y | make the call · lunch |
| With/Without | I will X with Y | I will X without Y | read · background music |

For Method, give two ways to reach the same result. For With/Without, the action stays the same on both sides. Only what accompanies it changes.

For Range, include any connecting word in X and the unit in Y. The exact amount satisfies both sides. For Precedence, simultaneous events satisfy neither.

Earlier wagers keep their original wording in the editor, current day and ledger. If you switch an earlier wager to a different structure, the new revision uses the wording above.

Codes use one or two letters or digits. The scope and each term can be up to 72 characters long. The editor normalizes spacing and Unicode. It flags repeated words where the fields meet the fixed wording. The examples in blank fields are never saved.

You can switch structures and return to the words you entered for each one. Only the selected structure is saved. Your draft stays open while you visit other parts of the app. To discard it, select **Cancel**, close the editor or reload the page.

Edits take effect when you start the next day. The current day and earlier entries keep their wording. Entries for the same code still count on later flips, even if you swap the wording of A and B. Use a new code to start a separate history. Retiring a wager preserves its code and history. Restored wagers reappear on the list for the next day.

### Availability

A wager is void for the day if it doesn’t apply or either side is unavailable. Both sides must be possible even when the flip shows only one.

- Before the flip, turn off **Available** in **Coin**. You can turn it back on until the day starts. An unavailable wager gets no flip and stays void for the day.
- If circumstances change after the flip, select **Mark unavailable** in **Today**. Until you record the day, **Mark available** restores the original result. If both sides appeared, choose again.

### Reading the ledger

A circle or square records the first flip. The filled half follows the order of the readings. Side A is above and side B is below. The same shapes appear around the side letters on Today.

| First flip | Side A | Side B | Sides shown |
| --- | :---: | :---: | --- |
| Circle | ◓ | ◒ | Both |
| Square | ⬒ | ⬓ | Both on the first recorded square for that wager, then one |

**∅** means the wager was void. A blank cell means there was no entry for that wager that day. Select a mark to see the wording used that day.

Each available wager gets its own fair flip. On a later square, a second fair flip selects either the most recent side or the most recent side recorded in a square. The opposite side appears. The second flip still takes place when both references hold the same side. Void entries leave both references unchanged.

**Rules** includes a separate simulation. With no void entries and a fixed probability *p* of choosing A whenever both sides appear, the long-run share of A is `(2 + 3p) / 7`.

**Export** downloads a text file with the current wagers, their recorded revisions and the days, newest first. Each date is the day’s start date in UTC. The number after `r` identifies the revision used that day. Older entries without a saved definition have no revision number.

### Controls

- In the wager editor, press Enter to move to the next field. Use the arrow keys to switch structures. Enter in the last field saves the wager.
- With the coin focused, use the arrow keys to adjust its height, End to raise it fully and Escape to lower it. Enter or Space raises the coin. Press again to confirm. Opening Rules or leaving the page cancels an unfinished gesture.
- During a flip, tap the display to advance or press Escape to open **Today** immediately. Reduced motion keeps the coin still.
- In the ledger, the arrow keys move between entries. From a column heading, press Down for its newest entry. Enter opens an entry and Escape closes it.

## Storage and recovery

ATDU saves data on this device. Each browser profile keeps a separate history for each site origin. Clearing site data removes it. If storage is unavailable on a first visit, a warning tells you that the tab is temporary.

In **Rules**, under **Data**, select **Save backup** to download a JSON file. It includes active and retired wagers, the ledger, the current day and availability for the next day. Save any edits first. Anyone with the file can read it.

To use a backup, select **Restore backup** in the same section. Choose the file and check the day and wager counts before confirming. Restoring replaces the saved data in this browser and discards open drafts across tabs. Download a backup first if you want to keep a copy of the current data. The text file from **Ledger** is for reading only.

If ATDU can’t open a saved history, you can restore a backup in a separate browser profile while keeping the original data intact.

`atdu3-state` in local storage holds the current wagers, day, ledger, pending results and availability for the next day. Stored entries retain the original codes `O` for the circle and `C` for the square. Each wager stores its code, scope, constructor, variables, revision and retirement status. The app derives both sides from those fields. Each day keeps a copy of the definitions it used.

The app saves the closing day and the next day together before showing the results. Reloading during a flip opens **Today** with the saved results. If a save fails, the last saved version remains available. If ATDU can’t read an existing history safely, it leaves the data in place.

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
