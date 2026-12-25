import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Browser, chromium, type Page } from "playwright";

type State = {
  readonly path: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly javaScriptEnabled: boolean;
  readonly opensMenu: boolean;
};

type Shown = {
  readonly screenshot: Buffer;
  readonly title: string;
  readonly aria: string;
  readonly text: string;
  readonly externalRequests: string;
  readonly pageErrors: string;
};

const ORIGIN = "http://localhost";

const PRERENDERED_MARK = "data-prerendered-path";

const UNKNOWN_PATH = "/no-such-page";

const DESKTOP = { width: 1280, height: 800 };

const MOBILE = { width: 390, height: 844 };

const STATES: readonly State[] = [
  ...["/", "/privacy", UNKNOWN_PATH].flatMap((pathname) =>
    [DESKTOP, MOBILE].flatMap((viewport) =>
      [true, false].map((javaScriptEnabled) => ({
        path: pathname,
        viewport,
        javaScriptEnabled,
        opensMenu: false,
      })),
    ),
  ),
  { path: "/", viewport: MOBILE, javaScriptEnabled: true, opensMenu: true },
];

const nameOf = ({
  path: pathname,
  viewport,
  javaScriptEnabled,
  opensMenu,
}: State) =>
  [
    pathname,
    `${viewport.width}x${viewport.height}`,
    javaScriptEnabled ? "JS 有効" : "JS 無効",
    ...(opensMenu ? ["メニューを開いた状態"] : []),
  ].join(" ");

const isFile = (file: string) =>
  statSync(file, { throwIfNoEntry: false })?.isFile() === true;

export const servedFile = (dist: string, pathname: string) =>
  [pathname, `${pathname}.html`]
    .map((candidate) => path.join(dist, decodeURIComponent(candidate)))
    .find(isFile) ?? path.join(dist, "index.html");

const settledScreenshot = async (page: Page) => {
  let previous: Buffer | undefined;
  for (let attempt = 0; attempt < 20; attempt++) {
    const screenshot = await page.screenshot({
      fullPage: true,
      animations: "disabled",
    });
    if (previous?.equals(screenshot)) {
      return screenshot;
    }
    previous = screenshot;
  }
  throw new Error(`${page.url()} の描画が落ち着かない`);
};

const show = async (
  browser: Browser,
  dist: string,
  state: State,
): Promise<Shown> => {
  const { path: pathname, viewport, javaScriptEnabled, opensMenu } = state;
  const pageErrors: string[] = [];
  const context = await browser.newContext({
    baseURL: ORIGIN,
    viewport,
    javaScriptEnabled,
  });
  try {
    const externalRequests: string[] = [];
    await context.route("**/*", (route) => {
      const { origin, pathname: requested } = new URL(route.request().url());
      if (origin !== ORIGIN) {
        externalRequests.push(route.request().url());
        return route.abort();
      }
      return route.fulfill({ path: servedFile(dist, requested) });
    });
    const page = await context.newPage();
    page.on("pageerror", ({ message }) => pageErrors.push(message));
    await page.goto(pathname, { waitUntil: "load" });
    if (javaScriptEnabled) {
      await page
        .locator(`[${PRERENDERED_MARK}]`)
        .waitFor({ state: "detached" });
    }
    if (opensMenu) {
      await page.getByRole("button", { name: "メニュー", exact: true }).click();
      await page
        .getByRole("link", { name: "ログイン", exact: true })
        .waitFor({ state: "visible" });
    }
    await page.evaluate(() =>
      Promise.all([
        document.fonts.ready,
        ...[...document.images].map((image) => image.decode()),
      ]),
    );
    const body = page.locator("body");
    return {
      screenshot: await settledScreenshot(page),
      title: await page.title(),
      aria: await body.ariaSnapshot(),
      text: await body.innerText(),
      externalRequests: externalRequests.toSorted().join("\n"),
      pageErrors: pageErrors.join("\n"),
    };
  } catch (error) {
    throw new Error(
      `${dist} の ${nameOf(state)} を開けない (画面の error: ${pageErrors.join(" / ") || "無し"})`,
      { cause: error },
    );
  } finally {
    await context.close();
  }
};

