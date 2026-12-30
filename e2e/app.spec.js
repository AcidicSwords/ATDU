import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const definition = (code = "X", scope = "A bounded scope", act = "THE SHARED ACT") => ({
  code,
  scope,
  constructor: "NOT",
  variables: { act },
  revision: 1,
  retired: false,
});

const snapshot = (wager) => ({
  code: wager.code,
  scope: wager.scope,
  constructor: wager.constructor,
  variables: { ...wager.variables },
  revision: wager.revision,
});

const emptyState = () => ({
  version: 3,
  revision: 0,
  wagers: [],
  ledger: [],
  day: null,
  nextNull: {},
  pendingReveal: null,
});

async function seed(page, state) {
  await page.addInitScript((value) => {
    if (!localStorage.getItem("atdu3-state")) localStorage.setItem("atdu3-state", JSON.stringify(value));
  }, state);
}

const goToCoin = (page) => page.getByRole("button", { name: "Go to Coin", exact: true }).click();

// Pause before navigation so the test can act on a particular stop
// without racing the automatic reveal.
async function holdClock(page) {
  await page.clock.install({ time: new Date("2026-07-16T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-07-16T12:01:00Z"));
}

async function expectNoPageOverflow(page) {
  const dimensions = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: document.documentElement.clientWidth,
    bodyWidth: document.body.scrollWidth,
  }));
  expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  expect(dimensions.bodyWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
}

test("first use binds and revises one formally valid Wager", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "No wagers yet", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "New wager" }).click();
  await page.getByLabel("Code").fill("x");
  await page.getByLabel("Scope").fill("A bounded circumstance");
  await page.getByRole("radio", { name: /Enactment/ }).check();
  const action = page.getByLabel("X — Action");
  const preview = page.locator(".builder__preview .side-copy");
  await action.fill("Check the lights");
  await expect(action).toBeFocused();
  await expect(preview).toHaveText(["I will check the lights", "I will not check the lights"]);
  await expect(preview.locator('[data-term="X"]')).toHaveText(["check the lights", "check the lights"]);
  await expect(preview.locator(".reading-start")).toHaveText(["I will", "I will not"]);
  await expect(preview.locator(".reading-lead")).toHaveText(["I will", "I will"]);
  await expect(preview.locator(".operator")).toHaveText("not");
  await page.getByRole("button", { name: "Save wager", exact: true }).click();

  await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(action).toHaveValue("Check the lights");
  await action.fill("Check the LED panel");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".wager-list .side-copy")).toHaveText(["I will check the LED panel", "I will not check the LED panel"]);
  expect((await stored(page)).wagers[0].variables).toEqual({ verb: "Check the LED panel" });
  await expectNoPageOverflow(page);
});

test("editing an earlier Enactment preserves its activity wording", async ({ page }) => {
  const wager = definition("L", "On location", "a lighting test");
  await seed(page, { ...emptyState(), wagers: [wager] });
  await page.goto("./");
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await click("Wagers");
  await click("Edit");
  await expect(page.getByRole("radio", { checked: true })).toHaveAccessibleName(/Side A Do X.*Side B Do not do X/);
  await expect(page.locator(".builder__preview .side-copy")).toHaveText(["Do a lighting test", "Do not do a lighting test"]);
  await page.locator('textarea[name="X"]').fill("a sound check");
  await click("Save changes");
  await expect(page.locator(".wager-list .side-copy")).toHaveText(["Do a sound check", "Do not do a sound check"]);
  expect((await stored(page)).wagers[0].variables).toEqual({ act: "a sound check" });
});

test("an earlier wager keeps through on edit while a new Method uses via", async ({ page }) => {
  const wager = {
    ...definition("F", "After the meeting"), constructor: "BIFURCATION",
    variables: { verb: "Send the file", routeA: "the portal", routeB: "Lee" },
  };
  await seed(page, { ...emptyState(), wagers: [wager] });
  await page.goto("./");
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await click("Wagers");
  await click("Edit");
  await expect(page.getByRole("radio", { checked: true })).toHaveAccessibleName(/I will X through Y/);
  await page.getByLabel(/Method B/).fill("Alex");
  await click("Save changes");
  await expect(page.locator(".wager-list .side-copy")).toHaveText([
    "I will send the file through the portal", "I will send the file through Alex",
  ]);
  await click("New wager");
  await page.getByRole("radio", { name: /Method/ }).check();
  await expect(page.getByRole("radio", { checked: true })).toHaveAccessibleName(/I will X via Y/);
});

test("the editor keeps natural phrasing separate for each structure", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("./");
  const click = (name) => page.getByRole("button", { name }).click();
  await click("New wager");
  await page.getByLabel("Code").fill("L");
  await page.getByLabel("Scope").fill("On location");
  const inputs = page.locator(".builder__definition textarea");
  const preview = page.locator(".builder__preview .side-copy");
  await expect(inputs).toHaveValue("");
  await expect(preview).toHaveText(["I will X", "I will not X"]);
  await inputs.fill("Do not test the lights");
  await expect(inputs).toHaveAccessibleDescription(/follow “I will”/);
  await expect(inputs).toHaveValue("Do not test the lights");
  await inputs.fill("I will test the lights");
  await expect(inputs).toHaveAccessibleDescription(/“I will” appears twice on side A/);
  await inputs.fill("Test the lights");
  await expect(preview).toHaveText(["I will test the lights", "I will not test the lights"]);

  await page.getByRole("radio", { name: /Precedence/ }).check();
  await expect(inputs.first()).toHaveValue("");
  await inputs.first().fill("Check the lights");
  await inputs.last().fill("filming starts");
  const pair = ["I will check the lights before filming starts", "I will check the lights after filming starts"];
  await expect(preview).toHaveText(pair);
  await page.getByRole("radio", { name: /Range/ }).check();
  await inputs.first().fill("Set the timer at");
  await expect(page.locator(".builder__definition .field__hint")).toHaveText(/“at” appears twice/);
  await inputs.first().fill("Set the timer for at most");
  await expect(page.locator(".builder__definition .field__hint")).toHaveText(/“at most” appears twice/);
  await inputs.first().fill("Record for");
  await inputs.last().fill("15 minutes");
  await expect(preview).toHaveText(["I will record for at most 15 minutes", "I will record for at least 15 minutes"]);
  await page.getByRole("radio", { name: /Method/ }).check();
  await inputs.first().fill("Send the PDF");
  await inputs.nth(1).fill("via the portal");
  await expect(page.locator(".builder__definition .field__hint")).toHaveText(/“via” appears twice on side A/);
  await inputs.nth(1).fill("the portal");
  await inputs.last().fill("the app");
  await expect(preview).toHaveText(["I will send the PDF via the portal", "I will send the PDF via the app"]);

  await page.getByRole("radio", { name: /Enactment/ }).check();
  await expect(inputs).toHaveValue("Test the lights");
  await page.getByRole("radio", { name: /Precedence/ }).check();
  await expect(preview).toHaveText(pair);
  await click("Save wager");
  await expect(page.locator(".wager-list .side-copy")).toHaveText(pair);
  expect((await stored(page)).wagers[0].variables).toEqual({ verb: "Check the lights", anchor: "filming starts" });
  await click("Edit");
  await page.getByRole("radio", { name: /Enactment/ }).check();
  await expect(inputs).toHaveValue("");
  await page.getByRole("radio", { name: /Precedence/ }).check();
  await expect(preview).toHaveText(pair);
  await expectNoPageOverflow(page);
});

test("the five structures share a tab stop and arrow keys select a pair", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "New wager" }).click();
  const group = page.getByRole("radiogroup", { name: "Structure" });
  const selected = group.getByRole("radio", { checked: true });
  await expect(group.getByRole("radio")).toHaveCount(5);
  await page.getByLabel("Scope", { exact: true }).press("Tab");
  await expect(selected).toBeFocused();
  await expect(selected).toHaveAccessibleName(/Enactment.*Side A I will X.*Side B I will not X/);
  await page.keyboard.press("ArrowDown");
  await expect(selected).toHaveAccessibleName(/Method/);
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("X — Action")).toBeFocused();
  await expect(page.locator(".builder__preview .side-copy")).toHaveText(["I will X via Y", "I will X via Z"]);
});

test("the final field and both readings fit above the phone navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.getByRole("button", { name: "New wager" }).click();
  await page.getByLabel("Code", { exact: true }).fill("S");
  await page.getByLabel("Scope", { exact: true }).fill("After dinner");
  await page.getByRole("radio", { checked: true }).press("Enter");
  await page.keyboard.type("Close the window");
  await expect(page.locator(".builder__preview .side-copy")).toHaveText([
    "I will close the window", "I will not close the window",
  ]);
  const field = page.locator('textarea[name="X"]');
  await expect(field).toBeFocused();
  const header = await page.locator(".app-header").boundingBox();
  const dock = await page.locator(".primary-nav").boundingBox();
  const sides = await page.locator(".builder__preview .wager-geometry").boundingBox();
  expect((await field.boundingBox()).y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(sides.y + sides.height).toBeLessThanOrEqual(dock.y);
});

test("enlarged navigation fits at the desktop breakpoint and on a wide display", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "New wager" }).click();
  await page.addStyleTag({ content: "html { font-size: 200% }" });
  await page.evaluate(() => document.fonts.ready);
  for (const width of [861, 1024, 1920, 2560]) {
    await page.setViewportSize({ width, height: 800 });
    const fits = await page.locator(".app-bar").evaluate((bar) =>
      [bar, ...bar.querySelectorAll("button")].every((el) => el.scrollWidth <= el.clientWidth + 1));
    expect(fits, `Header at ${width}px`).toBe(true);
  }
});

