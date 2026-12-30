import { expect, test } from "@playwright/test";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("atdu3-state")));
const draws = (page) => page.evaluate(() => window.draws);
const side = (page, letter) => page.getByRole("button", { name: new RegExp("Side " + letter) });

async function countTosses(context) {
  await context.addInitScript(() => {
    window.draws = 0;
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (value) => {
      if (value instanceof Uint32Array && value.length === 1) {
        window.draws++;
        return value.fill(0); // Heads
      }
      return random(value);
    };
  });
}

async function bind(page, code = "R") {
  await page.goto("./");
  await button(page, "New wager").click();
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByLabel("Scope", { exact: true }).fill("First Scope");
  await page.getByLabel(/X — Act/).fill("X");
  await button(page, "Save wager").click();
  await button(page, "Edit").waitFor();
  await button(page, "Coin").click();
}

async function suspendUpdates(page) {
  // A tab can act before focus or storage notifications arrive.
  await page.addInitScript(() => {
    const pause = (event) => event.stopImmediatePropagation();
    window.addEventListener("storage", pause);
    window.addEventListener("pageshow", pause);
    window.addEventListener("focus", pause);
    document.addEventListener("visibilitychange", pause);
  });
}

async function secondTab(context, suspended = false) {
  const other = await context.newPage();
  if (suspended) await suspendUpdates(other);
  await other.goto("./");
  await other.locator("main").waitFor();
  return other;
}

async function flip(page) {
  await page.getByRole("slider").press("End");
  await page.getByRole("slider").press("Enter");
  await page.locator(".flip-event").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".day-wager").first().waitFor();
}

test("an older Today cannot unrecord a Day or replace the next one", async ({ page, context }) => {
  await countTosses(context);
  await bind(page);
  await flip(page);
  await side(page, "A").click();
  await button(page, "Go to Coin").click();
  const older = await secondTab(context, true);
  await expect(side(older, "A")).toHaveAttribute("aria-pressed", "true");
  await flip(page);
  const saved = await state(page);
  expect(saved.ledger).toHaveLength(1);
  expect(saved.day.day).toBe(2);
  await side(older, "B").click();
  await expect(older.getByRole("heading", { name: "Day 2" })).toBeVisible();
  await page.reload();
  await page.locator("main").waitFor();
  expect(await state(page)).toEqual(saved);
  expect(await draws(older)).toBe(0);
});

test("two prepared Flips draw once and share the same receipt", async ({ page, context }) => {
  await countTosses(context);
  await suspendUpdates(page);
  await bind(page);
  const other = await secondTab(context, true);
  const tabs = [page, other];
  await Promise.all(tabs.map((tab) => tab.getByRole("slider").press("End")));
  await Promise.all(tabs.map((tab) => tab.getByRole("slider").press("Enter")));
  for (const tab of tabs) await tab.locator(".flip-event").waitFor();
  const saved = await state(page);
  expect(saved.pendingReveal).toEqual({ day: 1, closingDay: null });
  expect(await state(other)).toEqual(saved);
  expect(await draws(page) + await draws(other)).toBe(1);
  await Promise.all(tabs.map((tab) => button(tab, "Show results").click()));
  for (const tab of tabs) await expect(side(tab, "A")).toBeVisible();
  expect(await state(page)).toEqual({ ...saved, pendingReveal: null, revision: saved.revision + 1 });
});