const markDifferingPixels = async (
  browser: Browser,
  before: Buffer,
  after: Buffer,
) => {
  const page = await browser.newPage();
  try {
    const { count, image } = await page.evaluate(
      async (images) => {
        const drawn = await Promise.all(
          images.map(async (base64) => {
            const image = new Image();
            image.src = `data:image/png;base64,${base64}`;
            await image.decode();
            return image;
          }),
        );
        const width = Math.max(...drawn.map((image) => image.width));
        const height = Math.max(...drawn.map((image) => image.height));
        const canvas = document.createElement("canvas");
        Object.assign(canvas, { width, height });
        const drawing = canvas.getContext("2d", { willReadFrequently: true });
        if (drawing === null) {
          throw new Error("canvas の 2d context が無い");
        }
        const [left, right] = drawn.map((image) => {
          drawing.clearRect(0, 0, width, height);
          drawing.drawImage(image, 0, 0);
          return drawing.getImageData(0, 0, width, height).data;
        });
        const marked = drawing.createImageData(width, height);
        let count = 0;
        for (let pixel = 0; pixel < marked.data.length; pixel += 4) {
          const differs = [0, 1, 2, 3].some(
            (channel) => left?.[pixel + channel] !== right?.[pixel + channel],
          );
          count += differs ? 1 : 0;
          marked.data.set(
            differs ? [255, 0, 0, 255] : [255, 255, 255, 255],
            pixel,
          );
        }
        drawing.putImageData(marked, 0, 0);
        return { count, image: canvas.toDataURL("image/png") };
      },
      [before, after].map((screenshot) => screenshot.toString("base64")),
    );
    return { count, image: Buffer.from(image.split(",")[1] ?? "", "base64") };
  } finally {
    await page.close();
  }
};

const differenceOf = async (
  browser: Browser,
  [beforeDist, afterDist]: readonly [string, string],
  state: State,
  outputDir: string,
): Promise<string | undefined> => {
  const [before, after] = await Promise.all([
    show(browser, beforeDist, state),
    show(browser, afterDist, state),
  ]);
  const differingTexts = (
    ["title", "aria", "text", "externalRequests", "pageErrors"] as const
  ).filter((field) => before[field] !== after[field]);
  const marked = before.screenshot.equals(after.screenshot)
    ? undefined
    : await markDifferingPixels(browser, before.screenshot, after.screenshot);
  if (marked === undefined && differingTexts.length === 0) {
    return undefined;
  }
  const stateDir = path.join(
    outputDir,
    nameOf(state).replace(/[^\p{L}\d]+/gu, "-"),
  );
  mkdirSync(stateDir);
  for (const [side, shown] of Object.entries({ before, after })) {
    writeFileSync(path.join(stateDir, `${side}.png`), shown.screenshot);
    for (const field of differingTexts) {
      writeFileSync(path.join(stateDir, `${side}.${field}.txt`), shown[field]);
    }
  }
  if (marked !== undefined) {
    writeFileSync(path.join(stateDir, "diff.png"), marked.image);
  }
  const differing = [
    ...(marked === undefined ? [] : [`画素 ${marked.count} 個`]),
    ...differingTexts,
  ];
  return `${differing.join("・")} が違う (${stateDir})`;
};

const main = async ([before, after]: readonly string[]) => {
  if (before === undefined || after === undefined) {
    throw new Error("bun scripts/public-parity.ts <前の dist> <後の dist>");
  }
  for (const dist of [before, after]) {
    const isPrerendered = ["index.html", "privacy.html"].every(
      (file) =>
        isFile(path.join(dist, file)) &&
        readFileSync(path.join(dist, file), "utf8").includes(PRERENDERED_MARK),
    );
    if (!isPrerendered) {
      throw new Error(
        `${dist} に prerender した HTML が無い (bun run build の後に流す)`,
      );
    }
  }
  const outputDir = mkdtempSync(path.join(tmpdir(), "taimei-public-parity-"));
  const browser = await chromium.launch();
  let differing = 0;
  try {
    for (const state of STATES) {
      const difference = await differenceOf(
        browser,
        [before, after],
        state,
        outputDir,
      );
      differing += difference === undefined ? 0 : 1;
      console.log(`${nameOf(state)}: ${difference ?? "一致"}`);
    }
  } finally {
    await browser.close();
  }
  console.log(`${STATES.length} 組のうち ${differing} 組が違う`);
  return differing === 0 ? 0 : 1;
};

if (import.meta.main) {
  process.exit(await main(process.argv.slice(2)));
}
