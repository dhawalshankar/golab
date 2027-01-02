import { expect, test } from "@playwright/test";

const app = "http://localhost:3100";

test("renames in the tab and restores focus on Enter or Escape", async ({ page }) => {
  await page.goto(app);
  const tabs = page.getByRole("tablist", { name: "Files" });
  await page.getByRole("button", { name: "Rename main.go" }).click();
  const name = tabs.getByRole("textbox", { name: "New name of main.go" });
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("main.go");
  await name.fill("solution.go");
  await name.press("Enter");

  const renamed = tabs.getByRole("tab", { name: "solution.go" });
  await expect(renamed).toBeFocused();
  await expect(renamed).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel", { name: "solution.go" })).toBeVisible();

  await page.getByRole("button", { name: "Rename solution.go" }).click();
  const draft = tabs.getByRole("textbox", { name: "New name of solution.go" });
  await draft.fill("discard.go");
  await draft.press("Escape");
  await expect(renamed).toBeFocused();
  await expect(tabs.getByRole("tab", { name: "discard.go" })).toHaveCount(0);
});

test("rejects invalid and duplicate names without moving tab focus", async ({ page }) => {
  await page.goto(app);
  const tabs = page.getByRole("tablist", { name: "Files" });
  await page.getByRole("button", { name: "Add a file" }).click();
  const newName = page.getByRole("textbox", { name: "Name of the new file" });
  await newName.fill("helper.go");
  // Blur commits a valid new file without relying on the Monaco editor loading.
  await newName.press("Tab");
  const helper = tabs.getByRole("tab", { name: "helper.go" });
  await expect(helper).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Rename helper.go" }).click();
  const name = tabs.getByRole("textbox", { name: "New name of helper.go" });

  for (const [value, message] of [
    ["invalid.txt", "the name has to end with .go"],
    ["x".repeat(62) + ".go", "64 characters at most"],
    ["MAIN.go", "there is already a main.go"],
  ]) {
    await name.fill(value);
    await name.press("Enter");
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("alert")).toHaveText(message);
    await expect(helper).toHaveAttribute("aria-selected", "true");
  }

  await name.press("ArrowLeft");
  await expect(name).toBeFocused();
  await name.press("Escape");
  await expect(helper).toBeFocused();
  await helper.press("ArrowLeft");
  await expect(tabs.getByRole("tab", { name: "main.go" })).toBeFocused();
});

test("renaming preserves the file's source and identity", async ({ page }) => {
  const requests: { code?: string; files?: { name: string; content: string }[] }[] = [];
  await page.context().route("**/run", (route) => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { stdout: "stub output\n", stderr: "", exitCode: 0, runtimeMs: 1 },
    });
  });
  await page.goto(app);
  const run = page.getByRole("button", { name: "Run Go program" });
  await run.click();
  await expect.poll(() => requests.length).toBe(1);
  await expect(run).toBeEnabled();
  const id = await page.getByRole("tab", { name: "main.go" }).getAttribute("id");

  await page.getByRole("button", { name: "Rename main.go" }).click();
  const name = page.getByRole("textbox", { name: "New name of main.go" });
  await name.fill("solution.go");
  await name.press("Enter");
  await expect(page.getByRole("tab", { name: "solution.go" })).toHaveAttribute("id", id!);
  await run.click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1].files).toEqual([{ name: "solution.go", content: requests[0].code }]);
});