test("Enter advances through a wager without submitting unfinished fields", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("./");
  await page.getByRole("button", { name: "New wager" }).click();
  const code = page.getByLabel("Code", { exact: true });
  const scope = page.getByLabel("Scope", { exact: true });
  await code.fill("R");
  await code.press("Enter");
  await expect(scope).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await scope.fill("On the way to work");
  await scope.press("Enter");
  await expect(page.getByRole("radio", { checked: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  for (const [name, text] of [["X", "Reach the station"], ["Y", "the park"], ["Z", "the square"]]) {
    const field = page.locator(`textarea[name="${name}"]`);
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("enterkeyhint", name === "Z" ? "done" : "next");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await field.fill(text);
    await field.press("Enter");
  }
  await expect(page.locator(".wager-ticket .side-copy")).toHaveText([
    "I will reach the station via the park", "I will reach the station via the square",
  ]);
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
});

test("With/Without reads the same in the editor, Coin, Today and a saved ledger entry", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 });
  await page.goto("./");
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await click("New wager");
  await page.getByLabel("Code", { exact: true }).fill("M");
  await page.getByLabel("Scope", { exact: true }).fill("In rehearsal");
  await page.getByRole("radio", { name: /With\/Without/ }).check();
  const preview = page.locator(".builder__preview .side-copy");
  await expect(preview).toHaveText(["I will X with Y", "I will X without Y"]);
  const action = page.getByLabel("X — Action");
  const condition = page.locator('textarea[name="Y"]');
  await action.fill("Play the piece");
  await click("Save wager");
  await expect(condition).toBeFocused();
  await condition.fill("with an audience");
  await expect(page.locator(".builder__definition .field__hint")).toHaveText(/“with” appears twice on side A/);
  await condition.fill("an audience");
  const pair = ["I will play the piece with an audience", "I will play the piece without an audience"];
  await expect(preview).toHaveText(pair);
  await page.getByRole("radio", { name: /Precedence/ }).check();
  await expect(action).toHaveValue("");
  await page.getByRole("radio", { name: /With\/Without/ }).check();
  await expect(preview).toHaveText(pair);
  await click("Save wager");
  await expect(page.locator(".wager-list .side-copy")).toHaveText(pair);
  expect((await stored(page)).wagers[0].variables.condition).toBe("an audience");
  await checkRehearsalPair(page, pair);
});

test("earlier wording survives an edit, a change of structure and a ledger download", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  const earlier = { ...definition("L", "On the way home"), variables: { action: "Stop at the library" } };
  await seed(page, { ...emptyState(), wagers: [earlier], ledger: historyWith(earlier, ["OB"]) });
  await page.goto("./");
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await click("Wagers");
  await click("Edit");
  const preview = page.locator(".builder__preview .side-copy");
  await expect(preview).toHaveText(["Stop at the library", "Do not stop at the library"]);
  await page.locator('textarea[name="X"]').fill("Return the book");
  await page.getByRole("radio", { name: /Precedence/ }).check();
  await page.locator('textarea[name="X"]').fill("Return the book");
  await page.locator('textarea[name="Y"]').fill("lunch");
  await page.getByRole("radio", { name: /Enactment/ }).check();
  await expect(preview).toHaveText(["Return the book", "Do not return the book"]);
  await page.getByRole("radio", { name: /Precedence/ }).check();
  await expect(preview).toHaveText(["I will return the book before lunch", "I will return the book after lunch"]);
  await expectNoPageOverflow(page);
  await click("Save changes");
  await expect(page.locator(".wager-list")).toBeVisible();
  await click("Ledger");
  await page.locator("tbody button").click();
  await expect(page.getByRole("dialog")).toContainText("Do not stop at the library");
  await page.keyboard.press("Escape");
  const file = page.waitForEvent("download");
  await click("Export");
  const text = await readFile(await (await file).path(), "utf8");
  expect(text).toContain("B: I will return the book after lunch");
  expect(text).toContain("B: Do not stop at the library");
  expect(text).toContain("L ◒ r1");
});

test("editing an earlier With/Without preserves its original use of a tool", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 });
  const wager = { ...definition("M", "In rehearsal"), constructor: "USING",
    variables: { act: "Play the piece", means: "a timer" } };
  await seed(page, { ...emptyState(), wagers: [wager] });
  await page.goto("./");
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await click("Wagers");
  await click("Edit");
  await expect(page.getByRole("radio", { checked: true })).toHaveAccessibleName(/Side A X using Y.*Side B X without using Y/);
  const means = page.locator('textarea[name="Y"]');
  await expect(means).toHaveValue("a timer");
  await means.fill("using a metronome");
  await expect(page.locator(".builder__definition .field__hint")).toHaveText(/“using” appears twice/);
  await means.fill("a metronome");
  const pair = ["Play the piece using a metronome", "Play the piece without using a metronome"];
  await expect(page.locator(".builder__preview .side-copy")).toHaveText(pair);
  await click("Save changes");
  await expect(page.locator(".wager-list .side-copy")).toHaveText(pair);
  expect((await stored(page)).wagers[0].variables.means).toBe("a metronome");
  await checkRehearsalPair(page, pair);
});

async function checkRehearsalPair(page, pair) {
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await click("Coin");
  await holdClock(page);
  await page.reload();
  const row = page.getByRole("button", { name: /In rehearsal/ });
  const before = await stored(page);
  await row.press("Enter");
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".next-day-choice .side-copy")).toHaveText(pair);
  await expectNoPageOverflow(page);
  await row.click();
  await expect(row).toHaveAttribute("aria-expanded", "false");
  expect(await stored(page)).toEqual(before);
  const flip = async () => {
    await page.getByRole("slider").press("End");
    await page.getByRole("slider").press("Enter");
    await click("Show results");
  };
  await flip();
  await expect(page.locator(".side-control .side-copy")).toHaveText(pair);
  await page.locator(".side-control--b").click();
  await expect(page.locator(".side-control--b")).toHaveAttribute("aria-pressed", "true");
  await click("Go to Coin");
  await expect(page.getByRole("heading", { name: "Prepare Day 2" })).toBeVisible();
  await flip();
  await expect(page.locator(".today-heading h1")).toHaveText("Day 2");
  await click("Ledger");
  await page.locator("tbody .ledger-code").click();
  await expect(page.locator(".ledger-reading .side-copy")).toHaveText(pair[1]);
  await expectNoPageOverflow(page);
}

test("Today reopens with the chosen Side and saves revisions until the next Flip", async ({ page }) => {
  const wager = definition();
  const state = emptyState();
  state.wagers = [wager];
  state.day = {
    day: 1,
    date: "2026-07-16T00:00:00.000Z",
    wagers: {
      X: { mode: "O", side: null, seed: false, reference: null, referenceSide: null, nulled: false, definition: snapshot(wager) },
    },
  };
  await seed(page, state);
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Day 1" })).toBeVisible();
  await page.getByRole("button", { name: /Side B/ }).click();
  await goToCoin(page);
  await expect(page.getByRole("heading", { name: "Prepare Day 2" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: /Side B/ })).toHaveClass(/is-selected/);
  await expect(page.getByRole("button", { name: /Side A/ })).toHaveClass(/is-excluded/);
  await page.getByRole("button", { name: /Side A/ }).click();
  await expect(page.getByRole("button", { name: /Side A/ })).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByRole("button", { name: /Side A/ })).toHaveClass(/is-selected/);
  expect((await stored(page)).ledger).toEqual([]);
});

test("a keyboard flip saves before the reveal and reload goes straight to Today", async ({ page }) => {
  const state = emptyState();
  state.wagers = [definition()];
  await seed(page, state);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await holdClock(page);
  await page.goto("./");
  const coin = page.getByRole("slider", { name: /Flip for Day 1/ });
  await coin.focus();
  await coin.press("End");
  await coin.press("Enter");
  await expect(page.getByRole("dialog", { name: "Day 1 results" })).toHaveAttribute("data-phase", "day");

  const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem("atdu3-state")));
  expect(persisted.pendingReveal).toEqual({ day: 1, closingDay: null });
  expect(persisted.day.day).toBe(1);

  await page.reload();
  await expect(page.locator(".today-heading h1")).toHaveText("Day 1");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const acknowledged = await page.evaluate(() => JSON.parse(localStorage.getItem("atdu3-state")));
  expect(acknowledged).toEqual({ ...persisted, pendingReveal: null, revision: persisted.revision + 1 });
});

