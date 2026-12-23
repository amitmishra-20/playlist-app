/* layout + state audit: prints measurable facts about the running app */
import { chromium } from "playwright-core";

const OUT = "/tmp/opencode/mfm";
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--autoplay-policy=no-user-gesture-required", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
page.on("pageerror", (e) => errs.push(e.message));

await page.goto("http://localhost:4173/", { waitUntil: "networkidle" });
await page.waitForTimeout(1000);

const box = (sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1),
           bottom: +r.bottom.toFixed(1), right: +r.right.toFixed(1) };
}, sel);

const snap = async (label) => {
  const o = {};
  for (const [k, s] of Object.entries({
    scene: "#scene", dash: ".dash", hood: ".hood",
    binnacle: ".cluster-binnacle", tach: ".dial-tach", speedo: ".dial-speedo",
    center: ".cluster-center", wheel: ".wheel-wrap",
    stack: ".stack", headunit: ".headunit", engbtn: ".engbtn", climate: ".climate",
    mirror: ".mirror-body", hint: "#hint",
  })) o[k] = await box(s);
  o.state = await page.evaluate(() => ({
    engine: document.body.dataset.engine,
    spd: document.querySelector("#spdNum")?.textContent,
    gear: document.querySelector(".gearbox .is-active")?.textContent ?? null,
    music: document.body.dataset.music,
    title: document.querySelector("#huTitle")?.textContent,
    travelled: Math.round(window.__mfm?.world?.travelled ?? -1),
    draws: window.__mfm ? undefined : null,
  }));
  console.log(`\n══ ${label} ══`);
  for (const [k, v] of Object.entries(o)) if (v) console.log(k.padEnd(9), JSON.stringify(v));
};

await snap("cockpit-off");

await page.click("#btnEngine");
await page.waitForTimeout(400);
await snap("starting");

await page.waitForTimeout(7000);
await snap("cruise");

// steering drag test
const w = await box(".wheel-wrap");
await page.mouse.move(w.x + w.w / 2, w.y + 120);
await page.mouse.down();
await page.mouse.move(w.x + w.w / 2 - 180, w.y + 120, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
const steerState = await page.evaluate(() => ({ angle: window.__mfm.S.wheelAngle, carX: +window.__mfm.S.carX.toFixed(2) }));
console.log("\nsteer-drag →", JSON.stringify(steerState));

// night fast-forward
await page.evaluate(() => { window.__mfm.world.D += 2400; });
await page.waitForTimeout(2500);
const nightInfo = await page.evaluate(() => ({ night: +window.__mfm.S.night.toFixed(2), lights: document.body.dataset.lights }));
console.log("night-ff  →", JSON.stringify(nightInfo));
await page.screenshot({ path: `${OUT}-6-night.png` });

// engine off while music keeps playing
await page.click("#btnEngine");
await page.waitForTimeout(2200);
await snap("engine-off-music-on");

// renderer health
const gl = await page.evaluate(() => {
  const c = document.querySelector("#scene");
  const r = c.__renderer; // not exposed; fall back to frame timing probe
  return { canvasSize: [c.width, c.height] };
});
console.log("\ngl →", JSON.stringify(gl));
console.log("\nconsole errors:", errs.length ? errs : "none");

await browser.close();
