import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { FLIP_MS, rotationAt } from "../src/coin/mechanics.js";

const appUrl = new URL("../src/App.jsx", import.meta.url);
const cssUrl = new URL("../src/App.css", import.meta.url);
const modelUrl = new URL("../src/model.js", import.meta.url);
const engineUrl = new URL("../src/engine.js", import.meta.url);

test("four primary surfaces and a secondary Rules utility are unique", async () => {
  const source = await readFile(appUrl, "utf8");
  for (const entry of [
    '{ id: "wager", label: "Wagers" }',
    '{ id: "today", label: "Today" }',
    '{ id: "coin", label: "Coin" }',
    '{ id: "ledger", label: "Ledger" }',
  ]) assert.equal(source.split(entry).length - 1, 1);
  assert.match(source, /className="rules-button"[\s\S]*?>Rules</);
  assert.doesNotMatch(source, /id: "rule"/);
});

test("startup shows pending results first and resumes any saved day on Today", async () => {
  const source = await readFile(appUrl, "utf8");
  assert.match(source, /if \(state\.pendingReveal\) return "coin"/);
  assert.match(source, /if \(!state\.wagers\.some[\s\S]*?return "wager"/);
  assert.match(source, /if \(state\.day\) return "today"/);
});

test("The editor previews both sides and saves one set of variables", async () => {
  const source = await readFile(appUrl, "utf8");
  assert.match(source, /label="Scope"/);
  assert.match(source, /<WagerGeometry wager=\{preview\}/);
  assert.match(source, /"Save changes" : "Save wager"/);
  assert.match(source, /variables: \{ \.\.\.candidate\.variables \}/);
  assert.doesNotMatch(source, /placeholder="(morning|work|exercise|email|friend)/i);
});

test("canonical Wagers store variables and derive Side readings", async () => {
  const model = await readFile(modelUrl, "utf8");
  assert.match(model, /export function deriveSides/);
  assert.match(model, /const candidate = \{ code, scope, constructor, variables \}/);
  assert.match(model, /wager: valid \? \{ \.\.\.candidate, revision: 1, retired: false \}/);
  assert.doesNotMatch(model, /wager: valid[\s\S]{0,180}\ba:/);
  assert.match(model, /legacySides[\s\S]*needsRebind: true/);
});

test("v3 state owns one authoritative storage key and legacy read keys", async () => {
  const model = await readFile(modelUrl, "utf8");
  const storage = await readFile(new URL("../src/storage.js", import.meta.url), "utf8");
  assert.match(model, /state: "atdu3-state"/);
  assert.match(model, /legacyWagers: "atdu2-w"/);
  assert.match(storage, /const key = STORAGE_KEYS\.state/);
  assert.match(storage, /migrateLegacyState\(/);
  assert.equal(storage.match(/localStorage\.setItem\(/g).length, 1);
  assert.match(storage, /localStorage\.setItem\(key, saved\.raw\)/);
});

test("the day is saved before results appear", async () => {
  const source = await readFile(appUrl, "utf8");
  const engine = await readFile(engineUrl, "utf8");
  assert.match(engine, /export function commitAndPrepareNight/);
  assert.match(engine, /pendingReveal: nextDay \? \{ day: dayNumber, closingDay:/);
  assert.match(source, /const next = await write\(\)[\s\S]*event: reveal\(\)/);
  assert.match(source, /return replaceState\(\(state\) => \{\s*night = commitAndPrepareNight\(state\)/);
});

test("refresh opens saved results without another draw", async () => {
  const source = await readFile(appUrl, "utf8");
  assert.match(source, /savedReveal\(first.state, "resume"\)/);
  assert.match(source, /savedReveal\(next.state, [^)]*"held"\)/);
  assert.match(source, /acknowledgeReveal\(\)/);
});

test("a completed day offers an explicit way to return to Coin", async () => {
  const source = await readFile(appUrl, "utf8");
  const today = source.slice(source.indexOf("function TodaySurface"), source.indexOf("function NextDayPreflight"));
  assert.match(today, /saveDay\(\(bound\) =>/);
  assert.match(today, /!remaining[\s\S]*?onClick=\{goCoin\}>Go to Coin/);
  const saveDay = source.slice(source.indexOf("function saveDay"), source.indexOf("function saveNextNull"));
  assert.doesNotMatch(saveDay, /navigate\(|setTimeout/);
});

test("the flip, saved results and Today use the same wager and available sides", async () => {
  const source = await readFile(appUrl, "utf8");
  const live = source.slice(source.indexOf("function canChoose"), source.indexOf("function orderedCodes"));
  assert.match(live, /entry\.mode === "O" \|\| entry\.seed/);
  assert.doesNotMatch(live, /Go to Today|resolution-register/);
  assert.match(live, /if \(index \+ 1 >= results.length\) return onFinished\(\)/);
  assert.match(live, /<FixedSide wager=\{wager\} side=\{current.side\}/);
  assert.match(live, /<FixedSide wager=\{wager\} side=\{side\}/);
  assert.doesNotMatch(live, /referenceSide|\.reference\b|MemorySlot|inversion|decides?|>Constrained/i);
});

test("a toss shows both sides until it lands", async () => {
  const source = await readFile(appUrl, "utf8");
  const reveal = source.slice(source.indexOf("function FlipEvent"), source.indexOf("function LedgerTape"));
  assert.match(reveal, /landed && !canChoose\(current\)\s*\? <FixedSide/);
  assert.match(reveal, /data-shape=\{landed \? markShape\(current\) : undefined\}/);
  assert.match(reveal, /<WagerGeometry wager=\{wager\}/);
  assert.match(reveal, /landed \|\| \(turning && !reducedMotion\) \? Number\(current.mode === "C"\) : startFace/);
});

test("either face launches identically and lands on the saved result at every pace", () => {
  for (const duration of [FLIP_MS, FLIP_MS * .65, FLIP_MS * .26]) {
    for (const from of [0, 1]) {
      for (const to of [0, 1]) {
        let angle = rotationAt(0, duration, from, to);
        assert.equal(angle, from);
        for (let frame = 1; frame <= 100; frame++) {
          const t = frame / 100;
          const next = rotationAt(t, duration, from, to);
          if (t <= .5) assert.equal(next, rotationAt(t, duration, from, 1 - to));
          assert.ok(next > angle);
          angle = next;
        }
        assert.equal(angle % 2, to);
      }
    }
  }
});

test("the Coin gesture remains physical, keyboard operable, guarded, and skippable", async () => {
  const source = await readFile(appUrl, "utf8");
  assert.match(source, /role="slider"/);
  assert.match(source, /onPointerDown/);
  assert.match(source, /\["Enter", " "\]/);
  assert.match(source, /if \(event \|\| saving\.current\) return/);
  assert.match(source, /Show results/);
  assert.match(source, /prefers-reduced-motion: reduce/);
});

test("unavailability before and after a flip preserves the two distinct behaviors", async () => {
  const source = await readFile(appUrl, "utf8");
  const engine = await readFile(engineUrl, "utf8");
  assert.match(engine, /const liveCodes = codes\.filter/);
  assert.match(engine, /mode: null,[\s\S]*predeclared: true/);
  assert.match(source, /Mark unavailable/);
  assert.match(source, /!predeclared &&/);
  assert.match(source, /Mark available/);
  assert.doesNotMatch(source, /failed|refused|disobeyed/i);
});

test("visual depth has one meaning across Today", async () => {
  const styles = await readFile(cssUrl, "utf8");
  assert.match(styles, /\.side-control \{[\s\S]*?background: transparent/);
  assert.match(styles, /\.side-control--a\.is-selected,\s*\.locked-resolution--a \{[\s\S]*?background: var\(--side-a-soft\)/);
  assert.match(styles, /\.side-control--b\.is-selected,\s*\.locked-resolution--b \{[\s\S]*?background: var\(--side-b-soft\)/);
  assert.match(styles, /\.side-control\.is-excluded \{[\s\S]*?background: var\(--metal\)[\s\S]*?box-shadow: inset/);
});

test("Side neutrality uses equal geometry and two non-valued accents", async () => {
  const styles = await readFile(cssUrl, "utf8");
  const mark = await readFile(new URL("../public/icons/mark.svg", import.meta.url), "utf8");
  const accents = ["a", "b"].map((side) => styles.match(new RegExp("--side-" + side + ": (#[a-f0-9]{6});"))[1]);
  for (const color of accents) assert.ok(mark.includes(color));
  assert.notEqual(accents[0], accents[1]);
  const luminance = accents.map((color) => color.slice(1).match(/../g)
    .map((pair) => Number.parseInt(pair, 16) / 255)
    .map((c) => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0));
  assert.ok(Math.abs(luminance[0] - luminance[1]) < .002);
  assert.match(styles, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.doesNotMatch(styles, /--side-a: (red|green)|--side-b: (red|green)/i);
});

test("long content and twenty-item surfaces use bounded responsive grids", async () => {
  const styles = await readFile(cssUrl, "utf8");
  const model = await readFile(modelUrl, "utf8");
  assert.match(model, /scope: 72/);
  assert.match(model, /term: 72/);
  assert.match(styles, /overflow-wrap: anywhere/);
  assert.match(styles, /\.day-board--plain[\s\S]*?grid-template-columns: repeat\(2/);
  assert.match(styles, /@media \(max-width: 700px\)[\s\S]*?\.day-board--plain[\s\S]*?grid-template-columns: minmax\(0, 1fr\)/);
});

test("Ledger stays newest-first and shares the recorded marks with the day", async () => {
  const source = await readFile(appUrl, "utf8");
  assert.match(source, /\[\.\.\.ledger\]\.sort\(\(left, right\) => right\.day - left\.day\)/);
  assert.match(source, /<LedgerMark entry=\{day.entries\[code\]\}/);
  assert.match(source, /data-shape=\{markShape\(entry\)\} data-side=\{entry.side\}/);
  assert.doesNotMatch(source, /MemorySlot|Last side on tails|flip-face/);
});

test("Rules explain the first square and keep the simulation separate", async () => {
  const source = await readFile(appUrl, "utf8");
  const rules = source.slice(source.indexOf("function RuleSurface"), source.indexOf("const NAVIGATION"));
  assert.match(rules, /<summary>How the flip works<\/summary>/);
  assert.match(rules, /equal chance of a circle or a square/);
  assert.match(rules, /first square for each wager shows both sides/);
  assert.doesNotMatch(rules, /second flip|last side|invert|\bheads\b|\btails\b/i);
  assert.equal(rules.match(/<FairDistribution/g).length, 1);
  assert.match(rules, /<summary>Simulation<\/summary>/);
  assert.match(rules, /2\/7 to 5\/7/);
  assert.doesNotMatch(rules, /success rate|adherence|winning Side|streak|recommendation/i);
});

test("production copy contains no gambling value structure", async () => {
  const source = await readFile(appUrl, "utf8");
  assert.doesNotMatch(source, /credits?|payout|jackpot|payline|near miss|house advantage|reroll|winning Side/i);
});