test("a circle and the first square both offer two sides on landing and Today", async ({ page }) => {
  await holdClock(page);
  await page.setViewportSize({ width: 320, height: 568 });
  const wagers = [definition("P", "On a call", "a sound check"), definition("R", "At the venue", "a camera check")];
  await seed(page, { ...emptyState(), wagers });
  await page.addInitScript(() => {
    const random = crypto.getRandomValues.bind(crypto);
    window.draws = 0;
    crypto.getRandomValues = (array) => array instanceof Uint32Array && array.length === 1
      ? array.fill(window.draws++ === 0 ? 0 : 0xc0000000)
      : random(array);
  });
  await page.goto("./");
  const coin = page.getByRole("slider");
  await coin.press("End");
  await coin.press("Enter");
  const dialog = page.getByRole("dialog");
  const next = dialog.getByRole("button", { name: "Next" });
  for (const wager of wagers) {
    await next.click();
    await expect(dialog).toHaveAttribute("data-phase", "load");
    const pair = dialog.locator(".flip-readings");
    await expect(pair).not.toHaveAttribute("data-shape");
    const marker = pair.locator(".side-marker").first();
    await expect(marker).toHaveCSS("border-top-width", "0px");
    await next.click();
    await expect(dialog).toHaveAttribute("data-phase", "land");
    await expect(pair).toHaveAttribute("data-shape", wager.code === "P" ? "circle" : "square");
    await expect(marker).toHaveCSS("border-top-width", "1px");
    await expect(pair).toContainText(wager.code === "P" ? "Circle" : "Square");
    await expect(dialog).not.toContainText(/Heads|Tails|reference|inver/i);
    await expect(dialog.locator(".side-copy")).toHaveText([
      "Do " + wager.variables.act, "Do not do " + wager.variables.act,
    ]);
    await expect(dialog.locator(".locked-resolution")).toHaveCount(0);
  }
  await next.click();
  await expect(page.locator(".today-heading h1")).toHaveText("Day 1");
  await expect(page.locator(".day-wager").first()).toHaveAttribute("data-shape", "circle");
  await expect(page.locator(".day-wager").last()).toHaveAttribute("data-shape", "square");
  await expect(page.locator(".day-wager").first()).toHaveAccessibleName("P · On a call · Circle");
  await expect(page.locator(".day-wager").last()).toHaveAccessibleName("R · At the venue · Square");
  await expect(page.getByRole("status")).toHaveText("2 choices left");
  await expect(page.locator(".day-wager__head small")).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".day-wager__actions span")).toHaveText(["Choose a side", "Choose a side"]);
  await expect(page.locator(".side-control")).toHaveCount(4);
  const { day } = await stored(page);
  expect(day.wagers.P).toMatchObject({ mode: "O", side: null });
  expect(day.wagers.R).toMatchObject({ mode: "C", seed: true, side: null });
  expect(await page.evaluate(() => window.draws)).toBe(2);
  await expectNoPageOverflow(page);
});

test("a wager marked unavailable before the flip stays void all day", async ({ page }) => {
  const state = emptyState();
  state.wagers = [definition()];
  await seed(page, state);
  await page.goto("./");
  const available = page.getByRole("switch", { name: "Available for Day 1 · X" });
  await expect(available).toBeChecked();
  await available.press("Space");
  await expect(available).not.toBeChecked();
  await expect(available).toHaveText("Unavailable");
  const coin = page.getByRole("slider", { name: /Start Day 1/ });
  await coin.focus();
  await coin.press("End");
  await coin.press("Enter");
  await expect(page.locator(".day-wager .null-object span")).toHaveText("Void");
  await expect(page.locator(".day-wager")).not.toHaveAttribute("data-shape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await stored(page)).pendingReveal).toBeNull();
  await expect(page.locator(".day-wager button")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mark available" })).toHaveCount(0);
});

test("twenty maximum-length Wagers and every surface stay inside supported viewports", async ({ page }) => {
  test.slow(); // Five widths, each with a full pass through the app.
  const state = emptyState();
  state.wagers = Array.from({ length: 20 }, (_, index) => definition(
    index.toString(20).toUpperCase().padStart(2, "0"),
    `S${"COPE ".repeat(20)}`.slice(0, 72),
    `A${"UTHORED TERM ".repeat(12)}`.slice(0, 72),
  ));
  state.ledger = [1, 2, 3].map((day) => ({
    day,
    date: `2026-07-${String(day).padStart(2, "0")}T00:00:00.000Z`,
    entries: Object.fromEntries(state.wagers.map((wager, index) => [wager.code, { mode: index % 2 ? "O" : "C", side: index % 3 ? "A" : "B" }])),
    definitions: Object.fromEntries(state.wagers.map((wager) => [wager.code, snapshot(wager)])),
  }));
  await seed(page, state);
  await page.goto("./");

  for (const width of [320, 375, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const destination of ["Wagers", "Today", "Coin", "Ledger"]) {
      await page.getByRole("button", { name: destination, exact: true }).click();
      await expectNoPageOverflow(page);
    }
    await expect.poll(() => page.getByRole("navigation").evaluate((nav) => nav.scrollWidth - nav.clientWidth)).toBe(0);
    await page.getByRole("button", { name: "Rules", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Rules" })).toBeVisible();
    await expectNoPageOverflow(page);
    await page.getByRole("button", { name: "Close", exact: true }).click();
  }

  await page.setViewportSize({ width: 768, height: 900 });
  await page.getByRole("button", { name: "Ledger", exact: true }).click();
  const dayCells = page.locator("tbody th");
  await expect(dayCells.first()).toHaveText("003");
  await expect(dayCells.last()).toHaveText("001");
});

test("a long term stays fully visible while editing, reflowing and binding", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "New wager" }).click();
  await page.getByLabel("Code").fill("X");
  const scope = "ONE SCOPE ".repeat(7).trim();
  const term = "W".repeat(72);
  await page.getByLabel("Scope", { exact: true }).fill(scope);
  const act = page.getByLabel(/X — Act/);
  await act.fill("ﬃ".repeat(24) + "X");
  await expect(page.locator(".wager-ticket .side-copy")).toHaveText(["I will X", "I will not X"]);
  await act.press("Enter");
  await expect(page.getByText("73 characters. The limit is 72.")).toBeVisible();
  await expect(act).toBeFocused();
  await act.fill(term);
  for (const width of [1024, 320, 540, 390]) {
    await page.setViewportSize({ width, height: 740 });
    await expect.poll(() => page.locator("textarea").evaluateAll((fields) =>
      fields.length === 2 && fields.every((el) =>
        el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1
      )
    )).toBe(true);
    await expectNoPageOverflow(page);
  }
  await act.press("Enter");
  await expect(page.locator(".wager-ticket .side-copy")).toHaveText([`I will ${term}`, `I will not ${term}`]);
  await expect(page.locator(".wager-ticket")).toContainText(scope);
});

test("an authored operator remains part of its term while the structural operator stays distinct", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "New wager" }).click();
  await page.getByLabel("Code", { exact: true }).fill("T");
  await page.getByLabel("Scope", { exact: true }).fill("A shared field");
  await page.getByRole("radio", { name: /X via Y/ }).check();
  await page.getByLabel("X — Action").fill("A VIA B");
  await page.getByLabel(/Method A/).fill("C");
  await page.getByLabel(/Method B/).fill("D VIA E");
  const readings = page.locator(".side-copy");
  await expect(readings.locator('[data-term="X"]')).toHaveText(["A VIA B", "A VIA B"]);
  await expect(readings.locator(".operator")).toHaveText(["via", "via"]);
  await expect(readings.locator('[data-term="Z"]')).toHaveText("D VIA E");
  await page.getByRole("button", { name: "Save wager", exact: true }).click();
  await expect(page.locator(".wager-list .side-copy")).toHaveText([
    "I will A VIA B via C", "I will A VIA B via D VIA E",
  ]);
});

test("Rules preserves a draft and each Structure derives its two readings", async ({ page }) => {
  await page.goto("./");
  const button = (name) => page.getByRole("button", { name });
  await button("New wager").click();
  await page.getByLabel("Code", { exact: true }).fill("R");
  await page.getByLabel("Scope", { exact: true }).fill("A shared field");
  await page.getByRole("radio", { name: /X via Y/ }).check();
  await page.getByLabel("X — Action").fill("Q");
  await expect(page.locator(".builder__preview .side-copy")).toHaveText(["I will Q via Y", "I will Q via Z"]);
  await button("Rules").click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByLabel("X — Action")).toHaveValue("Q");
  await page.getByLabel(/Method A/).fill("U");
  await page.getByLabel(/Method B/).fill("U");
  await page.getByRole("button", { name: "Save wager", exact: true }).click();
  await expect(page.getByLabel(/Method A/)).toBeFocused();
  await page.getByLabel(/Method B/).fill("V");
  const readings = page.locator(".builder__preview .side-copy");
  await expect(readings).toHaveText(["I will Q via U", "I will Q via V"]);
  await page.getByRole("radio", { name: /X at most Y/ }).check();
  await page.getByLabel(/X — Action/).fill("Q");
  await page.getByLabel(/Amount/).fill("U");
  await expect(readings).toHaveText(["I will Q at most U", "I will Q at least U"]);
  await page.getByRole("radio", { name: /X before Y/ }).check();
  await page.getByLabel(/X — Action/).fill("Q");
  await page.getByLabel(/Time or event/).fill("U");
  await expect(readings).toHaveText(["I will Q before U", "I will Q after U"]);
  await page.getByRole("radio", { name: /Enactment/ }).check();
  await expect(page.getByLabel("X — Action")).toHaveValue("");
  await expect(readings).toHaveText(["I will X", "I will not X"]);
  await page.getByLabel("X — Action").fill("Check the sound");
  await expect(readings).toHaveText(["I will check the sound", "I will not check the sound"]);
  await page.getByRole("radio", { name: /X via Y/ }).check();
  await expect(readings).toHaveText(["I will Q via U", "I will Q via V"]);
  await page.getByRole("button", { name: "Save wager", exact: true }).click();
  await expect(page.locator(".wager-list .side-copy")).toHaveText(["I will Q via U", "I will Q via V"]);
});

const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("atdu3-state")));

