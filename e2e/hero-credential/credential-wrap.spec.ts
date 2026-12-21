import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const css = readFileSync("app/globals.css", "utf8");
const ruleStart = css.indexOf("/* h7k-hero-credential:");
const ruleEnd = css.indexOf("[data-site-theme] #about h2", ruleStart);
if (ruleStart < 0 || ruleEnd < 0) {
  throw new Error("Hero credential CSS block was not found.");
}
const credentialCss = css.slice(ruleStart, ruleEnd);

const fixtureCss = `
  ${credentialCss}
  html, body { margin: 0; }
  [data-site-theme] { font-family: Montserrat, sans-serif; }
  #hero { padding-left: 1.25rem; padding-right: 1.25rem; }
  #hero .hero-copy {
    width: 100%;
    max-width: 56rem;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }
  #hero h1, .outside {
    font-family: Montserrat, sans-serif;
    font-weight: 700;
    line-height: 1.25;
    letter-spacing: normal;
    overflow-wrap: break-word;
    margin: 0;
  }
  .outside { width: calc(100% - 2.5rem); margin: 2rem auto 0; text-align: center; }
`;

function pageHtml(fontSize: string, rootFont: string): string {
  return `<!doctype html>
<html style="font-size:${rootFont}">
<head>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@700&display=swap">
  <style>${fixtureCss}</style>
</head>
<body>
  <div data-site-theme style="--site-heading-hero:${fontSize}">
    <section id="hero">
      <div class="hero-copy">
        <h1 class="animate-slide-up delay-2">
          Nicole Garcia, <span class="hero-credential" style="--credential-ch:6">LCSW-C</span>
        </h1>
      </div>
    </section>
    <h1 class="outside">Nicole Garcia, LCSW-C</h1>
  </div>
</body>
</html>`;
}

async function linesOf(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((target) => {
    const el = document.querySelector(target);
    if (!el) return [];
    const range = document.createRange();
    const lines: string[] = [];
    let current = "";
    let last: number | null = null;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const value = node.textContent || "";
      for (let i = 0; i < value.length; i += 1) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const top = Math.round(range.getBoundingClientRect().top);
        if (last !== null && Math.abs(top - last) > 2) {
          lines.push(current);
          current = "";
        }
        current += value[i];
        last = top;
      }
      node = walker.nextNode();
    }
    if (current) lines.push(current);
    return lines;
  }, selector);
}

test("credential stays intact across the measured widths and text zoom", async ({ page }) => {
  const cases = [
    { width: 320, root: "16px", size: "29.6px" },
    { width: 360, root: "16px", size: "30.4px" },
    { width: 375, root: "16px", size: "31px" },
    { width: 390, root: "16px", size: "31.6px" },
    { width: 393, root: "16px", size: "31.72px" },
    { width: 400, root: "16px", size: "32px" },
    { width: 414, root: "16px", size: "32.56px" },
    { width: 430, root: "16px", size: "33.2px" },
    { width: 768, root: "16px", size: "46.72px" },
    { width: 1280, root: "16px", size: "60px" },
    { width: 320, root: "32px", size: "59.2px" },
    { width: 390, root: "32px", size: "59.2px" },
    { width: 320, root: "64px", size: "118.4px" },
  ];

  for (const item of cases) {
    await page.setViewportSize({ width: item.width, height: 1000 });
    await page.setContent(pageHtml(item.size, item.root), { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const lines = (await linesOf(page, "#hero h1")).map((line) => line.trim()).filter(Boolean);
    const text = await page.locator("#hero h1").innerText();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    const cred = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>(".hero-credential");
      const rect = el?.getBoundingClientRect();
      const style = el ? getComputedStyle(el) : null;
      const heading = document.querySelector("#hero h1");
      const headingStyle = heading ? getComputedStyle(heading) : null;
      return {
        fontSize: style?.fontSize,
        headingSize: headingStyle?.fontSize,
        whiteSpace: style?.whiteSpace,
        left: rect ? Math.round(rect.left) : null,
        right: rect ? Math.round(rect.right) : null,
        inner: window.innerWidth,
      };
    });

    expect(text.replace(/\s+/g, " ").trim(), `${item.width}/${item.root}`).toBe(
      "Nicole Garcia, LCSW-C",
    );
    expect(lines.some((line) => line === "C"), `${item.width}/${item.root} ${lines.join(" | ")}`).toBe(
      false,
    );
    expect(lines.some((line) => line.includes("LCSW-C")), `${item.width} ${lines.join(" | ")}`).toBe(
      true,
    );
    expect(overflow, `${item.width}/${item.root}`).toBe(false);
    expect(cred.whiteSpace).toBe("nowrap");
    expect(cred.left ?? -1).toBeGreaterThanOrEqual(0);
    expect(cred.right ?? 9999).toBeLessThanOrEqual(cred.inner + 1);
    if (item.root === "16px") {
      expect(cred.fontSize).toBe(cred.headingSize);
    }
  }
});

test("the orphan remains possible outside the hero rule", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.setContent(pageHtml("31.6px", "16px"), { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const outside = (await linesOf(page, ".outside")).map((line) => line.trim());
  expect(outside).toContain("C");
});
