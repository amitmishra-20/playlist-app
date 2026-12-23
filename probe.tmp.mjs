import { chromium } from "playwright-core";
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--autoplay-policy=no-user-gesture-required", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
let n = 0;
page.on("pageerror", async (e) => {
  if (n++ < 3) console.log("PAGEERROR:", e.message, "\nSTACK:", e.stack?.split("\n").slice(0,6).join("\n"), "\n---");
});
page.on("console", async (m) => {
  if (m.type() === "error" && n++ < 3) {
    console.log("CONSOLE:", m.text(), "\nLOC:", m.location()?.url, m.location()?.lineNumber, "\n---");
  }
});
await page.goto("http://localhost:4173/", { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
await page.click("#btnEngine");
await page.waitForTimeout(4000);
console.log("total errors so far:", n);
await browser.close();
