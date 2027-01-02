import { errorMessage, type RunResponse } from "./runner.ts";

/** A public example of a challenge, see content/challenges/README.md. */
export type VisibleExample = { input: string; output: string };

export type Check =
  | { status: "waiting" | "running" | "passed" }
  | { status: "failed"; reason: string; stdout: string; stderr: string }
  // Says nothing about the program, only that there is no result.
  | { status: "unchecked"; reason: string };

/** The exit status and the exact stdout have to match. */
export function checkRun(run: RunResponse, expected: string): Check {
  const { stdout, stderr, exitCode } = run;
  const failed = (reason: string): Check => ({
    status: "failed",
    reason,
    stdout,
    stderr,
  });

  if (exitCode !== 0) return failed(`exit code ${exitCode}`);
  if (run.stdoutTruncated) return failed("stdout is over the output limit");
  if (stdout === expected) return { status: "passed" };
  if (`${stdout}\n` === expected) {
    return failed("only the newline at the end is missing");
  }
  if (stdout === `${expected}\n`) {
    return failed("only an extra newline at the end is wrong");
  }
  return failed("stdout is different");
}

/**
 * Sends one example after another, because the runner takes one program at a
 * time. Calls `onChange` with the state of all examples after every step. It
 * stops at the first one without a result, the next would hit the same problem.
 */
export async function checkExamples(
  examples: VisibleExample[],
  send: (input: string) => Promise<Response>,
  signal: AbortSignal,
  onChange: (checks: Check[]) => void,
) {
  const checks: Check[] = examples.map(() => ({ status: "waiting" }));
  const set = (i: number, check: Check) => {
    checks[i] = check;
    onChange([...checks]);
  };

  for (const [i, { input, output }] of examples.entries()) {
    set(i, { status: "running" });

    const check = await runExample(() => send(input), output, signal);
    if (check.status === "unchecked") {
      checks.fill({ status: "unchecked", reason: "not run" }, i + 1);
      set(i, check);
      return;
    }
    set(i, check);
  }
}

async function runExample(
  send: () => Promise<Response>,
  expected: string,
  signal: AbortSignal,
): Promise<Check> {
  const unchecked = (reason: string): Check => ({ status: "unchecked", reason });

  let raw: string;
  try {
    const response = await send();
    if (!response.ok) {
      const reason = await errorMessage(response);
      return unchecked(signal.aborted ? "cancelled" : reason);
    }
    raw = await response.text();
  } catch (err) {
    if (signal.aborted) return unchecked("cancelled");

    console.error(err);
    return unchecked("could not reach the GoLab runner");
  }

  const run = parseRun(raw);
  return run
    ? checkRun(run, expected)
    : unchecked("the runner sent an invalid response");
}

function parseRun(raw: string): RunResponse | null {
  try {
    const data = JSON.parse(raw);
    return typeof data?.stdout === "string" && typeof data.exitCode === "number"
      ? { ...data, stderr: data.stderr ?? "" }
      : null;
  } catch {
    return null;
  }
}
