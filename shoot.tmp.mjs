/* screenshot harness: boots the app, drives the engine on, captures states */
import { chromium } from "playwright-core";

const OUT = "/tmp/opencode/mfm";
const url = process.env.URL || "http://localhost:4173/";

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--autoplay-policy=no-user-gesture-required", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("console", (m) => { if (m.type() === "error") console.log("[err]", m.text()); });
page.on("pageerror", (e) => console.log("[pageerror]", e.message));

await page.goto(url, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}-1-cockpit-off.png` });

// start engine
await page.click("#btnEngine");
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}-3-starting.png` });

// let it reach cruise + music playing
await page.waitForTimeout(6500);
await page.screenshot({ path: `${OUT}-4-cruise.png` });

// drive until night (travelled > ~2100m at ~26.7m/s ≈ 80s; fast-forward by eval)
await page.evaluate(async () => {
  // cheat: accelerate world distance directly
  const w = window.__world;
});
await page.waitForTimeout(1000);

// interact: play/pause + next track
await page.click("#btnNext");
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}-5-next-track.png` });

await browser.close();
console.log("done");
