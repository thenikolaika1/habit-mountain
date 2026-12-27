/* Browser regression tests: local HTTP server + synthetic data only.
 * ROOT=... selects baseline for RED; CHROMIUM_PATH selects installed Chromium.
 * No real-user data, network writes, or project modifications.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const http = require("node:http");
const { chromium } = require("playwright");
const root = path.resolve(process.env.ROOT || path.join(__dirname, ".."));
const seed = {
  schemaVersion: 3,
  habits: [
    { id: "read", name: "Чтение", type: "numeric", unit: "страницы", color: "#7a5cd6", icon: "📚", createdAt: "2026-12-01T12:00:00Z", archived: false },
    { id: "walk", name: "Прогулка", type: "boolean", unit: "", color: "#2f9e6e", icon: "🌱", createdAt: "2026-12-01T12:00:00Z", archived: false },
  ],
  entries: { read: { "2026-12-26": [2, 3] }, walk: { "2026-12-26": true } },
  meta: { onboardingCompleted: true, firstAscentStart: "2026-12-01", lastSeenMonth: "2026-12", settings: { theme: "light", notificationsEnabled: false, defaultUnit: "раз" } },
};
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };
const server = http.createServer(async (req, res) => {
  try {
    const prefix = "/habit-mountain/";
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (!pathname.startsWith(prefix)) return res.writeHead(404).end();
    const file = path.resolve(root, pathname.slice(prefix.length) || "index.html");
    if (!file.startsWith(root + path.sep)) return res.writeHead(404).end();
    const bytes = await fs.readFile(file);
    res.setHeader("Content-Type", mime[path.extname(file)] || "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    res.end(bytes);
  } catch { res.writeHead(404).end(); }
});
let browser, base, passed = 0, failed = 0;
async function scenario(name, route, fn, { width = 320, theme = "light", reducedMotion = "reduce", fixture = seed } = {}) {
  if (process.env.TEST_FILTER && !new RegExp(process.env.TEST_FILTER, "i").test(name)) return;
  const context = await browser.newContext({
    viewport: { width, height: 780 }, deviceScaleFactor: 1,
    isMobile: true, hasTouch: true, timezoneId: "UTC", reducedMotion,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(2500);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.clock.setFixedTime(new Date("2026-12-27T12:00:00Z"));
  await context.addInitScript(({ seed, theme }) => {
    const key = "habit-mountain:v1";
    if (!localStorage.getItem(key)) {
      seed.meta.settings.theme = theme;
      localStorage.setItem(key, JSON.stringify(seed));
    }
  }, { seed: fixture, theme });
  try {
    await page.goto(base + "#/" + route, { waitUntil: "domcontentloaded" });
    await page.locator(".view h1").waitFor();
    await fn(page);
    assert.deepEqual(errors, [], "unexpected JavaScript exceptions");
    console.log("PASS", name);
    passed++;
  } catch (err) {
    failed++;
    console.error("FAIL", name, "-", err.message.replace(/\s+/g, " "));
  } finally { await context.close(); }
}
async function target(page, selector, size = 44) {
  const loc = page.locator(selector);
  assert.ok(await loc.count(), `target missing: ${selector}`);
  let visible = 0;
  for (const el of await loc.all()) {
    const box = await el.boundingBox();
    if (!box) continue;
    visible++;
    assert.ok(box.width >= size - 0.75 && box.height >= size - 0.75,
      `${selector} ${box.width.toFixed(1)}×${box.height.toFixed(1)} smaller than ${size}px`);
  }
  assert.ok(visible > 0, `no visible target: ${selector}`);
}
async function contrast(page, selector) {
  const result = await page.locator(selector).evaluate(el => {
    // Calendar day-number is plain text over a solid CSS background. Account
    // for the button's opacity against its actual nearest opaque ancestor.
    const rgb = c => {
      const v = c.match(/[\d.]+/g)?.map(Number);
      return v?.length >= 3 ? [v[0], v[1], v[2], v[3] ?? 1] : [0, 0, 0, 0];
    };
    const blend = (top, bottom, opacity = top[3]) => [
      ...[0, 1, 2].map(i => top[i] * opacity + bottom[i] * (1 - opacity)), 1,
    ];
    const background = node => {
      let color = [255, 255, 255, 1];
      const stack = [];
      for (let cur = node; cur; cur = cur.parentElement) stack.unshift(cur);
      for (const cur of stack) color = blend(rgb(getComputedStyle(cur).backgroundColor), color);
      return color;
    };
    const button = el.closest("button");
    const outside = background(button.parentElement);
    const bg = background(button);
    const opacity = Number(getComputedStyle(button).opacity);
    const fg = rgb(getComputedStyle(el).color);
    const paintedBg = blend(bg, outside, opacity);
    const paintedFg = blend(blend(fg, bg), outside, opacity);
    const luminance = c => [0.2126, 0.7152, 0.0722].reduce((sum, factor, i) => {
      const x = c[i] / 255;
      return sum + factor * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
    }, 0);
    const levels = [luminance(paintedBg), luminance(paintedFg)].sort((a, b) => b - a);
    return (levels[0] + .05) / (levels[1] + .05);
  });
  assert.ok(result >= 4.5, `${selector} contrast ${result.toFixed(2)}:1 < 4.5:1`);
}
async function main() {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}/habit-mountain/`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
  for (const theme of ["light", "dark"]) {
    await scenario(`320px theme label and controls do not overlap (${theme})`, "settings", async p => {
      const result = await p.locator("#theme-picker").evaluate(picker => {
        const row = picker.closest(".settings-row"), label = row.querySelector(".settings-row-label");
        const pickerRect = picker.getBoundingClientRect(), labelRect = label.getBoundingClientRect();
        const overlap = Math.min(pickerRect.right,labelRect.right)-Math.max(pickerRect.left,labelRect.left)>1 &&
          Math.min(pickerRect.bottom,labelRect.bottom)-Math.max(pickerRect.top,labelRect.top)>1;
        return { overlap, labelWidth: label.clientWidth, labelScrollWidth: label.scrollWidth,
          documentWidth: document.documentElement.scrollWidth, viewport: window.innerWidth };
      });
      assert.ok(result.labelWidth > 0 && result.labelScrollWidth <= result.labelWidth + 1, JSON.stringify(result));
      assert.equal(result.overlap, false, JSON.stringify(result));
      assert.ok(result.documentWidth <= result.viewport, JSON.stringify(result));
    }, { theme });
    for (const [state, date] of [["future","2026-12-28"],["completed","2026-12-26"],["today","2026-12-27"]]) {
      await scenario(`calendar ${state} date contrast (${theme})`, "progress",
        p => contrast(p, `.calendar-day[data-date-key="${date}"] .calendar-day-value`), { theme });
    }
  }
  for (const theme of ["light", "dark"]) {
    await scenario(`photo scrims use gentle v53 fade without v54 dark plateau (${theme})`, "habits", async p => {
      const gentle = async (selector, paddingTop) => {
        const scrims = p.locator(selector);
        assert.ok(await scrims.count(), selector + " missing");
        for (const item of await scrims.all()) {
          const style = await item.evaluate(el => {
            const c = getComputedStyle(el);
            return { gradient: c.backgroundImage, top: c.paddingTop };
          });
          assert.equal(style.gradient, "linear-gradient(to top, rgba(12, 23, 16, 0.82), rgba(12, 23, 16, 0))");
          assert.equal(style.top, paddingTop);
        }
      };
      await gentle(".habit-card .media-card-scrim", "12px");
      await gentle(".popular-habit-card-scrim", "16px");
      await p.locator('.tab-item[href="#/challenges"]').click();
      await p.locator(".challenge-card .media-card-scrim").first().waitFor();
      await gentle(".challenge-card .media-card-scrim", "12px");
      // The same shared scrim is also used by incomplete achievement cards.
      await p.locator('.tab-item[href="#/achievements"]').click();
      await p.getByRole("heading", { name: "Достижения", exact: true }).waitFor();
      if (await p.locator(".achievement-card .media-card-scrim").count()) {
        await gentle(".achievement-card .media-card-scrim", "12px");
      }
    }, { theme, width: 390 });
  }
  await scenario("navigation exposes current page, including habit details", "habits/read", async p => {
    assert.equal(await p.locator('.tab-item[aria-current="page"]').count(), 1);
    assert.equal(await p.locator('.tab-item[aria-current="page"]').getAttribute("href"), "#/habits");
    await p.locator('.tab-item[href="#/settings"]').click();
    await p.locator("#theme-picker").waitFor();
    assert.equal(await p.locator('.tab-item[aria-current="page"]').getAttribute("href"), "#/settings");
  });
  await scenario("modal exposes accessible dialog name", "habits", async p => {
    await p.locator("#add-habit-fab").click();
    const dialog = p.getByRole("dialog", { name: "Новая привычка" });
    assert.equal(await dialog.count(), 1);
    assert.equal(await dialog.getAttribute("aria-modal"), "true");
  });
  await scenario("modal traps keyboard focus until Escape restores opener", "habits", async p => {
    await p.locator("#add-habit-fab").focus();
    await p.keyboard.press("Enter");
    await p.locator(".modal-sheet").waitFor();
    assert.equal(await p.evaluate(() => !!document.activeElement?.closest(".modal-sheet")), true, "initial focus not in modal");
    for (const key of ["Shift+Tab", "Tab", ...Array(14).fill("Tab"), ...Array(14).fill("Shift+Tab")]) {
      await p.keyboard.press(key);
      assert.ok(await p.evaluate(() => !!document.activeElement?.closest(".modal-sheet")), `focus escaped dialog on ${key}`);
    }
    assert.equal(await p.locator("#app").evaluate(el=>el.inert), true, "background remains interactive");
    await p.keyboard.press("Escape");
    await p.locator(".modal-sheet").waitFor({ state: "detached" });
    assert.equal(await p.evaluate(() => document.activeElement?.id), "add-habit-fab");
    assert.equal(await p.locator("#app").evaluate(el=>el.inert), false);
  });
  await scenario("confirm cancellation restores original edit opener", "habits", async p => {
    const edit = p.locator('.habit-card[data-habit-id="walk"] [data-action="edit"]');
    await edit.click();
    await p.locator("#habit-complete").click();
    assert.equal(await p.evaluate(() => document.activeElement?.id), "confirm-cancel");
    await p.keyboard.press("Escape");
    await p.locator(".modal-sheet").waitFor({ state: "detached" });
    assert.ok(await edit.evaluate(el=>document.activeElement===el), "focus did not return to initial edit control");
  });
  for (const key of ["Enter", "Space"]) {
    await scenario(`challenge opens via ${key}`, "challenges", async p => {
      const card = p.locator(".challenge-card").first();
      const title = await card.locator(".media-card-title").textContent();
      await card.focus();
      await p.keyboard.press(key);
      // A timeout here is the actual missing keyboard activation, not a mocked click.
      await p.locator(".modal-sheet").waitFor({ timeout: 900 });
      assert.equal(await p.locator(".modal-header h2").textContent(), title);
    });
  }
  await scenario("theme picker announces and persists exactly one active state", "settings", async p => {
    assert.equal(await p.locator('#theme-picker button[aria-pressed="true"]').count(), 1);
    assert.equal(await p.locator('#theme-picker [data-value="light"]').getAttribute("aria-pressed"), "true");
    await p.locator('#theme-picker [data-value="dark"]').focus();
    await p.keyboard.press("Enter");
    await p.waitForFunction(()=>document.documentElement.dataset.theme==="dark");
    assert.equal(await p.locator('#theme-picker button[aria-pressed="true"]').count(), 1);
    assert.equal(await p.locator('#theme-picker [data-value="dark"]').getAttribute("aria-pressed"), "true");
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForFunction(()=>document.documentElement.dataset.theme==="dark");
    assert.equal(await p.locator('#theme-picker [data-value="dark"]').getAttribute("aria-pressed"), "true");
  });
  await scenario("unit listbox keyboard opens, moves focus, escapes and selects", "settings", async p => {
    const trigger = p.locator("#default-unit-trigger");
    await trigger.focus();
    await p.keyboard.press("Enter");
    assert.equal(await trigger.getAttribute("aria-expanded"), "true");
    assert.equal(await p.evaluate(()=>document.activeElement?.getAttribute("role")), "option");
    const first = await p.evaluate(()=>document.activeElement?.dataset.value);
    await p.keyboard.press("ArrowDown");
    assert.notEqual(await p.evaluate(()=>document.activeElement?.dataset.value), first);
    await p.keyboard.press("Escape");
    assert.equal(await trigger.getAttribute("aria-expanded"), "false");
    assert.equal(await p.evaluate(()=>document.activeElement?.id), "default-unit-trigger");
    await p.keyboard.press("Enter");
    await p.keyboard.press("End");
    const last = await p.evaluate(()=>document.activeElement?.dataset.value);
    assert.equal(last, "шагов");
    await p.keyboard.press("Enter");
    assert.equal(await trigger.getAttribute("aria-expanded"), "false");
    assert.equal(await p.evaluate(()=>document.activeElement?.id), "default-unit-trigger");
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem("habit-mountain:v1")).meta.settings.defaultUnit), last);
  });
  await scenario("progress calendar day announces full date, today and completion state", "progress", async p => {
    const today = p.locator('.calendar-day[data-date-key="2026-12-27"]');
    const done = p.locator('.calendar-day[data-date-key="2026-12-26"]');
    assert.equal(await today.getAttribute("aria-current"), "date");
    assert.match(await today.getAttribute("aria-label") || "", /27\s+декабр[а-яё]*\s+2026/u);
    assert.match(await done.getAttribute("aria-label") || "", /26\s+декабр[а-яё]*\s+2026/u);
    assert.match(await done.getAttribute("aria-label") || "", /выполн|2\s+из\s+2/i);
    await done.click();
    assert.equal(await done.getAttribute("aria-pressed"), "true");
    await p.keyboard.press("Escape");
  });
  await scenario("habit date announces full date, today and completion state", "habits/read", async p => {
    const today = p.locator('.day-pill[data-date-key="2026-12-27"]');
    const done = p.locator('.day-pill[data-date-key="2026-12-26"]');
    assert.equal(await today.getAttribute("aria-current"), "date");
    assert.match(await today.getAttribute("aria-label") || "", /27\s+декабр[а-яё]*\s+2026/u);
    assert.match(await done.getAttribute("aria-label") || "", /26\s+декабр[а-яё]*\s+2026/u);
    assert.match(await done.getAttribute("aria-label") || "", /выполн|5\s*страниц/i);
  });
  await scenario("calendar day grid remains tappable and main month navigation is 44px", "progress", async p => {
    await target(p, ".progress-month-nav-btn");
    await target(p, ".calendar-day", 24);
    await target(p, ".tab-item");
  });
  await scenario("habit back and month navigation are 44px", "habits/read", async p => {
    await target(p, "#calendar-back");
    await target(p, ".calendar-nav-btn");
  });
  await scenario("settings primary action targets are 44px", "settings", async p => {
    await target(p, "#theme-picker button");
    await target(p, "#default-unit-trigger");
    await target(p, "#notifications-toggle");
  });
  await scenario("modal close target is 44px", "habits", async p => {
    await p.locator("#add-habit-fab").click();
    await target(p, ".modal-close");
  });
  await scenario("numeric draft keeps newest value after repeated mode switches", "habits/read", async p => {
    await p.locator('.day-pill[data-date-key="2026-12-26"]').click();
    const single = p.locator('#numeric-mode [data-value="single"]');
    const sets = p.locator('#numeric-mode [data-value="sets"]');
    const input = p.locator("#day-number");
    const total = p.locator("#sets-total-value");
    await single.click();
    assert.equal(await input.inputValue(), "5");
    await sets.click();
    assert.deepEqual(await p.locator(".set-row-input").evaluateAll(items=>items.map(el=>el.value)), ["2","3"], "unmodified sets should remain separate");
    await single.click();
    await input.fill("12");
    await sets.click();
    assert.equal(Number((await total.textContent()).split(" ")[0]), 12, "old saved sets replaced edited single draft");
    for (const el of await p.locator(".set-row-input").all()) await el.fill("0");
    await single.click();
    assert.equal(await input.inputValue(), "0", "zero total revived an older draft");
    await input.fill("7");
    await sets.click();
    assert.equal(Number((await total.textContent()).split(" ")[0]), 7);
    await single.click();
    assert.equal(await input.inputValue(), "7");
    await p.locator("#day-detail-save").click();
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem("habit-mountain:v1")).entries.read["2026-12-26"]), 7);
  });
  await scenario("numeric zero from sets never restores an earlier single total", "habits/read", async p => {
    await p.locator('.day-pill[data-date-key="2026-12-26"]').click();
    await p.locator('#numeric-mode [data-value="single"]').click();
    assert.equal(await p.locator("#day-number").inputValue(), "5");
    await p.locator('#numeric-mode [data-value="sets"]').click();
    for (const el of await p.locator(".set-row-input").all()) await el.fill("0");
    await p.locator('#numeric-mode [data-value="single"]').click();
    assert.equal(await p.locator("#day-number").inputValue(), "0");
  });
  const todaySets = { ...seed, entries: { ...seed.entries, read: { ...seed.entries.read, "2026-12-27": [4, 3] } } };
  await scenario("Today numeric no-op focus and blur preserves recorded sets; explicit edit commits", "progress", async p => {
    const input = p.locator('.today-item[data-habit-id="read"] [data-action="number"]');
    const stored = () => p.evaluate(()=>JSON.parse(localStorage.getItem("habit-mountain:v1")).entries.read["2026-12-27"]);
    assert.deepEqual(await stored(), [4, 3]);
    await input.focus();
    await input.blur();
    assert.deepEqual(await stored(), [4, 3], "focusing and leaving today input must not delete or flatten previously recorded sets");
    assert.equal(await input.inputValue(), "7", "stored sets should display their total");
    await input.fill("11");
    await input.blur();
    await p.waitForFunction(()=>JSON.parse(localStorage.getItem("habit-mountain:v1")).entries.read["2026-12-27"]===11);
    assert.equal(await stored(), 11);
  }, { fixture: todaySets });
  await scenario("Progress has no Today shortcut; actual today's list stays editable and month unchanged", "progress", async p => {
    assert.equal(await p.locator("#progress-today-jump").count(), 0);
    assert.equal(await p.locator(".view-header button").count(), 2, "only month navigation buttons remain");
    await p.locator('.progress-month-nav-btn[data-dir="prev"]').click();
    const historyMonth = await p.locator("#progress-month-label").textContent();
    assert.match(historyMonth, /Ноябр/i);
    const heading = p.locator("#today-heading");
    await heading.scrollIntoViewIfNeeded();
    assert.equal(await heading.textContent(), "Сегодня");
    assert.equal(await p.locator("#today-section .today-item").count(), 2);
    const input = p.locator('.today-item[data-habit-id="read"] [data-action="number"]');
    await input.fill("8");
    await input.blur();
    await p.waitForFunction(()=>JSON.parse(localStorage.getItem("habit-mountain:v1")).entries.read["2026-12-27"]===8);
    const checkbox = p.locator('.today-item[data-habit-id="walk"] button[data-action]');
    await checkbox.click();
    await p.waitForFunction(()=>JSON.parse(localStorage.getItem("habit-mountain:v1")).entries.walk["2026-12-27"]===true);
    assert.equal(await p.locator("#progress-month-label").textContent(), historyMonth);
  });
  await scenario("add form submit remains reachable in shortened keyboard viewport", "habits", async p => {
    await p.locator("#add-habit-fab").click();
    await p.setViewportSize({ width: 320, height: 365 });
    await p.locator("#habit-name").fill("Тест короткого экрана");
    const submit = p.locator('#habit-form button[type="submit"]');
    await submit.scrollIntoViewIfNeeded();
    const box = await submit.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= 365 + 1, JSON.stringify(box));
    await submit.click();
    await p.locator(".modal-sheet").waitFor({ state: "detached" });
    assert.ok(await p.locator(".habit-card").filter({hasText:"Тест короткого экрана"}).count());
  });
}
main().catch(err=>{ console.error(err); process.exitCode=1; }).finally(async()=>{
  if(browser) await browser.close();
  server.close();
  console.log(`${passed} PASS, ${failed} FAIL`);
  if(failed) process.exitCode=1;
});
