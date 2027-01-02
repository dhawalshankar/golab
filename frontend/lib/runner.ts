export type RunResponse = {
  stdout: string;
  stderr: string;
  stdoutTruncated?: boolean;
  stderrTruncated?: boolean;
  exitCode: number;
  runtimeMs: number;
  compileMs?: number;
  executionMs?: number;
  totalMs?: number;
};

/** What the runner says is wrong, for a response that isn't ok. */
export async function errorMessage(response: Response) {
  try {
    const data: unknown = await response.json();
    if (
      typeof data === "object" &&
      data !== null &&
      "error" in data &&
      typeof data.error === "string"
    ) {
      return data.error;
    }
  } catch {}
  return `runner error (${response.status})`;
}