test("a remote Flip conceals the result, disarms the Coin and follows acknowledgement", async ({ page, context }) => {
  await countTosses(context);
  await bind(page);
  const other = await secondTab(context);
  await other.getByRole("slider").press("End");
  await page.getByRole("slider").press("End");
  await page.getByRole("slider").press("Enter");
  const held = other.getByRole("dialog");
  await expect(held).toBeVisible();
  await expect(held).not.toContainText(/Heads|Tails/);
  await expect(held.locator("canvas, .flip-readings, .day-wager")).toHaveCount(0);
  await expect(button(other, "Show results")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(side(other, "A")).toBeVisible();
  await side(page, "A").click();
  await expect(side(other, "A")).toHaveAttribute("aria-pressed", "true");
  expect(await draws(other)).toBe(0);
});

test("a second tab can open the saved day if the original tab closes during the flip", async ({ page, context }) => {
  await countTosses(context);
  await bind(page);
  const other = await secondTab(context);
  await page.getByRole("slider").press("End");
  await page.getByRole("slider").press("Enter");
  await expect(button(other, "Show results")).toBeVisible();
  const saved = await state(other);
  expect(saved.pendingReveal).toEqual({ day: 1, closingDay: null });
  await page.close();
  await button(other, "Show results").click();
  await expect(side(other, "A")).toBeVisible();
  expect(await state(other)).toEqual({ ...saved, pendingReveal: null, revision: saved.revision + 1 });
  expect(await draws(other)).toBe(0);
});

test("a stale Reset confirmation never applies to a newer saved revision", async ({ page, context }) => {
  await bind(page);
  const other = await secondTab(context, true);
  await button(other, "Rules").click();
  await button(other, "Delete all data").click();
  await page.getByRole("switch").click();
  await expect(page.getByRole("switch")).not.toBeChecked();
  const saved = await state(page);
  await button(other.getByRole("dialog"), "Delete all data").click();
  await expect(other.getByRole("dialog")).toBeHidden();
  await button(other, "Coin").click();
  await expect(other.getByRole("switch")).not.toBeChecked();
  expect(await state(other)).toEqual(saved);
});

test("a changed definition cannot be overwritten by an earlier draft", async ({ page, context }) => {
  await bind(page);
  const other = await secondTab(context);
  for (const tab of [page, other]) {
    await button(tab, "Wagers").click();
    await button(tab, "Edit").click();
  }
  await other.getByLabel("Scope", { exact: true }).fill("Unbound draft");
  await page.getByLabel("Scope", { exact: true }).fill("New Scope");
  await button(page, "Save changes").click();
  await expect(button(other, "Save changes")).toBeDisabled();
  await expect(other.getByLabel("Scope", { exact: true })).toHaveValue("Unbound draft");
  await button(other, "Cancel").click();
  await expect(other.locator(".wager-ticket")).toContainText("New Scope");
  expect((await state(other)).wagers[0].revision).toBe(2);
});

test("an armed Coin cannot draw across an unseen change in availability", async ({ context, page }) => {
  await countTosses(context);
  await bind(page);
  const other = await secondTab(context, true);
  const slider = other.getByRole("slider");
  await slider.press("End");
  await page.getByRole("switch").click();
  await expect(page.getByRole("switch")).not.toBeChecked();
  const before = await state(page);
  await slider.press("Enter");
  await expect(other.getByRole("switch")).not.toBeChecked();
  await expect(slider).toHaveAttribute("aria-valuenow", "0");
  expect(await draws(other)).toBe(0);
  expect(await state(other)).toEqual(before);
  await slider.press("End");
  await slider.press("Enter");
  await expect(other.locator(".day-wager")).toContainText("Void");
  expect(await draws(other)).toBe(0);
  expect((await state(other)).day.wagers.R.predeclared).toBe(true);
});

test("a change elsewhere leaves the draft, caret and scroll position in place", async ({ page, context }) => {
  await bind(page);
  const other = await secondTab(context);
  await other.setViewportSize({ width: 360, height: 610 });
  await button(other, "Wagers").click();
  await button(other, "Edit").click();
  const field = other.getByLabel(/X — Act/);
  await field.fill("Still editing");
  const before = await field.evaluate((el) => {
    el.scrollIntoView({ block: "center" });
    el.setSelectionRange(3, 6);
    return window.scrollY;
  });
  await page.getByRole("switch").click();
  await expect(page.getByRole("switch")).not.toBeChecked();
  // Resume explicitly too. Inactive tabs may delay delivery of storage events.
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(field).toHaveValue("Still editing");
  expect(await field.evaluate((el) => [document.activeElement === el, el.selectionStart, el.selectionEnd, window.scrollY]))
    .toEqual([true, 3, 6, before]);
  await button(other, "Save changes").click();
  await expect(button(other, "Edit")).toBeVisible();
  expect((await state(other)).nextNull).toEqual({ R: true });
});

test("erasing in another tab clears the draft and closes the pending confirmation", async ({ page, context }) => {
  await bind(page);
  const other = await secondTab(context);
  await button(other, "Wagers").click();
  await button(other, "Edit").click();
  await other.getByLabel("Scope", { exact: true }).fill("Unbound");
  for (const tab of [page, other]) {
    await button(tab, "Rules").click();
    await button(tab, "Delete all data").click();
  }
  await button(page.getByRole("dialog"), "Delete all data").click();
  await expect(button(other, "New wager")).toBeVisible();
  await expect(other.getByRole("dialog")).toHaveCount(0);
  await button(other, "New wager").click();
  await expect(other.getByLabel("Scope", { exact: true })).toHaveValue("");
  expect((await state(other)).wagers).toEqual([]);
});

async function blockWrites(page) {
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    window.restoreWrites = () => { Storage.prototype.setItem = original; };
    Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
  });
}

