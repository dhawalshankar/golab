"use client";

import { useState } from "react";
import { DEFAULT_CODE } from "@/lib/default-code";
import { useSharedCode } from "@/lib/shared-code";
import styles from "./embed.module.css";

type Result = { stdout: string; stderr: string; status: string };

// A plain textarea instead of Monaco: Tab moves focus out of it, and it works
// with screen readers and touch keyboards in a narrow frame.
export default function Playground() {
  const shared = useSharedCode();
  const [typedCode, setCode] = useState<string | null>(null);
  const [typedInput, setInput] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const code = typedCode ?? shared.code ?? DEFAULT_CODE;
  const input = typedInput ?? shared.input ?? "Dhawal";
  const fullURL = `/#${new URLSearchParams({ code, input })}`;

  async function run() {
    if (running) return;
    setRunning(true);
    setResult(null);

    const runnerURL =
      process.env.NEXT_PUBLIC_RUNNER_URL || "http://localhost:8080";

    try {
      const response = await fetch(`${runnerURL}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, input }),
      });
      const raw = await response.text();

      if (!response.ok) {
        setResult({
          stdout: "",
          stderr: raw,
          status: `Runner error (${response.status})`,
        });
        return;
      }

      const data = JSON.parse(raw);
      setResult({
        stdout: data.stdout ?? "",
        stderr: data.stderr ?? "",
        status:
          data.exitCode === 0
            ? "Program completed successfully"
            : `Program failed with exit code ${data.exitCode}`,
      });
    } catch (err) {
      console.error(err);
      setResult({
        stdout: "",
        stderr: "",
        status: "Could not get a result from the GoLab runner",
      });
    } finally {
      setRunning(false);
    }
  }

  return (
    <main className={styles.embed}>
      <h1 className="sr-only">GoLab playground</h1>

      {shared.rejected && (
        <p role="alert">
          The code or input in this link is over 10 KB, so the default example is
          shown instead.
        </p>
      )}

      <label htmlFor="embed-code">Go code (main.go)</label>
      <textarea
        id="embed-code"
        className={styles.code}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
      />

      <label htmlFor="embed-input">Program input (stdin)</label>
      <textarea
        id="embed-input"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        rows={2}
        spellCheck={false}
      />

      <div className={styles.actions}>
        {/* aria-disabled keeps keyboard focus on the button during a run */}
        <button type="button" onClick={run} aria-disabled={running}>
          Run
        </button>
        <a href={fullURL} target="_blank" rel="noopener">
          Open in GoLab<span className="sr-only"> (new tab)</span>
        </a>
      </div>

      <p role="status" className={styles.status}>
        {running ? "Running Go program…" : result?.status}
      </p>

      {result?.stdout && (
        <section aria-label="Standard output">
          <pre tabIndex={0}>{result.stdout}</pre>
        </section>
      )}
      {result?.stderr && (
        <section aria-label="Error output">
          <pre tabIndex={0} className={styles.stderr}>
            {result.stderr}
          </pre>
        </section>
      )}
    </main>
  );
}