function historyWith(wager, entries) {
  return entries.map(([mode, side], index) => ({
    day: index + 1,
    date: "2026-07-16T00:00:00.000Z",
    entries: { [wager.code]: { mode, side } },
    definitions: { [wager.code]: snapshot(wager) },
  }));
}

test("after a run of circles the first square still offers both sides and records a square", async ({ page }) => {
  const wager = definition();
  await seed(page, {
    ...emptyState(),
    wagers: [wager],
    ledger: historyWith(wager, ["OA", "OB"]),
    day: {
      day: 3, date: "2026-07-18T00:00:00.000Z",
      wagers: { X: { mode: "C", seed: true, side: null, nulled: false, definition: snapshot(wager) } },
    },
  });
  await page.goto("./");
  await expect(page.locator(".day-wager")).toHaveAttribute("data-shape", "square");
  await expect(page.locator(".day-wager")).toContainText("Choose a side");
  await page.getByRole("button", { name: /Side A/ }).click();
  await goToCoin(page);
  await page.getByRole("button", { name: "Review Day 3", exact: true }).click();
  await page.getByRole("button", { name: /Side B/ }).click();
  await expect(page.getByRole("button", { name: /Side B/ })).toHaveAttribute("aria-pressed", "true");
  await goToCoin(page);
  await expect(page.getByRole("heading", { name: "Prepare Day 4" })).toBeVisible();
  const before = await stored(page);
  expect(before.ledger).toHaveLength(2);
  expect(before.day.wagers.X).toMatchObject({ seed: true, mode: "C", side: "B" });
  await page.getByRole("switch", { checked: true }).click();
  const slider = page.getByRole("slider");
  await slider.press("End");
  await slider.press("Enter");
  await expect(page.locator(".today-heading h1")).toHaveText("Day 4");
  expect((await stored(page)).ledger[2].entries.X).toEqual({ mode: "C", side: "B" });
  await page.getByRole("button", { name: "Ledger", exact: true }).click();
  await expectMark(page.locator("tbody .ledger-code").first(), "square", "B");
});

test("only a deliberate release commits, and tapping to lift stays reversible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await seed(page, { ...emptyState(), wagers: [definition()] });
  await page.goto("./");
  const token = page.getByRole("slider");
  const rail = page.locator(".coin-toss__rail");
  await token.scrollIntoViewIfNeeded();
  await token.click();
  await expect(token).toHaveAttribute("aria-valuenow", "100");
  await expect(page.getByRole("button", { name: "Flip", exact: true })).toBeVisible();
  await token.press("Escape");
  await expect(token).toHaveAttribute("aria-valuenow", "0");
  expect((await stored(page)).day).toBeNull();
  // A tiny slip on a partially lifted Coin is still a tap.
  await token.press("End");
  await token.press("ArrowDown");
  await token.press("ArrowDown");
  await expect(token).toHaveAttribute("aria-valuenow", "80");
  const partial = await token.boundingBox();
  const center = partial.x + partial.width / 2;
  await page.mouse.move(center, partial.y + 48);
  await page.mouse.down();
  await page.mouse.move(center, partial.y + 44);
  await expect(token).toHaveAttribute("aria-valuenow", "80");
  await page.mouse.up();
  await expect(token).toHaveAttribute("aria-valuenow", "0");
  expect((await stored(page)).day).toBeNull();

  const box = await token.boundingBox();
  const travel = (await rail.boundingBox()).height - box.height;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 5;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - travel * .7);
  await expect(token).toHaveAttribute("aria-valuenow", "70");
  await page.mouse.move(x, y - travel);
  await expect(token).toHaveAttribute("aria-valuenow", "100");
  await page.mouse.move(x, y - travel * .5);
  await page.mouse.up();
  await expect(token).toHaveAttribute("aria-valuenow", "0");
  await page.getByRole("button", { name: "Lift coin" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await token.press("End");
  await page.getByRole("switch", { checked: true }).click();
  await expect(token).toHaveAttribute("aria-valuenow", "0");
  await page.getByRole("switch", { checked: false }).click();
  expect((await stored(page)).day).toBeNull();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - travel * .9, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole("dialog", { name: "Day 1 results" })).toBeVisible();
  expect((await stored(page)).pendingReveal).toEqual({ day: 1, closingDay: null });
});

test("an interruption lowers a live grip before release and Rules cannot leave it armed", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await seed(page, { ...emptyState(), wagers: [definition()] });
  await page.addInitScript(() => {
    const original = crypto.getRandomValues.bind(crypto);
    window.draws = 0;
    crypto.getRandomValues = (value) => {
      if (value instanceof Uint32Array && value.length === 1) window.draws++;
      return original(value);
    };
  });
  await page.goto("./");
  const coin = page.getByRole("slider");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await coin.press("End");
  await button("Rules").press("Enter");
  await expect(page.getByRole("heading", { name: "Rules" })).toBeFocused();
  await button("Close").press("Enter");
  await expect(button("Rules")).toBeFocused();
  await expect(coin).toHaveAttribute("aria-valuenow", "0");
  for (const name of ["Flip", "Cancel"]) {
    await coin.press("End");
    await button(name).press("Escape");
    await expect(coin).toBeFocused();
    await expect(coin).toHaveAttribute("aria-valuenow", "0");
  }

  await coin.press("End");
  await expect(coin).toHaveAttribute("aria-valuenow", "100");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(coin).toHaveAttribute("aria-valuenow", "0");

  await coin.scrollIntoViewIfNeeded();
  const box = await coin.boundingBox();
  const run = (await page.locator(".coin-toss__rail").boundingBox()).height - box.height;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - run * .95, { steps: 3 });
  await expect(page.locator(".coin-toss")).toHaveClass(/is-armed/);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.mouse.up();
  await expect(coin).toHaveAttribute("aria-valuenow", "0");
  expect((await stored(page)).day).toBeNull();
  expect(await page.evaluate(() => window.draws)).toBe(0);
});

test("a first flip with one wager keeps the gesture and its instruction in view", async ({ page }) => {
  const wager = { ...definition("TV", "During recording"), constructor: "USING",
    variables: { act: "Record the take", means: "a microphone" } };
  await page.emulateMedia({ reducedMotion: "reduce" });
  await seed(page, { ...emptyState(), wagers: [wager] });
  await page.goto("./");
  const prompt = page.getByText("Drag up to flip", { exact: true });
  await expect(prompt).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [[360, 640], [375, 667], [390, 664], [568, 320], [755, 354], [960, 540]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    const nav = await page.getByRole("navigation").boundingBox();
    const label = await prompt.boundingBox();
    expect(label.y + label.height, `${width} × ${height}`).toBeLessThanOrEqual(nav.y > height / 2 ? nav.y : height);
    await expect(page.getByRole("slider")).toBeInViewport({ ratio: 1 });
    await expectNoPageOverflow(page);
  }
});

test("enlarged text leaves both actions reachable when every wager is unavailable", async ({ page }) => {
  const wagers = ["X", "Y", "Z"].map((code) => definition(code));
  const bound = Object.fromEntries(wagers.map((wager) => [
    wager.code, { mode: "O", side: "A", definition: snapshot(wager) },
  ]));
  await seed(page, { ...emptyState(), wagers, day: { day: 1, wagers: bound }, nextNull: { X: true, Y: true, Z: true } });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await goToCoin(page);
  await page.addStyleTag({ content: "html { font-size: 200% }" });
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [[740, 360], [960, 540]]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "Lift coin" }).click();
    const cancel = page.getByRole("button", { name: "Cancel" });
    await expect(cancel).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Start day" })).toBeInViewport({ ratio: 1 });
    await expectNoPageOverflow(page);
    await cancel.click();
  }
  expect((await stored(page)).day.day).toBe(1);
});

