import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { commitAndPrepareNight } from "../src/engine.js";
import { createEmptyAppState, hydrateAppState } from "../src/model.js";
import { makeBackup, parseBackup } from "../src/storage.js";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("atdu3-state")));

function savedDay(pending = false) {
  const wager = {
    code: "P", scope: "At rehearsal", constructor: "USING",
    variables: { act: "Play the piece", means: "a metronome" }, revision: 1, retired: false,
  };
  const start = { ...createEmptyAppState(), wagers: [wager, { ...wager, code: "S" }], nextNull: { S: true } };
  const first = commitAndPrepareNight(start, () => false);
  first.day.wagers.P.side = "A";
  const current = commitAndPrepareNight({ ...start, day: first.day }, () => false);
  if (pending) return hydrateAppState({ ...start, ...current, revision: 7 });
  const wagers = [{ ...wager, revision: 2, scope: "Before rehearsal" }, { ...wager, code: "S", retired: true }];
  return hydrateAppState({
    ...start, ...current, revision: 8, wagers, nextNull: { P: true },
    pendingReveal: null,
  });
}

async function load(page, state) {
  await page.addInitScript((value) => {
    if (!localStorage.getItem("atdu3-state")) localStorage.setItem("atdu3-state", JSON.stringify(value));
  }, state);
  await page.goto("./");
}

async function selectFile(page, text) {
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Restore backup").click();
  await (await chooser).setFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(text) });
}

async function download(page) {
  const file = page.waitForEvent("download");
  await button(page, "Save backup").click();
  return readFile(await (await file).path(), "utf8");
}

test("a file restores the recorded wording, current day, retired wagers and next-day availability", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const original = savedDay();
  await load(page, original);
  await button(page, "Rules").click();
  const file = await download(page);
  expect(parseBackup(file)).toEqual(original);
  const dialog = page.getByRole("dialog");
  await button(page, "Delete all data").click();
  await button(dialog, "Delete all data").click();
  await expect(button(page, "New wager")).toBeVisible();
  const empty = await stored(page);
  await button(page, "Rules").click();
  await selectFile(page, file);
  await expect(button(dialog, "Cancel")).toBeFocused();
  await expect(dialog).toContainText("Day 2 · 2 wagers · 1 recorded day");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(await stored(page)).toEqual(empty);
  await selectFile(page, file);
  await button(dialog, "Restore").click();
  await expect(page.locator(".today-heading")).toContainText("Day 2");
  const revision = empty.revision + 1;
  expect(await stored(page)).toEqual({ ...original, revision, restoreRevision: revision });
  await page.reload();
  await expect(page.locator(".day-wager").first()).toContainText("At rehearsal");
  await button(page, "Rules").click();
  expect(parseBackup(await download(page))).toEqual({ ...original, revision });
});

test("cancelled, invalid and unwritable backups leave the current copy and draft intact", async ({ page }) => {
  await load(page, savedDay());
  await button(page, "Wagers").click();
  await button(page, "Edit").first().click();
  const field = page.getByLabel("Scope", { exact: true });
  await field.fill("Unsaved draft");
  await button(page, "Rules").click();
  const before = await stored(page);
  await selectFile(page, "{");
  await expect(page.getByRole("alert")).toContainText("ATDU backup");
  await expect(page.getByRole("dialog")).toBeHidden();
  await selectFile(page, makeBackup(createEmptyAppState()));
  await button(page, "Cancel").click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "atdu3-state") throw new DOMException("Quota", "QuotaExceededError");
      save.call(this, key, value);
    };
  });
  await selectFile(page, makeBackup(createEmptyAppState()));
  await button(page, "Restore").click();
  await expect(page.getByRole("alert")).toContainText("save changes");
  expect(await stored(page)).toEqual(before);
  await button(page, "Close").click();
  await expect(field).toHaveValue("Unsaved draft");
});

test("restoring pending results in a fresh browser opens the saved sides without drawing", async ({ page, browser }) => {
  const source = await browser.newPage();
  const incoming = savedDay(true);
  // Recovery now acknowledges the day on startup. Fail the write before
  // the app loads so the backup must retain the pending results.
  await source.addInitScript((value) => {
    localStorage.setItem("atdu3-state", JSON.stringify(value));
    Storage.prototype.setItem = () => { throw new DOMException("Quota", "QuotaExceededError"); };
  }, incoming);
  await source.goto("./");
  await expect(button(source, "Retry")).toBeVisible();
  expect(await stored(source)).toEqual(incoming);
  const file = await download(source);
  expect(parseBackup(file)).toEqual(incoming);
  await source.close();

  await page.addInitScript(() => {
    window.draws = 0;
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (value) => {
      if (value instanceof Uint32Array && value.length === 1) window.draws++;
      return random(value);
    };
  });
  await page.goto("./");
  await button(page, "Rules").click();
  await selectFile(page, file);
  await button(page, "Restore").click();
  await expect(page.locator(".today-heading")).toContainText("Day 2");
  await expect(page.locator(".day-wager").first()).toContainText("Play the piece without using a metronome");
  await expect(page.locator(".day-wager").last()).toContainText("Void");
  expect(await stored(page)).toEqual({ ...incoming, pendingReveal: null, revision: 2, restoreRevision: 1 });
  expect(await page.evaluate(() => window.draws)).toBe(0);
});

test("a newer change cancels restore and a confirmed replacement clears drafts in other tabs", async ({ page, context }) => {
  const original = savedDay();
  await load(page, original);
  const other = await context.newPage();
  await other.goto("./");
  await button(other, "Wagers").click();
  await button(other, "Edit").first().click();
  await other.getByLabel("Scope", { exact: true }).fill("Unsaved draft");
  await button(other, "Rules").click();
  // A slow file read cannot replace an open Delete confirmation or
  // complete after a change to the history it would have overwritten.
  await other.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = function () {
      File.prototype.text = read;
      return new Promise((resolve) => { window.finishRead = () => resolve(read.call(this)); });
    };
  });
  await selectFile(other, makeBackup(original));
  await expect(button(other, "Delete all data")).toBeDisabled();
  await button(page, "Mark unavailable").click();
  await expect(button(page, "Mark available")).toBeVisible();
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await other.evaluate(() => window.finishRead());
  await expect(button(other, "Restore backup")).toBeEnabled();
  await expect(other.getByRole("dialog")).toBeHidden();

  await selectFile(other, makeBackup(original));
  await expect(other.getByRole("dialog")).toBeVisible();
  await button(page, "Mark available").click();
  await expect(button(page, "Mark unavailable")).toBeVisible();
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(other.getByRole("dialog")).toBeHidden();
  expect((await stored(other)).day.wagers.P.nulled).toBe(false);
  await button(page, "Mark unavailable").click();
  await expect(button(page, "Mark available")).toBeVisible();
  await button(page, "Rules").click();
  await selectFile(page, makeBackup(original));
  await button(page, "Restore").click();
  await expect(button(page, "Mark unavailable")).toBeVisible();
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(button(other, "Mark unavailable")).toBeVisible();
  await button(other, "Wagers").click();
  await expect(button(other, "Edit").first()).toBeVisible();
  await expect(other.getByLabel("Scope", { exact: true })).toHaveCount(0);
});
