import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/run", async (route) => {
    await route.fulfill({
      json: {
        stdout: "Hello World\n",
        stderr: "Sample error\n",
        exitCode: 0,
        runtimeMs: 10,
      },
    });
  });

  await page.goto("http://localhost:3100");
});

test("hides copy buttons when output is empty", async ({ page }) => {
  await expect(
    page.getByRole("button", { name: "Copy stdout" })
  ).toHaveCount(0);

  await expect(
    page.getByRole("button", { name: "Copy stderr" })
  ).toHaveCount(0);
});

test("copies stdout and stderr independently", async ({ page }) => {
  const copied: string[] = [];

  await page.exposeFunction("recordCopy", (text: string) => {
    copied.push(text);
  });

  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) =>
          Reflect.get(window, "recordCopy")(text),
      },
    });
  });

  await page.getByRole("button", { name: /Run Go program/ }).click();

  await page.getByRole("button", { name: "Copy stdout" }).click();

  await expect(page.getByText("stdout copied!")).toBeVisible();
  expect(copied).toEqual(["Hello World\n"]);

  const stderrButton = page.getByRole("button", {
    name: "Copy stderr",
  });

  await stderrButton.press("Enter");

  await expect(page.getByText("stderr copied!")).toBeVisible();
  expect(copied).toEqual(["Hello World\n", "Sample error\n"]);
});

test("shows feedback when copying fails", async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error("Clipboard access denied");
        },
      },
    });
  });

  await page.getByRole("button", { name: /Run Go program/ }).click();

  await page.getByRole("button", { name: "Copy stdout" }).click();

  await expect(page.getByText("Failed to copy stdout")).toBeVisible();
  await expect(page.getByText("stdout copied!")).toHaveCount(0);
});