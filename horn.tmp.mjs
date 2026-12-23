import { chromium } from "playwright-core";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:4173/", { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
let honked = false;
await page.exposeFunction("__hornSpy", () => { honked = true; });
await page.evaluate(() => {
  const w = document.querySelector("#wheelWrap");
  w.addEventListener("pointerdown", (e) => { if (e.target.closest("#hornPad")) window.__hornSpy(); }, true);
});
await page.click("#hornPad", { timeout: 8000 });   // no force — real actionability
console.log("horn-click-received:", honked);
await browser.close();
