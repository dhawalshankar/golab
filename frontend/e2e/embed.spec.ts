import { createServer, type Server } from "node:http";
import { expect, test, type Page } from "@playwright/test";

const app = "http://localhost:3100";
const code = 'package main\n\nfunc main() { println("a+b & c") }\n';
const embed = `${app}/embed#${new URLSearchParams({ code, input: "Gopher" })}`;

// A tutorial page on another origin that frames the playground.
function tutorial(port: number) {
  return createServer((_, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(`<iframe title="playground" src="${embed}" width="320" height="640"
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>`);
  }).listen(port, "127.0.0.1");
}
let servers: Server[] = [];

// 4101 is in GOLAB_EMBED_ORIGINS (see playwright.config.ts), 4102 is not.
test.beforeAll(() => {
  servers = [tutorial(4101), tutorial(4102)];
});
test.afterAll(() => servers.forEach((server) => server.close()));

// The runner is stubbed; the test covers the frontend only.
async function stubRunner(page: Page) {
  const requests: unknown[] = [];
  await page.context().route("**/run", (route) => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { stdout: "stub output\n", stderr: "", exitCode: 0 },
    });
  });
  return requests;
}

test("an allowed origin can use the embed with the keyboard", async ({ page }) => {
  const requests = await stubRunner(page);
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto("http://127.0.0.1:4101");
  const frame = page.frameLocator("iframe");
  const editor = frame.getByRole("textbox", { name: "Go code (main.go)" });
  await expect(editor).toHaveValue(code);

  await editor.focus();
  await page.keyboard.press("Tab");
  await expect(frame.getByRole("textbox", { name: "Program input (stdin)" })).toBeFocused();
  await page.keyboard.press("Tab");
  const run = frame.getByRole("button", { name: "Run" });
  await expect(run).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(frame.getByRole("status")).toHaveText("Program completed successfully");
  await expect(frame.getByRole("region", { name: "Standard output" })).toHaveText("stub output\n");
  await expect(run).toBeFocused();
  expect(requests).toEqual([{ code, input: "Gopher" }]);

  expect(
    await frame.locator("main").evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);

  await page.keyboard.press("Tab");
  const popup = page.waitForEvent("popup");
  await page.keyboard.press("Enter");
  const full = await popup;
  await expect(full).toHaveURL(`${app}/#${new URLSearchParams({ code, input: "Gopher" })}`);
  await expect(full.getByRole("textbox", { name: "stdin (program input)" })).toHaveValue("Gopher");
});

test("an origin that is not listed cannot show the embed or the playground", async ({ page }) => {
  const blocked: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("frame-ancestors")) blocked.push(message.text());
  });
  await page.goto("http://127.0.0.1:4102");
  await expect.poll(() => blocked.length).toBeGreaterThan(0);
  await expect(page.frameLocator("iframe").getByRole("button", { name: "Run" })).toHaveCount(0);

  for (const path of ["/", "/embed"]) {
    const response = await page.request.get(`${app}${path}`);
    expect(response.headers()["content-security-policy"]).toBe(
      "frame-ancestors 'self' http://127.0.0.1:4101",
    );
  }
});

test("code over the runner's limit is not loaded", async ({ page }) => {
  await page.goto(`${app}/embed#code=${"a".repeat(10 * 1024 + 1)}`);
  await expect(page.getByRole("alert").filter({ hasText: "10 KB" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Go code (main.go)" })).toHaveValue(/Scanln/);
});

test("the demo page shows the embed", async ({ page }) => {
  await page.goto(`${app}/embed-demo.html`);
  await expect(
    page.frameLocator("iframe").getByRole("textbox", { name: "Go code (main.go)" }),
  ).toHaveValue(/range \[\]string/);
});
