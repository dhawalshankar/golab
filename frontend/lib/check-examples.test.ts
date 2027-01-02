import assert from "node:assert/strict";
import { test } from "node:test";

import { checkExamples, checkRun, type Check } from "./check-examples.ts";

const run = { stdout: "4\n", stderr: "", exitCode: 0, runtimeMs: 1 };
const examples = [
  { input: "2\n", output: "4\n" },
  { input: "3\n", output: "9\n" },
  { input: "4\n", output: "16\n" },
];
const square = (input: string) =>
  Response.json({ ...run, stdout: `${Number(input) ** 2}\n` });

/** Checks the examples and returns what was sent and every state in between. */
async function check(
  reply: (input: string) => Response | Promise<Response>,
  list = examples,
  controller = new AbortController(),
) {
  const sent: string[] = [];
  const states: Check[][] = [];
  const send = async (input: string) => {
    sent.push(input);
    return reply(input);
  };
  await checkExamples(list, send, controller.signal, (s) => states.push(s));
  return { sent, states, last: states.at(-1) ?? [] };
}

const statuses = (checks: Check[]) => checks.map(({ status }) => status);
const reason = (c: Check) => ("reason" in c ? c.reason : undefined);

test("the exact stdout and exit code 0 pass", () => {
  assert.deepEqual(checkRun(run, "4\n"), { status: "passed" });
});

test("anything else fails and says why", () => {
  const why = (changes: object, expected = "4\n") =>
    reason(checkRun({ ...run, ...changes }, expected));

  assert.equal(why({ stdout: "5\n" }), "stdout is different");
  assert.equal(why({ stdout: " 4\n" }), "stdout is different");
  assert.equal(why({ stdout: "4\r\n" }), "stdout is different");
  assert.equal(why({ stdout: "4\n\n\n" }), "stdout is different");
  assert.equal(why({ stdout: "4" }), "only the newline at the end is missing");
  assert.equal(
    why({ stdout: "4\n\n" }),
    "only an extra newline at the end is wrong",
  );
  // The right text doesn't help if the program failed or printed more.
  assert.equal(why({ exitCode: 2 }), "exit code 2");
  assert.equal(
    why({ stdoutTruncated: true }),
    "stdout is over the output limit",
  );
});

test("a failed example keeps what the program printed", () => {
  const failed = { ...run, stdout: "", stderr: "panic: no", exitCode: 2 };
  assert.deepEqual(checkRun(failed, "4\n"), {
    status: "failed",
    reason: "exit code 2",
    stdout: "",
    stderr: "panic: no",
  });
});

test("examples run one at a time, and a failed one doesn't stop the rest", async () => {
  let active = 0;
  const { sent, states, last } = await check(async (input) => {
    assert.equal(++active, 1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
    return input === "3\n" ? Response.json(run) : square(input);
  });

  assert.deepEqual(sent, ["2\n", "3\n", "4\n"]);
  assert.deepEqual(statuses(states[0]), ["running", "waiting", "waiting"]);
  assert.deepEqual(statuses(states[2]), ["passed", "running", "waiting"]);
  assert.deepEqual(statuses(last), ["passed", "failed", "passed"]);
});

test("one example, and none", async () => {
  assert.deepEqual(statuses((await check(square, examples.slice(0, 1))).last), [
    "passed",
  ]);
  assert.deepEqual(await check(square, []), { sent: [], states: [], last: [] });
});

test("a problem with the runner is not a failed example, and ends the check", async (t) => {
  t.mock.method(console, "error", () => {});
  const problems: [string, () => Response][] = [
    ["Runner is busy.", () => Response.json({ error: "Runner is busy." }, { status: 429 })],
    ["runner error (502)", () => new Response("<h1>bad</h1>", { status: 502 })],
    ["the runner sent an invalid response", () => new Response("<html>")],
    ["the runner sent an invalid response", () => Response.json(null)],
    ["the runner sent an invalid response", () => Response.json({ stdout: "9\n" })],
    [
      "could not reach the GoLab runner",
      () => {
        throw new TypeError("fetch failed");
      },
    ],
  ];

  for (const [expected, reply] of problems) {
    const { sent, last } = await check((input) =>
      input === "3\n" ? reply() : square(input),
    );
    assert.deepEqual(sent, ["2\n", "3\n"]);
    assert.deepEqual(statuses(last), ["passed", "unchecked", "unchecked"]);
    assert.deepEqual(last.map(reason), [undefined, expected, "not run"]);
  }
});

test("a cancelled check keeps the results it has", async () => {
  const controller = new AbortController();
  const { sent, last } = await check(
    (input) => {
      if (input === "2\n") return square(input);
      controller.abort();
      throw controller.signal.reason;
    },
    examples,
    controller,
  );
  assert.deepEqual(sent, ["2\n", "3\n"]);
  assert.deepEqual(statuses(last), ["passed", "unchecked", "unchecked"]);
  assert.deepEqual(last.map(reason), [undefined, "cancelled", "not run"]);
});
