import { chromium } from "playwright-core";
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--autoplay-policy=no-user-gesture-required", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
await page.goto("http://localhost:4173/", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);

// horn pad must remain clickable through the new hub layers
await page.click("#btnEngine");
await page.evaluate(() => { window.__mfm.S.runT = 10; });
await page.click('[data-preset="3"]');
await page.click("#hornPad");
await page.click("#btnLights"); await page.click("#btnLights");
await page.waitForTimeout(7000);
const checks = await page.evaluate(() => {
  const vent = document.querySelector(".vent.v-wide").getBoundingClientRect();
  const unit = document.querySelector(".headunit").getBoundingClientRect();
  const wheel = document.querySelector("#wheelWrap").getBoundingClientRect();
  return {
    engine: document.body.dataset.engine,
    music: document.body.dataset.music,
    ventH: +(vent.height).toFixed(0),
    ventClearOfUnit: vent.bottom <= unit.top + 1,
    stalks: document.querySelectorAll("#wheelSvg g stroke-linecap").length > 0 || !!document.querySelector("#wheelSvg defs linearGradient#metalGrad"),
    paddles: document.querySelectorAll("#wheelSvg path[stroke^='rgba(255,255,255,.13)']").length,
    wheel: [wheel.x, wheel.y, wheel.width, wheel.height].map(v => +v.toFixed(0)),
  };
});
console.log(JSON.stringify(checks, null, 1));
console.log("errors:", errs.length ? errs : "none");
await page.screenshot({ path: "/tmp/opencode/mfm-12-final.png" });
await browser.close();