test("a rejected write keeps the draft, flip and Today at their last saved step", async ({ page, context }) => {
  await countTosses(context);
  await bind(page);
  const before = await state(page);
  const alert = page.getByRole("alert");
  await button(page, "Wagers").click();
  await button(page, "Edit").click();
  const scope = page.getByLabel("Scope", { exact: true });
  await scope.fill("Still a draft");
  await blockWrites(page);
  await button(page, "Save changes").click();
  await expect(alert).toBeInViewport();
  await expect(scope).toHaveValue("Still a draft");
  expect(await state(page)).toEqual(before);
  await page.evaluate(() => window.restoreWrites());
  await button(page, "Save changes").click();
  await expect(button(page, "Edit")).toBeVisible();
  await button(page, "Coin").click();

  await page.getByRole("slider").press("End");
  await page.getByRole("slider").press("Enter");
  await page.locator(".flip-event").waitFor();
  const pending = await state(page);
  expect(pending.pendingReveal).toEqual({ day: 1, closingDay: null });
  await blockWrites(page);
  await page.keyboard.press("Escape");
  await expect(alert).toBeInViewport();
  await expect(button(page, "Retry")).toBeVisible();
  await expect(button(page, "Save backup")).toBeVisible();
  expect(await state(page)).toEqual(pending);
  await page.evaluate(() => window.restoreWrites());
  await button(page, "Retry").click();
  await side(page, "A").waitFor();
  expect(await state(page)).toEqual({ ...pending, pendingReveal: null, revision: pending.revision + 1 });
  await blockWrites(page);
  await side(page, "A").click();
  await expect(alert).toBeInViewport();
  await expect(side(page, "A")).toHaveAttribute("aria-pressed", "false");
  expect((await state(page)).day).toEqual(pending.day);
  await page.evaluate(() => window.restoreWrites());
  await side(page, "B").click();
  await expect(side(page, "B")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "Go to Coin")).toBeVisible();
  expect((await state(page)).day.wagers.R.side).toBe("B");
  expect(await draws(page)).toBe(1);
});

test("a first visit without storage is explicitly temporary", async ({ page, context }) => {
  await countTosses(context);
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
  });
  await bind(page);
  await expect(page.getByRole("status")).toContainText("this tab");
  await flip(page);
  await expect(side(page, "A")).toBeVisible();
  expect(await state(page)).toBeNull();
  await page.reload();
  await expect(button(page, "New wager")).toBeVisible();
});

test("a damaged save is never replaced with an empty Day or a legacy import", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("atdu3-state", '{"version":3,');
    localStorage.setItem("atdu2-w", "[]");
  });
  await page.goto("./");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(button(page, "Retry")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("atdu3-state"))).toBe('{"version":3,');
});

test("a damaged legacy Day cannot be installed as an unusable permanent save", async ({ page }) => {
  const orphan = JSON.stringify({ day: 1, wagers: { Q: { mode: "O", side: null } } });
  await page.addInitScript((day) => localStorage.setItem("atdu2-d", day), orphan);
  await page.goto("./");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(button(page, "Retry")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("atdu3-state"))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("atdu2-d"))).toBe(orphan);
});

test("replacing a snapshot at the same revision drops an armed grip and Reset confirmation", async ({ page, context }) => {
  await bind(page);
  const other = await secondTab(context);
  const slider = page.getByRole("slider");
  await slider.press("End");
  await button(other, "Rules").press("Enter");
  await button(other, "Delete all data").press("Enter");
  await expect(other.getByRole("dialog")).toBeVisible();

  // Simulate an old build writing the same revision number. The writing
  // tab gets no storage event, so exercise its resume path as well.
  const changed = { ...await state(page), nextNull: { R: true } };
  await page.evaluate((saved) => {
    localStorage.setItem("atdu3-state", JSON.stringify(saved));
    window.dispatchEvent(new Event("focus"));
  }, changed);
  await expect(page.getByRole("switch")).not.toBeChecked();
  await expect(slider).toHaveAttribute("aria-valuenow", "0");
  await expect(slider).toBeFocused();
  await expect(other.getByRole("dialog")).toBeHidden();
  await expect(button(other, "Delete all data")).toBeFocused();
});

test("stale bytes at the same revision still disarm the Coin before drawing", async ({ page, context }) => {
  await countTosses(context);
  await suspendUpdates(page);
  await bind(page);
  const slider = page.getByRole("slider");
  await slider.press("End");
  const changed = { ...await state(page), nextNull: { R: true } };
  await page.evaluate((saved) => localStorage.setItem("atdu3-state", JSON.stringify(saved)), changed);
  await slider.press("Enter");
  await expect(page.getByRole("switch")).not.toBeChecked();
  expect(await draws(page)).toBe(0);
  expect(await state(page)).toEqual(changed);
});

test("when tab coordination is unavailable a saved history stays readable and untouched", async ({ page, context }) => {
  await countTosses(context);
  await bind(page);
  const before = await state(page);
  await page.evaluate(() => {
    IDBFactory.prototype.open = () => { throw new DOMException("Blocked", "SecurityError"); };
  });
  await page.getByRole("slider").press("End");
  await page.getByRole("slider").press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await state(page)).toEqual(before);
  expect(await draws(page)).toBe(0);
  await button(page, "Wagers").click();
  await expect(page.locator(".wager-ticket")).toContainText("First Scope");
});
