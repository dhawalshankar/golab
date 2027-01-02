import { expect, test, type Page, type Route } from "@playwright/test";

const challenge = "http://localhost:3100/?challenge=bikes-out";
const outputs = [
  "bike 7: 15 min\nbike 3: 48 min\nstill out: 1\n",
  "bike 5: 20 min\nbike 5: 5 min\nstill out: 0\n",
];

// The runner is stubbed. Each reply answers one request, in order.
async function stubRunner(
  page: Page,
  replies: ((route: Route) => unknown)[],
) {
  const inputs: string[] = [];
  await page.route("**/run", (route) => {
    inputs.push(route.request().postDataJSON().input);
    return replies[inputs.length - 1](route);
  });
  return inputs;
}
const headers = { "Access-Control-Allow-Origin": "*" };
const prints = (stdout: string, exitCode = 0) => (route: Route) =>
  route.fulfill({ headers, json: { stdout, stderr: "", exitCode } });

function parts(page: Page) {
  const checks = page.getByRole("region", { name: "Visible examples" });
  return {
    check: checks.getByRole("button", { name: "check examples" }),
    status: checks.getByRole("status"),
    rows: checks.getByRole("listitem"),
    run: page.getByRole("button", { name: /^Run Go program/ }),
    stdin: page.getByRole("textbox", { name: "stdin (program input)" }),
  };
}

test("shows a result for each example and leaves the program alone", async ({ page }) => {
  const inputs = await stubRunner(page, [
    prints(outputs[0]),
    prints(outputs[1].trimEnd()),
  ]);
  await page.goto(challenge);
  const { check, status, rows, run, stdin } = parts(page);
  // Loading the challenge replaces the input.
  await expect(check).toBeEnabled();
  await stdin.fill("my own input");
  await check.click();

  await expect(status).toHaveText("1 of 2 visible examples passed");
  await expect(rows.nth(0)).toHaveText("example 1: passed");
  await expect(rows.nth(1)).toContainText(
    "example 2: failed, only the newline at the end is missing",
  );
  expect(inputs).toEqual([
    "out 7 10\nout 3 12\nback 7 25\nout 9 30\nback 3 60\n",
    "out 5 0\nback 5 20\nout 5 45\nback 5 50\n",
  ]);
  await expect(stdin).toHaveValue("my own input");
  await expect(run).toBeEnabled();

  await page.getByRole("button", { name: "Add a file" }).click();
  await page.keyboard.type("extra.go");
  await page.keyboard.press("Enter");
  await expect(status).toContainText("before your last change");
});

test("blocks other runs while it checks, and can be cancelled", async ({ page }) => {
  const inputs = await stubRunner(page, [
    prints(outputs[0]),
    () => {}, // Never answers.
    prints("hello\n"),
  ]);
  await page.goto(challenge);
  const { check, status, rows, run } = parts(page);
  await check.click();

  await expect(status).toHaveText("checking example 2 of 2…");
  await expect(run).toBeDisabled();
  await expect(check).toBeDisabled();
  await page.keyboard.press("Control+Enter");
  expect(inputs).toHaveLength(2);

  await page.getByRole("button", { name: "Cancel the check" }).click();
  await expect(rows.nth(1)).toHaveText("example 2: could not check, cancelled");
  await expect(status).toHaveText(
    "1 of 2 visible examples passed, 1 could not be checked",
  );

  await run.click();
  await expect(page.getByRole("region", { name: "Program output" })).toContainText("hello");
});

test("a busy runner is not a failed example", async ({ page }) => {
  const inputs = await stubRunner(page, [
    (route) => route.fulfill({ status: 429, headers, json: { error: "Runner is busy." } }),
  ]);
  await page.goto(challenge);
  const { check, rows } = parts(page);
  await check.click();

  await expect(rows).toHaveText([
    "example 1: could not check, Runner is busy.",
    "example 2: could not check, not run",
  ]);
  expect(inputs).toHaveLength(1);
});

test("there is nothing to check without a challenge", async ({ page }) => {
  await page.goto("http://localhost:3100/");
  await expect(parts(page).run).toBeEnabled();
  await expect(parts(page).check).toHaveCount(0);
});
