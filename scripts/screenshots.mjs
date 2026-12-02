// Takes the README / website screenshots from a throwaway demo instance (scripts/demo.py) and writes
// them as webp into docs/screenshots/ (or the folder given as the first argument).
//
//   cd web && npm run build              # the server serves web/dist
//   cd scripts && npm i && npm run shots
//
// Needs Python with backend/requirements.txt installed (PYTHON=… to pick one), ffmpeg, and Chrome
// (CHROME=… if it isn't in the usual macOS place). Nothing is downloaded; your own data isn't touched.
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(process.argv[2] || join(repo, "docs/screenshots"));
const python = process.env.PYTHON || "python3";
const chrome = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 8077;
const url = `http://localhost:${port}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

if (!existsSync(join(repo, "web/dist/index.html"))) throw new Error("build the web app first: cd web && npm run build");
mkdirSync(out, { recursive: true });

// 1. a demo instance in a temp folder, served on its own port
const base = mkdtempSync(join(tmpdir(), "stash-shots-"));
execFileSync(python, [join(repo, "scripts/demo.py"), base], { stdio: "inherit" });
const server = spawn(python, [join(repo, "backend/app.py")], {
  env: { ...process.env, STASH_DATA: join(base, "data"), STASH_ROOT: join(base, "mnt"), PORT: String(port) },
  stdio: "ignore",
});
try {
  for (let i = 0; ; i++) {
    if (await fetch(url + "/api/settings").then((r) => r.ok, () => false)) break;
    if (i > 50) throw new Error("demo server didn't start");
    await wait(200);
  }
  execFileSync(python, [join(repo, "scripts/demo.py"), base, "--running"]); // the server reset it on start

  // 2. the screenshots, in English; desktop 2000×1250, phone 780×1688
  const browser = await puppeteer.launch({ executablePath: chrome, args: ["--autoplay-policy=no-user-gesture-required", "--hide-scrollbars"] });
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.evaluateOnNewDocument(() => localStorage.setItem("lang", "en"));
  const shot = (name, el = page) => el.screenshot({ path: join(out, name + ".webp"), type: "webp", quality: 82 });
  const go = async (hash) => {
    await page.goto(url + "/" + hash);
    await wait(1800); // entry animations
  };
  const button = async (text, within = "") => (await page.$$(`xpath/.//${within}button[contains(., '${text}')]`))[0];

  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2000 / 1440 });
  await go("#grab");
  await shot("download");
  await go("#library");
  await shot("library");

  for (const row of await page.$$(".item")) {
    if ((await row.$eval(".title", (e) => e.textContent.trim())) === "Midnight Drive (Lo-Fi Mix)") {
      await row.click();
      break;
    }
  }
  await wait(6000); // record spinning, bars moving
  await shot("player");
  await page.keyboard.press("Escape");

  await go("#stats");
  await shot("statistics");

  // the background editor on a copy of "Aurora Night", then back to the default for the rest
  await go("#settings");
  await (await button("Aurora Night", "*[contains(@class,'bg-gallery')]/")).click();
  await (await button("Copy and edit")).click();
  await wait(400);
  await (await page.$$("xpath/.//div[@class='bg-patterns']/button[contains(., 'Glow')]"))[0].click();
  await wait(4500); // the "Saved" toast leaves
  await page.addStyleTag({ content: ".top { visibility: hidden !important; }" });
  const card = (await page.$$("section.card"))[1];
  await card.evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 40));
  await wait(600);
  await shot("backgrounds", card);
  await fetch(url + "/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ background: { selected: "preset-sage", list: [] } }) });

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await go("#grab");
  await shot("phone-download");
  await go("#library");
  await (await page.$(".filter-toggle")).tap();
  await wait(500);
  await shot("phone-library");

  await browser.close();
  console.log("screenshots in", out);
} finally {
  server.kill();
  rmSync(base, { recursive: true, force: true });
}