test("a lifted Coin keeps Cancel and Flip above the phone navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await seed(page, { ...emptyState(), wagers: [definition("R"), definition("M"), definition("P")] });
  await page.goto("./");
  const coin = page.getByRole("slider");
  const dock = await page.getByRole("navigation").boundingBox();
  await page.evaluate(() => document.fonts.ready);
  // Start with the Coin in reach but the confirmation row below the dock.
  await coin.evaluate((node, bottom) => window.scrollBy(0, node.getBoundingClientRect().bottom - bottom), dock.y - 6);
  await coin.click();
  await expect(coin).toHaveAttribute("aria-valuenow", "100");
  for (const name of ["Cancel", "Flip"]) {
    const button = page.getByRole("button", { name, exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    const bounds = await button.boundingBox();
    expect(bounds.y + bounds.height).toBeLessThan(dock.y);
  }
  await page.getByRole("button", { name: "Cancel" }).click();
  expect((await stored(page)).day).toBeNull();
});

test("Show results opens Today even when the audio device fails", async ({ page }) => {
  await seed(page, { ...emptyState(), wagers: [definition()] });
  await page.addInitScript(() => {
    window.AudioContext = class {
      constructor() {
        window.atAudioStart = JSON.parse(localStorage.getItem("atdu3-state"));
      }
      resume() { return Promise.resolve(); }
      createBuffer() { throw new Error("Audio buffer unavailable"); }
      close() { return Promise.resolve(); }
    };
  });
  await holdClock(page);
  await page.goto("./");
  await page.getByRole("button", { name: "Lift coin" }).click();
  await page.getByRole("button", { name: "Flip", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Show results" }).click();
  await expect(page.locator(".today-heading h1")).toHaveText("Day 1");
  const receipt = await page.evaluate(() => window.atAudioStart);
  expect(receipt.pendingReveal).toEqual({ day: 1, closingDay: null });
  expect(await stored(page)).toEqual({ ...receipt, pendingReveal: null, revision: receipt.revision + 1 });
});

async function forceC(page) {
  await page.addInitScript(() => {
    window.draws = 0;
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (array) => {
      if (array instanceof Uint32Array && array.length === 1) {
        window.draws++;
        return array.fill(0xc0000000);
      }
      return random(array);
    };
  });
}

for (const [width, height] of [[320, 568], [390, 844], [568, 320]]) {
  test(`long readings keep the coin in place on landing at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await holdClock(page);
    const wager = {
      ...definition("M", "During rehearsal"),
      constructor: "USING",
      variables: {
        act: "Record the ensemble in the concert hall during the final rehearsal",
        means: "the microphones and recording equipment supplied by the concert venue",
      },
    };
    await seed(page, { ...emptyState(), wagers: [wager], ledger: historyWith(wager, ["CA"]) });
    await forceC(page);
    await page.goto("./");
    await page.getByRole("slider").press("End");
    await page.getByRole("slider").press("Enter");
    const next = page.getByRole("button", { name: "Next", exact: true });
    await next.click();
    await page.evaluate(() => document.fonts.ready);
    const coin = page.locator("dialog .physical-coin");
    const before = await coin.boundingBox();
    await next.click();
    await expect(page.locator(".flip-readings .locked-resolution")).toBeInViewport({ ratio: 1 });
    expect(Math.abs((await coin.boundingBox()).y - before.y)).toBeLessThan(1);
  });
}

test("a saved Flip draws a reference even when both memories agree, then resumes without another draw", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await holdClock(page);
  const wager = { ...definition(), revision: 2 };
  const earlier = definition("X", "Earlier scope", "AN EARLIER ACT");
  await seed(page, { ...emptyState(), wagers: [wager], ledger: historyWith(earlier, ["CA", "OA"]) });
  await forceC(page);
  await page.goto("./");
  await page.getByRole("button", { name: "Lift coin" }).click();
  await page.getByRole("button", { name: "Flip", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Day 3 results" });
  const advance = dialog.locator(".event-advance");
  await expect(advance).toBeVisible();
  const committed = await stored(page);
  expect(committed.day.wagers.X).toMatchObject({ mode: "C", reference: "K", referenceSide: "A", side: "B" });
  expect(await page.evaluate(() => window.draws)).toBe(2);
  await expect(dialog).toHaveAttribute("data-phase", "day");
  await advance.click();
  await expect(dialog).toHaveAttribute("data-phase", "load");
  await page.clock.runFor(480);
  await expect(dialog).toHaveAttribute("data-phase", "spin");
  const readings = dialog.locator(".flip-readings .side-copy");
  await expect(readings).toHaveText(["Do THE SHARED ACT", "Do not do THE SHARED ACT"]);
  await expect(dialog.locator(".locked-resolution")).toHaveCount(0);
  await page.clock.runFor(1050);
  await expect(dialog).toHaveAttribute("data-phase", "brake");
  await expect(readings).toHaveCount(2);
  await page.clock.runFor(600);
  await expect(dialog).toHaveAttribute("data-phase", "land");
  await expect(dialog.locator(".flip-readings")).toHaveAttribute("data-shape", "square");
  await expect(readings).toHaveText(["Do not do THE SHARED ACT"]);
  await expect(dialog.locator(".locked-resolution .side-marker")).toBeInViewport({ ratio: 1 });
  await expect(dialog).not.toContainText(/Earlier scope|Day 1|Day 2|reference|inver|decid/i);
  await page.reload();
  await expect(page.locator(".today-heading h1")).toHaveText("Day 3");
  await expect(page.locator(".day-wager")).toHaveAttribute("data-shape", "square");
  expect(await stored(page)).toEqual({ ...committed, pendingReveal: null, revision: committed.revision + 1 });
  expect(await page.evaluate(() => window.draws)).toBe(0);
  await expect(page.locator(".locked-resolution")).toContainText("Do not do THE SHARED ACT");
  await expect(page.getByRole("button", { name: /Side A|Side B/ })).toHaveCount(0);
});

for (const reducedMotion of ["no-preference", "reduce"]) {
  test(`the Coin respects reduced motion (${reducedMotion}) during a live toss`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await holdClock(page);
    await seed(page, { ...emptyState(), wagers: [definition()] });
    await page.addInitScript(() => {
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      window.faces = new Set();
      window.edge = false;
      CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
        if (this.canvas.closest("[data-phase=load], [data-phase=spin], [data-phase=brake]")) {
          window.faces.add(image.src);
          const { a, d } = this.getTransform();
          if (Math.abs(d / a) < .2) window.edge = true;
        }
        return draw.call(this, image, ...args);
      };
    });
    await page.goto("./");
    const token = page.getByRole("slider");
    await token.press("Enter");
    await token.press("Enter");
    const dialog = page.getByRole("dialog");
    const advance = dialog.locator(".event-advance");
    await advance.click();
    await page.clock.runFor(480);
    await expect(dialog).toHaveAttribute("data-phase", "spin");
    // Sample a continuous arc, even when a busy browser would drop frames.
    // Then let the live timer finish the toss and open Today without a click.
    await page.clock.runFor(440);
    const moving = reducedMotion === "no-preference";
    expect(await page.evaluate(() => window.faces.size)).toBe(moving ? 2 : 1);
    expect(await page.evaluate(() => window.edge)).toBe(moving);
    await page.clock.resume();
    await expect(page.locator(".today-heading h1")).toHaveText("Day 1", { timeout: 15000 });
    await expect(dialog).toHaveCount(0);
    expect((await stored(page)).pendingReveal).toBeNull();
  });
}

test("a day recorded in another tab keeps the ledger's single keyboard position", async ({ page, context }) => {
  const wager = { ...definition("M", "At rehearsal"), variables: { verb: "Record the take" } };
  await seed(page, {
    ...emptyState(), wagers: [wager], ledger: historyWith(wager, ["CA", "OB"]),
    day: { day: 3, date: "", wagers: { M: { mode: "O", side: "A", definition: snapshot(wager) } } },
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Ledger", exact: true }).click();
  await page.locator("tbody button").first().press("ArrowDown");
  await page.keyboard.press("Tab");
  const stop = page.locator('tbody button[tabindex="0"]');
  await expect(stop).toHaveAccessibleName(/Day 1/);
  const other = await context.newPage();
  await other.goto("./");
  await goToCoin(other);
  await other.getByRole("slider").press("End");
  await other.getByRole("slider").press("Enter");
  await page.locator(".flip-event").waitFor();
  await other.keyboard.press("Escape");
  await expect(other.locator(".today-heading h1")).toHaveText("Day 4");
  await expect(page.locator(".flip-event")).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(stop).toHaveCount(1);
  await expect(stop).toHaveAccessibleName(/Day 1/);
  await stop.press("ArrowUp");
  await expect(stop).toHaveAccessibleName(/Day 2/);
});

async function expectMark(container, shape, side) {
  const mark = container.locator(".ledger-mark");
  await expect(mark).toBeVisible();
  await expect(mark).toHaveAttribute("data-shape", shape);
  if (side) await expect(mark).toHaveAttribute("data-side", side);
  else await expect(mark).not.toHaveAttribute("data-side");
}

test("a historical Ledger reading retains its Scope and revision on pointer and keyboard", async ({ page }) => {
  const prior = definition("X", "Scope one", "X");
  const current = { ...definition("X", "Scope two", "Y"), revision: 2 };
  await seed(page, { ...emptyState(), wagers: [current], ledger: historyWith(prior, ["CA", "OB"]) });
  await page.goto("./");
  await page.getByRole("button", { name: "Ledger", exact: true }).click();
  const memory = page.locator(".memory-panel");
  await expect(memory).toContainText("Scope two");
  const buttons = page.locator("tbody .ledger-code");
  const key = page.getByRole("group", { name: "Ledger key" });
  await expect(key.locator(":scope > span")).toHaveText(["A", "B", "Void"]);
  await expect(buttons.first()).toHaveAccessibleName("Day 2 · X · Side B · Circle");
  await expect(buttons.first()).toHaveAccessibleDescription("Do not do X · Revision 1");
  await expect(buttons.last()).toHaveAccessibleName("Day 1 · X · Side A · Square");
  await expect(buttons.last()).toHaveAttribute("title", "Do X · Revision 1");
  await buttons.first().click();
  const detail = page.getByRole("dialog");
  await expect(detail).toContainText("Scope one");
  await expect(detail).toContainText("Revision 1");
  await expect(detail).toContainText("Do not do X");
  await expectMark(detail, "circle", "B");
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  await buttons.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(buttons.last()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(detail.getByRole("heading")).toHaveText("Day 1");
  await expectMark(detail, "square", "A");
  await expect(detail).toContainText("Do X");
  await detail.getByRole("button", { name: "Close" }).click();
  await expect(memory).toContainText("Do Y");
  await expect(memory).toContainText("Current · Revision 2");
  await expect(buttons.last()).toBeFocused();
  await expect(memory).not.toContainText(/Last side|reference|inver/i);
});

test("the four marks match the key and distinguish a void from an empty cell", async ({ page }) => {
  const x = definition("X");
  const y = definition("Y", "During the session");
  const ledger = historyWith(y, ["CA", "OB", "CB", "OA"]);
  ledger.push({ day: 5, entries: { Y: { null: true } }, definitions: { Y: snapshot(y) } });
  await seed(page, { ...emptyState(), wagers: [x, y], ledger });
  await page.goto("./");
  await page.getByRole("button", { name: "Ledger", exact: true }).click();
  const entries = page.locator("tbody .ledger-code");
  const key = page.getByRole("group", { name: "Ledger key" });
  const marks = [["void"], ["circle", "A"], ["square", "B"], ["circle", "B"], ["square", "A"]];
  await expect(entries).toHaveCount(marks.length);
  for (const [index, [shape, side]] of marks.entries()) {
    await expectMark(entries.nth(index), shape, side);
    const selector = side ? `[data-side="${side}"]` : "";
    await expect(key.locator(`.ledger-mark[data-shape="${shape}"]${selector}`)).toBeVisible();
  }
  // Removing the side colours must still leave four distinct silhouettes.
  const shapes = entries.locator(".ledger-mark[data-side]");
  const silhouettes = await shapes.evaluateAll((nodes) => nodes.map((node) => {
    const { borderRadius, transform, backgroundImage, color } = getComputedStyle(node);
    return [borderRadius, transform, backgroundImage.replaceAll(color, "ink")].join(" ");
  }));
  expect(new Set(silhouettes).size).toBe(4);
  await expect(page.locator("tbody td:first-of-type")).toHaveText(["", "", "", "", ""]);
  await expect(page.locator("tbody td:first-of-type button")).toHaveCount(0);
  await expect(entries.first()).toHaveAccessibleName("Day 5 · Y · Void");
  await expect(entries.first()).not.toHaveAttribute("title");
  await expect(entries.nth(1)).toHaveAccessibleName("Day 4 · Y · Side A · Circle");
  await expect(entries.nth(2)).toHaveAccessibleName("Day 3 · Y · Side B · Square");
  await entries.first().click();
  await expect(page.getByRole("dialog")).toContainText("Day 5 · Void");
  await expect(page.getByRole("dialog").locator(".side-copy")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".memory-panel")).toContainText(y.scope);
  await expect(page.locator("thead button").last()).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".memory-slot")).toHaveCount(0);
});

test("a void leaves earlier marks intact and the next square uses the saved history", async ({ page }) => {
  const wager = definition();
  const ledger = historyWith(wager, ["CB", "OB"]);
  ledger.push({ day: 3, entries: { X: { null: true } } });
  await seed(page, { ...emptyState(), wagers: [wager], ledger });
  await forceC(page);
  await page.goto("./");
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await click("Ledger");
  const cells = page.locator("tbody .ledger-code");
  await expectMark(cells.first(), "void");
  await expectMark(cells.nth(1), "circle", "B");
  await expectMark(cells.last(), "square", "B");
  await click("Coin");
  await click("Lift coin");
  await click("Flip");
  await page.locator(".flip-event").waitFor();
  await page.keyboard.press("Escape");
  await expect(page.locator(".locked-resolution .side-copy")).toHaveText("Do THE SHARED ACT");
  expect((await stored(page)).day.wagers.X).toMatchObject({ mode: "C", side: "A", reference: "K" });
  await expect(page.locator(".day-wager")).not.toContainText(/Last side|reference|inver/i);
});

test("the Ledger headings connect Wagers that never shared a Day", async ({ page }) => {
  const retired = { ...definition("X", "Earlier Scope"), retired: true };
  const active = definition("Y", "Later Scope");
  const ledger = [
    ...historyWith(retired, ["OA"]),
    { ...historyWith(active, ["CB"])[0], day: 2 },
  ];
  await seed(page, { ...emptyState(), wagers: [retired, active], ledger });
  await page.goto("./");
  await page.getByRole("button", { name: "Ledger", exact: true }).click();
  const code = (label) => page.getByRole("button", { name: label, exact: true });
  const current = page.locator("tbody button").first();
  const earlier = page.locator("tbody button").last();
  await current.focus();
  await page.keyboard.press("ArrowUp");
  await expect(code("Y")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(code("X")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(earlier).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Earlier Scope");
  await page.keyboard.press("Escape");
  await expect(earlier).toBeFocused();
  await expect(page.locator("tbody button[tabindex='0']")).toHaveCount(1);
});

test("following a column on a short phone keeps the code and wager heading in view", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const wager = definition("X", "A Scope that wraps to a second line");
  await seed(page, { ...emptyState(), wagers: [wager], ledger: historyWith(wager, ["OA", "CA", "OB", "CB", "OA"]) });
  await page.goto("./");
  await page.getByRole("button", { name: "Ledger", exact: true }).click();
  const column = page.getByRole("button", { name: "X", exact: true });
  await column.click();
  await expect.poll(async () => {
    const dock = await page.locator(".primary-nav").boundingBox();
    const heading = await page.locator(".memory-panel__head").boundingBox();
    return heading.y + heading.height <= dock.y;
  }).toBe(true);
  await expect(column).toBeInViewport({ ratio: 1 });
});

test("returning from a blocked Flip finds the unresolved Wager without choosing a Side", async ({ page }) => {
  const wagers = Array.from({ length: 10 }, (_, i) => definition(String(i)));
  const entries = wagers.map((wager, i) => [wager.code, {
    mode: "O", side: i === 9 ? null : "A", definition: snapshot(wager),
  }]);
  await seed(page, { ...emptyState(), wagers, day: { day: 1, wagers: Object.fromEntries(entries) } });
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("./");
  const before = await stored(page);
  await page.getByRole("button", { name: "Coin", exact: true }).click();
  await expect(page.getByText("1 choice left on Day 1.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to Today" }).press("Enter");
  const last = page.locator(".day-wager").last();
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(last.locator('[aria-pressed="true"]')).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
  await page.keyboard.press("Tab");
  await expect(last.locator(".side-control").first()).toBeFocused();
});

test("a circle and the first square give both sides the same space", async ({ page }) => {
  const wagers = [definition("O"), definition("C")];
  const entries = wagers.map((w) => [w.code, {
    mode: w.code, side: null, seed: w.code === "C", definition: snapshot(w),
  }]);
  await seed(page, { ...emptyState(), wagers, day: { day: 1, wagers: Object.fromEntries(entries) } });
  await page.goto("./");
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390, 820, 1280]) {
    await page.setViewportSize({ width, height: 780 });
    const sizes = await page.locator(".side-control").evaluateAll((buttons) => buttons.map((button) => [
      button.offsetWidth, button.offsetHeight, button.ariaPressed,
    ]));
    expect(sizes).toHaveLength(4);
    for (const [w, h, pressed] of sizes) {
      expect(Math.abs(w - sizes[0][0])).toBeLessThanOrEqual(1);
      expect(h).toBe(sizes[0][1]);
      expect(h).toBeGreaterThanOrEqual(44);
      expect(pressed).toBe("false");
    }
  }
});

test("late Null suspends a fixed reading and Restore returns the same Side", async ({ page }) => {
  const fixed = definition();
  const open = definition("Y");
  const bound = {
    mode: "C", seed: false, reference: "L", referenceSide: "A", side: "B",
    nulled: false, definition: snapshot(fixed),
  };
  await seed(page, {
    ...emptyState(),
    wagers: [fixed, open],
    ledger: historyWith(fixed, ["CA"]),
    day: {
      day: 2, date: "2026-07-17T00:00:00.000Z",
      wagers: {
        X: bound,
        Y: { mode: "O", side: null, nulled: false, definition: snapshot(open) },
      },
    },
  });
  await holdClock(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  const first = page.locator(".day-wager").first();
  await expect(first.locator(".locked-resolution")).toContainText("Do not do");
  await first.getByRole("button", { name: "Mark unavailable" }).click();
  await expect(first.locator(".locked-resolution")).toHaveCount(0);
  await expect(first).not.toHaveAttribute("data-shape");
  await page.reload();
  await first.getByRole("button", { name: "Mark available" }).click();
  await expect(first).toHaveAttribute("data-shape", "square");
  await expect(first.locator(".locked-resolution")).toContainText("Do not do");
  await expect(first.locator(".side-control")).toHaveCount(0);
  expect((await stored(page)).day.wagers.X).toMatchObject(bound);

  // The last unfilled Wager can become Null. Between phone and tablet
  // widths the resulting instruction needs an extra line.
  await page.setViewportSize({ width: 580, height: 1000 });
  await page.evaluate(() => document.fonts.ready);
  const before = await first.boundingBox();
  await page.locator(".day-wager").last().getByRole("button", { name: "Mark unavailable" }).click();
  await expect(page.locator(".today-heading")).toContainText("Ready to record");
  await page.clock.runFor(600);
  const undo = page.getByRole("button", { name: "Mark available" });
  await expect(undo).toBeVisible();
  expect((await first.boundingBox()).y).toBeCloseTo(before.y, 0);
  expect((await stored(page)).day.wagers.X).toMatchObject(bound);
  await page.reload();
  await undo.click();
  await expect(page.locator('.side-control[aria-pressed="false"]')).toHaveCount(2);
});

test("retiring and restoring the last Wager preserves history and keyboard focus", async ({ page }) => {
  const wager = definition();
  const state = { ...emptyState(), wagers: [wager], ledger: historyWith(wager, ["OA", "CB"]) };
  await seed(page, state);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("./");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Wagers").click();
  const before = await stored(page);
  await button("Retire").press("Enter");
  const retired = page.locator(".retired-list summary");
  await expect(retired).toBeFocused();
  await expect(retired).toBeInViewport({ ratio: 1 });
  await retired.press("Enter");
  await button("Restore").press("Enter");
  await expect(button("Edit")).toBeFocused();
  const after = await stored(page);
  expect(after.wagers).toEqual(before.wagers);
  expect(after.ledger).toEqual(before.ledger);
});

test("after the last retirement a Flip records the current Day without binding another", async ({ page }) => {
  await holdClock(page);
  const wager = definition();
  await seed(page, {
    ...emptyState(), wagers: [{ ...wager, retired: true }],
    day: {
      day: 1, date: "2026-07-16T00:00:00.000Z",
      wagers: { X: { mode: "O", side: "B", seed: false, nulled: false, definition: snapshot(wager) } },
    },
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Coin", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Record Day 1" })).toBeVisible();
  const coin = page.getByRole("slider");
  await coin.press("End");
  await coin.press("Enter");
  const ticket = page.getByRole("dialog", { name: "Record Day 1" });
  await expect(ticket.getByRole("heading", { name: "Day 1 recorded" })).toBeVisible();
  await expect(ticket).not.toContainText("Bound");
  await expect(ticket.locator(".event-reveal-all, .resolution-register")).toHaveCount(0);
  await expect(ticket.locator(".ledger-tape")).toContainText("X");
  await expectMark(ticket.locator(".ledger-tape"), "circle", "B");
  await page.clock.runFor(1000);
  await expect(page.locator(".surface--ledger")).toBeVisible();
  await expectMark(page.locator(".ledger-table tbody button"), "circle", "B");
  const state = await stored(page);
  expect(state.day).toBeNull();
  expect(state.ledger).toHaveLength(1);
  expect(state.ledger[0].entries.X).toEqual({ mode: "O", side: "B" });
});

test("Reset from Rules also clears the unbound draft", async ({ page }) => {
  await page.goto("./");
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await click("New wager");
  await page.getByLabel("Scope", { exact: true }).fill("A draft");
  await click("Rules");
  const dialog = page.getByRole("dialog");
  await click("Delete all data");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await click("Close");
  await expect(page.getByLabel("Scope", { exact: true })).toHaveValue("A draft");
  await click("Rules");
  await click("Delete all data");
  await dialog.getByRole("button", { name: "Delete all data" }).click();
  await click("New wager");
  await expect(page.getByLabel("Scope", { exact: true })).toHaveValue("");
});

test("a read-only browser keeps its Ledger and cannot issue an unsaved Ticket", async ({ page }) => {
  const wager = definition();
  const state = { ...emptyState(), wagers: [wager], ledger: historyWith(wager, ["OA", "CB"]) };
  await page.addInitScript((saved) => {
    localStorage.setItem("atdu3-state", JSON.stringify(saved));
    Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
  }, state);
  await page.goto("./");
  await page.getByRole("button", { name: "Ledger", exact: true }).click();
  await expectMark(page.locator("tbody .ledger-code").first(), "square", "B");
  await expectMark(page.locator("tbody .ledger-code").last(), "circle", "A");
  await page.getByRole("button", { name: "Coin", exact: true }).click();
  await page.getByRole("button", { name: "Lift coin" }).click();
  await page.getByRole("button", { name: "Flip", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("can’t save changes");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await stored(page)).toEqual(state);
});

test("a draft survives navigation without becoming a Wager and Cancel discards it", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 660 });
  await page.goto("./");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("New wager").click();
  await button("Save wager").click();
  await expect(page.getByLabel("Code")).toBeFocused();
  const header = page.locator(".app-header");
  async function expectLabelVisible(label) {
    const box = await page.locator("label").filter({ hasText: label }).boundingBox();
    const bar = await header.boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  }
  await expectLabelVisible("Code");
  await expect(page.getByLabel("Code")).toHaveAccessibleDescription("Enter a code.");
  await expect(page.locator(".builder .icon-button")).toBeInViewport({ ratio: 1 });
  await page.getByLabel("Code").fill("R");
  await page.getByLabel("Scope").fill("Scope of the distinction");
  await page.getByRole("radio", { name: /X via Y/ }).check();
  await page.getByLabel("X — Action").fill("X");
  await page.getByLabel(/Method A/).fill("Y");
  await page.getByLabel(/Method B/).fill("Y");
  await button("Save wager").click();
  await expect(page.getByLabel(/Method A/)).toBeFocused();
  await expectLabelVisible("Method A");
  await expect(page.getByText("Use two different methods.")).toHaveCount(1);
  for (const method of [/Method A/, /Method B/]) {
    await expect(page.getByLabel(method)).toHaveAccessibleDescription("Use two different methods.");
  }
  await page.getByLabel(/Method B/).fill("Z");
  for (const name of ["Ledger", "Coin", "Today", "Wagers"]) await button(name).click();
  await expect(page.getByLabel(/Method B/)).toHaveValue("Z");
  expect((await stored(page)).wagers).toEqual([]);
  await button("Cancel").click();
  await button("New wager").click();
  await expect(page.getByLabel("Scope")).toHaveValue("");
});

test("choosing the last Side keeps focus and position on Today until explicit navigation", async ({ page }) => {
  const wager = definition();
  const state = {
    ...emptyState(), wagers: [wager],
    day: {
      day: 1, date: "2026-07-16T00:00:00.000Z",
      wagers: { X: { mode: "O", side: null, seed: false, nulled: false, definition: snapshot(wager) } },
    },
  };
  await seed(page, state);
  await holdClock(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  const button = (name) => page.getByRole("button", { name, exact: typeof name === "string" });
  const a = button(/Side A/);
  const b = button(/Side B/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.fonts.ready);
  const before = await a.boundingBox();
  await a.press("Enter");
  await expect(a).toHaveAttribute("aria-pressed", "true");
  await page.clock.runFor(600);
  await expect(a).toBeFocused();
  expect((await stored(page)).day.wagers.X.side).toBe("A");
  expect((await a.boundingBox()).y).toBeCloseTo(before.y, 0);
  await b.press("Enter");
  await expect(b).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Tab");
  await page.clock.runFor(600);
  await expect(button("Mark unavailable")).toBeFocused();
  await button("Rules").click();
  await button("Close").click();
  await expect(b).toHaveAttribute("aria-pressed", "true");
  expect((await stored(page)).day.wagers.X.side).toBe("B");
  await a.click();
  await expect(a).toHaveAttribute("aria-pressed", "true");
  await button("Wagers").click();
  await expect(button("Edit")).toBeVisible();
  await button("Today").click();
  await expect(a).toHaveAttribute("aria-pressed", "true");
  await b.click();
  await expect(b).toHaveAttribute("aria-pressed", "true");
  await page.clock.runFor(600);
  await button("Go to Coin").press("Enter");
  await expect(page.getByRole("heading", { name: "Prepare Day 2" })).toBeVisible();
});

test("Rules keeps the exact bounds and a new simulation does not alter the live state", async ({ page }) => {
  await page.addInitScript(() => {
    const original = crypto.getRandomValues.bind(crypto);
    window.tosses = 0;
    crypto.getRandomValues = (values) => {
      if (values instanceof Uint32Array && values.length === 1) window.tosses++;
      return original(values);
    };
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Rules" }).click();
  const before = await stored(page);
  const toggle = page.getByText("Simulation", { exact: true });
  await expect(page.locator(".simulation")).toHaveCount(0);
  await toggle.click();
  await expect(page.locator(".simulation")).toBeVisible();
  const sample = await page.locator(".simulation").innerText();
  await toggle.click();
  await toggle.click();
  await expect(page.locator(".simulation")).toBeVisible();
  expect(await page.locator(".simulation").innerText()).toBe(sample);
  const marks = () => page.locator(".simulation__expected").evaluateAll((nodes) =>
    nodes.map((el) => Number.parseFloat(el.style.left) / 100));
  const check = async () => {
    const values = await marks();
    expect(values).toHaveLength(5);
    values.forEach((value, i) => expect(value).toBeCloseTo((2 + 3 * i / 4) / 7, 5));
    await expect(page.locator(".binomial-bars .is-observed")).toHaveCount(1);
    await expect(page.locator(".binomial-bars")).toHaveAccessibleName(/circle/i);
    await expect(page.locator("main")).not.toContainText(/Second flip|Last side|inversion/i);
  };
  await check();
  await page.getByRole("button", { name: "Run again" }).click();
  await check();
  expect(await stored(page)).toEqual(before);
  expect(await page.evaluate(() => window.tosses)).toBe(0);
});

test("reset defaults to Cancel and clears the draft only after confirmation", async ({ page }) => {
  const wager = definition();
  await seed(page, { ...emptyState(), wagers: [wager], ledger: historyWith(wager, ["OA"]) });
  await page.goto("./");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Wagers").click();
  await button("Edit").click();
  await page.getByLabel("Scope").fill("Unbound revision");
  const before = await stored(page);
  await button("Rules").click();
  const dialog = page.getByRole("dialog");
  for (const dismiss of ["Escape", "Enter", "backdrop"]) {
    await button("Delete all data").click();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    if (dismiss === "backdrop") await page.mouse.click(4, 4);
    else await page.keyboard.press(dismiss);
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Simulation", { exact: true })).toBeVisible();
    expect(await stored(page)).toEqual(before);
  }
  await button("Close").click();
  await expect(page.getByLabel("Scope")).toHaveValue("Unbound revision");
  await button("Rules").click();
  await button("Delete all data").click();
  await dialog.getByRole("button", { name: "Delete all data" }).click();
  await expect(button("New wager")).toBeVisible();
  const reset = await stored(page);
  expect(reset.ledger).toEqual([]);
  expect(reset.wagers).toEqual([]);
  await button("New wager").click();
  await expect(page.getByLabel("Scope")).toHaveValue("");
});

test("same-frame choices for separate Wagers are saved in order on Today and Coin", async ({ page }) => {
  const wagers = [definition("E"), definition("R")];
  const open = (wager) => ({ mode: "O", side: null, seed: false, nulled: false, definition: snapshot(wager) });
  await seed(page, {
    ...emptyState(), wagers,
    day: { day: 1, date: "", wagers: { E: open(wagers[0]), R: open(wagers[1]) } },
  });
  await page.goto("./");
  await page.locator(".day-wager").first().waitFor();
  await page.evaluate(() => {
    // Queue the second choice before the first storage transaction can finish.
    document.querySelectorAll(".side-control--a")[0].click();
    document.querySelectorAll(".side-control--b")[1].click();
  });
  await expect(page.locator(".today-heading")).toContainText("Ready to record");
  const { day, revision } = await stored(page);
  expect(day.wagers.E.side).toBe("A");
  expect(day.wagers.R.side).toBe("B");
  expect(revision).toBe(2);
  await goToCoin(page);
  await expect(page.getByRole("button", { name: "Lift coin" })).toBeVisible();
  await page.getByRole("switch", { checked: true }).evaluateAll((nodes) => {
    nodes.forEach((button) => button.click());
  });
  await expect.poll(async () => (await stored(page)).nextNull).toEqual({ E: true, R: true });
  // Two taps on the same switch in one write cycle must cancel out.
  await page.getByRole("switch").first().evaluate((button) => { button.click(); button.click(); });
  await expect.poll(async () => (await stored(page)).revision).toBe(6);
  expect((await stored(page)).nextNull).toEqual({ E: true, R: true });
});

test("a quick reversal keeps the last choice and a void cannot be undone by a queued side tap", async ({ page }) => {
  const wager = definition();
  const entry = { mode: "O", side: "A", definition: snapshot(wager) };
  await seed(page, { ...emptyState(), wagers: [wager], day: { day: 1, wagers: { X: entry } } });
  await page.goto("./");
  const choices = page.locator(".side-control");
  await expect(choices.first()).toHaveAttribute("aria-pressed", "true");
  await choices.evaluateAll(([a, b]) => { b.click(); a.click(); a.click(); });
  await expect.poll(async () => (await stored(page)).revision).toBe(2);
  await expect(choices.first()).toHaveAttribute("aria-pressed", "true");
  await page.locator(".day-wager").evaluate((card) => {
    card.querySelector(".text-button").click();
    card.querySelector(".side-control--b").click();
  });
  await page.getByRole("button", { name: "Mark available" }).click();
  await expect(page.getByRole("status")).toHaveText("1 choice left");
  await expect.poll(async () => (await stored(page)).revision).toBe(4);
  await page.reload();
  await expect(choices).toHaveCount(2);
  expect((await stored(page)).day.wagers.X).toMatchObject({ side: null, nulled: false });
});

test("numeric Codes follow Ledger columns in the record and live order on Today", async ({ page }) => {
  const columns = ["Z", "7", "M", "2", "A", ...Array.from({ length: 15 }, (_, i) => String(i + 10))];
  const wagers = columns.map((code) => definition(code));
  const bound = Object.fromEntries(wagers.map((wager) => [
    wager.code, { mode: "O", side: "A", definition: snapshot(wager) },
  ]));
  await seed(page, { ...emptyState(), wagers, day: { day: 1, date: "", wagers: bound }, nextNull: { M: true } });
  // Hold the record in place while checking the same row in both orientations.
  await holdClock(page);
  await page.goto("./");
  await goToCoin(page);
  const slider = page.getByRole("slider");
  await slider.press("End");
  await slider.press("Enter");
  const tape = page.locator(".ledger-tape");
  await expect(tape.locator(":scope > span")).toHaveText(columns);
  await expect(tape.locator('.ledger-mark[data-shape="circle"][data-side="A"]')).toHaveCount(columns.length);
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [[320, 568], [568, 320]]) {
    await page.setViewportSize({ width, height });
    const overflow = await tape.evaluate((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return Math.max(-top, bottom - innerHeight, row.scrollHeight - row.clientHeight, row.scrollWidth - row.clientWidth);
    });
    expect(overflow).toBeLessThanOrEqual(1);
  }
  await page.keyboard.press("Escape");
  await page.clock.resume();
  const codes = [...columns.filter((code) => code !== "M"), "M"];
  const receipt = page.locator(".day-wager .wager-identity strong");
  await expect(receipt).toHaveText(codes);
  const saved = await stored(page);
  await page.reload();
  await expect(receipt).toHaveText(codes);
  expect(await stored(page)).toEqual(saved);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Ledger", exact: true }).click();
  await expect(page.locator(".ledger-table thead button")).toHaveText(columns);

  // At double text size, even offscreen columns need room for a full mark.
  await page.setViewportSize({ width: 430, height: 900 });
  const cellsFit = await page.locator(".ledger-table").evaluate(async (table) => {
    document.documentElement.style.fontSize = "200%";
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const width = table.querySelector(".ledger-code").offsetWidth;
    return [...table.querySelectorAll("td")].every((cell) => cell.clientWidth >= width);
  });
  expect(cellsFit).toBe(true);
});

test("a bound Day stays current after the last retirement, including on reload", async ({ page }) => {
  const wager = definition();
  await seed(page, {
    ...emptyState(), wagers: [{ ...wager, retired: true }],
    day: { day: 4, date: "", wagers: { X: { mode: "O", side: null, definition: snapshot(wager) } } },
  });
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Day 4" })).toBeVisible();
  await page.getByRole("button", { name: "Wagers", exact: true }).click();
  await expect(page.locator("main")).toContainText("Day 4 is still in progress");
  await expect(page.getByRole("button", { name: "New wager", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await page.getByRole("button", { name: /Side B/ }).click();
  await goToCoin(page);
  await expect(page.getByRole("heading", { name: "Record Day 4" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Day 4", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Side B/ })).toHaveAttribute("aria-pressed", "true");
});

test("a code used only by the current day still belongs to its wager", async ({ page }) => {
  const wager = definition("M");
  await seed(page, { ...emptyState(), day: {
    day: 1, date: "", wagers: { M: { mode: "O", side: null, definition: snapshot(wager) } },
  } });
  await page.goto("./");
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await click("Wagers");
  await click("New wager");
  await page.getByLabel("Code", { exact: true }).fill("M");
  await click("Save wager");
  await expect(page.getByText("That code is already in use.")).toBeVisible();
});

test("a legacy Ledger keeps Codes even when the definitions were never saved", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("atdu2-l", JSON.stringify([
      { day: 1, date: "", entries: { L: { mode: "C", side: "B" } } },
      { day: 2, date: "", entries: { L: { mode: "O", side: "A" } } },
    ]));
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Ledger", exact: true }).click();
  await expect(page.locator("thead button")).toHaveText("L");
  const cells = page.locator("tbody .ledger-code");
  await expectMark(cells.first(), "circle", "A");
  await expectMark(cells.last(), "square", "B");
  await expect(cells.first()).toHaveAccessibleName("Day 2 · L · Side A · Circle");
  await expect(cells.last()).toHaveAccessibleName("Day 1 · L · Side B · Square");
  await expect(cells.first()).not.toHaveAttribute("title");
  await expect(page.locator(".wager-geometry")).toHaveCount(0);
  await page.locator("thead button").press("ArrowDown");
  await expect(page.locator("tbody button").first()).toBeFocused();
  await page.getByRole("button", { name: "Wagers", exact: true }).click();
  await page.getByRole("button", { name: "New wager", exact: true }).click();
  await page.getByLabel("Code", { exact: true }).fill("L");
  await page.getByRole("button", { name: "Save wager", exact: true }).click();
  await expect(page.getByText("That code is already in use.")).toBeVisible();
  expect((await stored(page)).wagers).toEqual([]);
});

test("a release and a landing each give one pulse, including when recording a day", async ({ page }) => {
  await holdClock(page);
  const wager = definition();
  await seed(page, {
    ...emptyState(), wagers: [wager],
    day: {
      day: 1, date: "2026-07-16T00:00:00.000Z",
      wagers: { X: { mode: "O", side: "B", seed: false, nulled: false, definition: snapshot(wager) } },
    },
  });
  await page.addInitScript(() => {
    window.pulses = [];
    Object.defineProperty(navigator, "vibrate", {
      value() {
        window.pulses.push(document.querySelector(".flip-event")?.dataset.phase || "coin");
        return true;
      },
    });
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Coin", exact: true }).click();
  const coin = page.getByRole("slider");
  await coin.press("End");
  await page.evaluate(() => { window.pulses.length = 0; });
  await coin.press("Enter");
  const dialog = page.getByRole("dialog");
  const next = dialog.getByRole("button", { name: "Next" });
  for (const phase of ["record", "day", "load"]) {
    await expect(dialog).toHaveAttribute("data-phase", phase);
    await next.click();
  }
  await expect(dialog).toHaveAttribute("data-phase", "land");
  await expect.poll(() => page.evaluate(() => window.pulses)).toEqual(["coin", "land"]);
});
