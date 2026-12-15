import { chromium, type Page } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import deployment from "../fixtures/devnet-deployment.json";

const url = "http://127.0.0.1:" + (process.env.PORT || 5173);
const browser = await chromium.launch();
const errors: string[] = [];
const capture = process.argv.includes("--capture");
if (capture) mkdirSync("docs/screenshots", { recursive: true });
async function session(width = 1440, height = 1240) {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: width === 360 ? 3 : 1,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url() + " " + r.status());
  });
  page.on("requestfailed", (r) =>
    errors.push(r.url() + " " + r.failure()?.errorText),
  );
  return page;
}
const click = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true }).click();
const see = (p: Page, text: string) =>
  p.getByText(text).first().waitFor({ timeout: 12000 });
async function fits(p: Page, label: string) {
  const width = p.viewportSize()!.width;
  assert(
    (await p.evaluate(() => document.documentElement.scrollWidth)) <= width,
    label + " overflow at " + width,
  );
}
async function shot(p: Page, name: string, end: string, padding = 0) {
  await fits(p, name);
  if (capture) {
    const box = (await p.locator(end).boundingBox())!;
    const height = Math.ceil(box.y + box.height) + padding;
    assert(
      height <= p.viewportSize()!.height,
      name + " capture would be cropped",
    );
    await p.screenshot({
      path: "docs/screenshots/" + name + ".png",
      clip: { x: 0, y: 0, width: p.viewportSize()!.width, height },
    });
  }
}
async function align(p: Page, selector: string) {
  await p.mouse.move(2, 2);
  await p
    .locator(selector)
    .evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
}
async function frame(p: Page) {
  return p.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    const { width, height } = canvas;
    const pixels = canvas
      .getContext("2d")!
      .getImageData(0, 0, width, height).data;
    let sum = 0,
      squares = 0,
      ground = 0,
      water = 0,
      sky = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const v = pixels[i] + pixels[i + 1] + pixels[i + 2];
      sum += v;
      squares += v * v;
      if (
        pixels[i] === 15 &&
        pixels[i + 1] === 17 &&
        pixels[i + 2] === 20 &&
        pixels[i + 3] === 255
      )
        ground++;
      if (i < pixels.length * 0.32) sky += v;
      if (i > pixels.length * 0.8) water += v;
    }
    const n = width * height;
    return {
      ground: ground / n,
      variance: squares / n - (sum / n) ** 2,
      sky,
      water,
    };
  });
}
async function art(p: Page) {
  await p.waitForFunction(() => document.querySelector("canvas")!.width > 300);
  const first = await frame(p);
  assert(first.variance > 100 && first.ground > 0.4, JSON.stringify(first));
  await p.mouse.move(200, 220);
  await p.waitForTimeout(250);
  const next = await frame(p);
  assert.notEqual(first.sky, next.sky, "beacon must sweep");
  assert.notEqual(first.water, next.water, "reflections must ripple");
  const vault = p.locator('img[src="/art/vault-arch-ascii.png"]');
  await vault.evaluate((img: HTMLImageElement) => img.decode());
  assert.equal(
    await vault.evaluate((img: HTMLImageElement) => img.naturalWidth),
    2400,
  );
  assert.equal(
    await p.getByRole("link", { name: "Devnet Explorer" }).getAttribute("href"),
    deployment.proof.explorer,
  );
  await p.emulateMedia({ reducedMotion: "reduce" });
  const still = await frame(p);
  await p.waitForTimeout(230);
  assert.deepEqual(await frame(p), still, "reduced motion must be static");
  await p.emulateMedia({ reducedMotion: "no-preference" });
  console.log(
    p.viewportSize()!.width + "px · glyph variance",
    first.variance.toFixed(1),
    "· ground",
    Math.round(first.ground * 100) +
      "% · moving beacon + water, static reduced motion, vault decoded",
  );
}
async function chart(p: Page, unit: string) {
  const plot = p.getByRole("slider", { name: "Hourly history in " + unit });
  await plot.hover({ position: { x: 15, y: 24 } });
  const before = await plot.locator(".tip").textContent();
  await plot.hover();
  const after = await plot.locator(".tip").textContent();
  assert.notEqual(before, after);
  assert.match(
    after!,
    new RegExp(String.raw`\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC[\d.]+ ${unit}$`),
  );
  assert.equal(await plot.locator("g line").count(), 2);
  await fits(p, unit);
}
try {
  const a = await session(),
    b = await session();
  assert.notEqual(a.context(), b.context());
  await a.goto(url);
  await see(a, "15,968.856646");
  await a.getByRole("link", { name: "CoinGecko" }).waitFor();
  await art(a);
  await shot(a, "hero", ".ledger");
  await click(a, "Pause animation");
  const paused = await frame(a);
  await a.waitForTimeout(180);
  assert.deepEqual(await frame(a), paused);
  await click(a, "Play animation");
  await a.getByRole("link", { name: "Run the live exit" }).click();
  await a.waitForFunction(
    () =>
      Math.abs(
        document.querySelector("#workbench")!.getBoundingClientRect().top -
          document.querySelector("header")!.getBoundingClientRect().bottom,
      ) < 2,
  );
  await a.waitForTimeout(180);
  const hidden = await frame(a);
  await a.waitForTimeout(230);
  assert.deepEqual(await frame(a), hidden, "animation must pause offscreen");
  await shot(a, "workbench", ".desk", 12);
  const guide = a.getByRole("list", { name: "Exit progress" });
  await guide.getByRole("button", { name: /Check locked reserve/ }).click();
  await click(a, "$0 free");
  await guide.getByRole("button", { name: /Lender sets discount/ }).click();
  const offer = a.getByRole("slider", { name: "Exit discount offer" });
  await offer.press("ArrowLeft");
  await see(a, "29 bp · 0.29%");
  await a.waitForFunction(() => {
    const value = document.querySelector(".middle strong")?.textContent;
    return value && value !== "15,968.856646";
  });
  await offer.press("ArrowRight");
  await see(a, "15,968.856646");
  await chart(a, "bps");
  await click(a, "Copy pnpm prove");
  assert.equal(
    await a.evaluate(() => navigator.clipboard.readText()),
    "pnpm prove",
  );
  await click(a, "Proof Lab");
  await a.getByText("Ordinary 16k redemption").click();
  await see(a, "InsufficientLiquidity · 6008");
  await see(a, "Ordinary withdrawal failed");
  await a.getByText("Run zero-seed loop").click();
  await see(a, "Zero-seed loop failed");
  await see(a, "InsufficientLiquidity · 6008");
  await fits(a, "Proof Lab");
  await a.getByText("1-pass flash exit").click();
  await see(a, "Approve as lender");
  assert.match(a.url(), /\?request=[a-f0-9-]+$/);
  await b.goto(a.url());
  await see(b, "Approve as borrower");
  const digest = await a
    .locator(".approval [title]")
    .last()
    .getAttribute("title");
  assert.match(digest!, /^[\da-f]{64}$/);
  assert.equal(
    await b.locator(".approval [title]").last().getAttribute("title"),
    digest,
  );
  await click(b, "JLP collateral");
  const approve = async (p: Page, role: string) => {
    const sent = p.waitForRequest(
      (req) => req.method() === "POST" && req.url().includes("/api/requests/"),
    );
    await click(p, "Approve as " + role);
    assert.deepEqual((await sent).postDataJSON(), {
      role,
      messageHash: digest,
    });
  };
  await approve(a, "lender");
  await see(b, "lender · signed");
  await align(b, "#workbench");
  await chart(b, "USD");
  await shot(b, "borrower", ".desk", 12);
  await approve(b, "borrower");
  for (const page of [a, b]) await see(page, "Settled in LiteSVM");
  const [download] = await Promise.all([
    b.waitForEvent("download"),
    click(b, "Receipt"),
  ]);
  const receipt = JSON.parse(readFileSync(await download.path(), "utf8"));
  assert(
    receipt.flashExitSuccess &&
      receipt.delta.lenderUSDC === "15968856646" &&
      receipt.txBytes <= 1232,
  );
  const shared = await (
    await fetch(
      url + "/api/requests/" + new URL(a.url()).searchParams.get("request"),
    )
  ).json();
  assert.equal(shared.messageHash, receipt.messageHash);
  assert.equal(shared.messageHash, digest);
  assert.equal(receipt.delta.cashPYUSD, "0");
  assert.equal(receipt.delta.cashMain, "0");
  assert.equal(receipt.delta.collateralJLP, "0");
  assert.deepEqual(shared.approved, ["lender", "borrower"]);
  assert.equal(shared.quote.u, receipt.post.debtUSDC);
  assert.equal(receipt.pricing.verdict, "Cleared");
  assert.equal(receipt.request.id, shared.id);
  assert.equal(
    Buffer.from(receipt.transactionBase64, "base64").length,
    receipt.txBytes,
  );
  await align(b, "#workbench");
  await shot(b, "receipt", "#receipt", 12);
  await click(a, "Proof Lab");
  await a.getByText("Force last transfer failure").click();
  await see(a, "Rollback verified");
  await a.getByText("Reject a hard USD floor").click();
  await see(a, "Rejected before signing");
  await click(a, "New scenario");
  await click(a, "$9,917 free");
  await a.getByText("Redeem 4k control").click();
  await see(a, "Control redeemed");
  await a.getByText("2-pass no-flash exit").click();
  await click(a, "Approve as lender");
  await click(a, "Switch to borrower");
  await click(a, "Approve as borrower");
  await see(a, "Settled in LiteSVM");
  await click(a, "New request");
  await click(a, "Lender");
  await a.getByLabel("USD floor").fill("16000");
  await see(a, "Price vetoed");
  assert(
    await a.getByRole("button", { name: "Create exit request" }).isDisabled(),
  );
  await click(a, "Restore defaults");
  await see(a, "15,968.856646");
  await click(a, "52-Market Radar");
  await see(a, "52 markets scanned");
  await shot(a, "radar", ".radar", 24);
  const filter = a.getByLabel("Search market or token");
  await filter.fill("PYUSD");
  await a.getByLabel("Zero-fee bridge only").check();
  const rows = await a.locator(".radar tbody tr").allTextContents();
  assert(
    rows.length &&
      rows.every((row) => row.includes("PYUSD") && row.includes("Eligible")),
  );
  await filter.clear();
  await a.getByLabel("Zero-fee bridge only").uncheck();
  await click(a, "Asset risk");
  await see(a, "wYLDS");
  await see(a, "STRCx");
  await see(a, "Stale CoinGecko feed");
  await fits(a, "Asset risk");
  await click(a, "Routes");
  if (process.argv.includes("--live")) {
    const result = a.waitForResponse((r) => r.url().endsWith("/api/live"), {
      timeout: 60000,
    });
    await click(a, "Live");
    const live = await (await result).json();
    assert(live.live && live.rows.length > 0);
    console.log("Live markets", live.count, "routes", live.rows.length);
  }
  const mobile = await session(360, 1100);
  await mobile.goto(url);
  await see(mobile, "15,968.856646");
  await art(mobile);
  await shot(mobile, "mobile", ".ledger");
  await mobile.setViewportSize({ width: 360, height: 800 });
  await mobile.getByRole("link", { name: "Run the live exit" }).click();
  await mobile.waitForFunction(
    () =>
      document.querySelector("#workbench")!.getBoundingClientRect().top < 110,
  );
  await chart(mobile, "bps");
  await click(mobile, "Create exit request");
  await click(mobile, "Approve as lender");
  await click(mobile, "Switch to borrower");
  await fits(mobile, "Borrower");
  await click(mobile, "Approve as borrower");
  await see(mobile, "Settled in LiteSVM");
  await fits(mobile, "Receipt");
  for (const label of ["52-Market Radar", "Asset risk", "Proof Lab"]) {
    await click(mobile, label);
    if (label === "52-Market Radar") await see(mobile, "52 markets scanned");
    if (label === "Asset risk") await see(mobile, "wYLDS");
    await fits(mobile, label);
  }
  for (const page of [a, mobile]) {
    const telemetry = page.waitForResponse((r) =>
      r.url().endsWith("/api/devnet/status"),
    );
    if (page === a) {
      await click(a, "Overview & Workbench");
      await a.getByRole("link", { name: "Inspect Devnet tx" }).click();
    } else await click(page, "Solana Devnet");
    const status = await (await telemetry).json();
    assert(status.slot > deployment.proof.slot && Number(status.capacity) > 0);
    await see(page, "Slot " + status.slot);
    assert.equal(status.lut, deployment.lut);
    await see(page, "Verified onchain proof");
    await see(page, "Active lookup table");
    await see(page, "Flash capacity · 0% fee");
    await see(page, "Test position faucet");
    const { proof } = deployment;
    assert.equal(
      await page
        .getByRole("link", { name: proof.signature })
        .getAttribute("href"),
      proof.explorer,
    );
    await see(page, String(proof.slot));
    await see(page, proof.txBytes + " bytes");
    await see(page, proof.computeUnits.toLocaleString("en-US") + " CU");
    if (page === a) {
      assert(new URL(page.url()).hash === "#proof");
      assert(
        await page
          .locator("#proof")
          .evaluate((el) => el.getBoundingClientRect().top < innerHeight),
      );
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: "instant" }),
      );
      await page.mouse.move(2, 2);
      await shot(a, "devnet", ".desk", 24);
    }
    await fits(page, "Devnet lender");
    await click(page, "Borrower");
    await see(page, "Borrower refinance");
    await fits(page, "Devnet borrower");
    await click(page, "Local LiteSVM");
    await see(page, "15,968.856646");
  }
  assert.deepEqual(errors, []);
  console.log(
    "Two browser contexts · same v0 message",
    shared.messageHash,
    "· verified receipt, controls, loop, veto, radar, both environments, live Devnet telemetry, 360px layout · 0 console errors / HTTP failures",
  );
} finally {
  await browser.close();
}
