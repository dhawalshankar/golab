"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Editor, { type OnMount } from "@monaco-editor/react";
import Image from "next/image";
import Link from "next/link";
import ChallengeBar from "./challenges/bar";
import Checks from "./challenges/checks";
import FileTabs, { tabId } from "./file-tabs";
import {
  checkExamples,
  type Check,
  type VisibleExample,
} from "@/lib/check-examples";
import { DEFAULT_CODE } from "@/lib/default-code";
import { shouldHandleRunShortcut } from "@/lib/run-shortcut";
import { errorMessage, type RunResponse } from "@/lib/runner";
import { useSharedCode } from "@/lib/shared-code";

const NEW_FILE = "package main\n\n";

type EditorFile = { id: number; name: string; content: string };

type RunState =
  | "idle"
  | "running"
  | "ok"
  | "error"
  | "cancelled"
  | "connection-error";

type Shared = { id: string; deleteKey: string | null };
type SharedFile = { name: string; content: string };
type SharedSnippet =
  | { code: string; input: string; expiresAt: string }
  | { files: SharedFile[]; input: string; expiresAt: string };

const RUNNER_URL =
  process.env.NEXT_PUBLIC_RUNNER_URL || "http://localhost:8080";

const keyName = (id: string) => `golab-delete:${id}`;

// Storage can be blocked by the browser. Sharing still works without it.
function savedKey(id: string) {
  try {
    return localStorage.getItem(keyName(id));
  } catch {
    return null;
  }
}

function isSharedFile(value: unknown): value is SharedFile {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof value.name === "string" &&
    "content" in value &&
    typeof value.content === "string"
  );
}

function isSharedSnippet(value: unknown): value is SharedSnippet {
  if (
    typeof value !== "object" ||
    value === null ||
    !("input" in value) ||
    typeof value.input !== "string" ||
    !("expiresAt" in value) ||
    typeof value.expiresAt !== "string"
  ) {
    return false;
  }

  if ("code" in value) return typeof value.code === "string";
  return (
    "files" in value &&
    Array.isArray(value.files) &&
    value.files.length > 0 &&
    value.files.every(isSharedFile)
  );
}

export default function Home() {
  const embedShared = useSharedCode();
  const [fileState, setFileState] = useState<EditorFile[] | null>(null);
  const files =
    fileState ?? [
      { id: 0, name: "main.go", content: embedShared.code ?? DEFAULT_CODE },
    ];
  const [openId, setOpenId] = useState(0);
  const [typedInput, setInput] = useState<string | null>(null);
  const input = typedInput ?? embedShared.input ?? "Dhawal";
  const [stdout, setStdout] = useState("");
  const [stderr, setStderr] = useState("");
  const [stdoutTruncated, setStdoutTruncated] = useState(false);
  const [stderrTruncated, setStderrTruncated] = useState(false);
  const [runtimeMs, setRuntimeMs] = useState<number | null>(null);
  const [compileMs, setCompileMs] = useState<number | null>(null);
  const [executionMs, setExecutionMs] = useState<number | null>(null);
  const [totalMs, setTotalMs] = useState<number | null>(null);
  const [exitCode, setExitCode] = useState<number | null>(null);
  const [state, setState] = useState<RunState>("idle");
  const controller = useRef<AbortController | null>(null);
  // Whether the last run or check was cancelled.
  const afterCancel = useRef(false);
  const [examples, setExamples] = useState<VisibleExample[] | null>(null);
  // The result of the last check, with the files it was for.
  const [checked, setChecked] = useState<{
    checks: Check[];
    files: EditorFile[];
  } | null>(null);
  const editor = useRef<Parameters<OnMount>[0] | null>(null);
  const nextId = useRef(1);
  const openFile = files.find((file) => file.id === openId) ?? files[0];

  function changeOpenFile(change: { name?: string; content?: string }) {
    setFileState((current) =>
      (current ?? [
        { id: 0, name: "main.go", content: embedShared.code ?? DEFAULT_CODE },
      ]).map((file) => (file.id === openId ? { ...file, ...change } : file)),
    );
  }

  function addFile(name: string, startTyping: boolean) {
    // An id is never used again, because the editor remembers the cursor for it.
    const id = nextId.current++;

    flushSync(() => {
      setFileState((current) => [
        ...(current ?? [
          {
            id: 0,
            name: "main.go",
            content: embedShared.code ?? DEFAULT_CODE,
          },
        ]),
        { id, name, content: NEW_FILE },
      ]);
      setOpenId(id);
    });

    // The editor shows the new file by now. Its last line is the empty one.
    if (startTyping) {
      editor.current?.setPosition({ lineNumber: 3, column: 1 });
      editor.current?.focus();
    }
  }

  // In place of all files. It takes the id of the open one, so that undo can
  // still bring that one back.
  function openChallenge(starter: string, examples: VisibleExample[]) {
    if (isChecking) {
      cancelRun();
      controller.current = null;
    }
    setFileState([{ id: openId, name: "main.go", content: starter }]);
    setInput(examples[0].input);
    setExamples(examples);
    setChecked(null);
  }

  function deleteOpenFile() {
    // The text and the undo history that the editor keeps for the file.
    editor.current?.getModel()?.dispose();
    setFileState((current) => current?.filter((file) => file.id !== openId) ?? null);
  }

  function cancelRun() {
    controller.current?.abort();
    afterCancel.current = true;
    if (isRunning) setState("cancelled");
  }

  const [confirming, setConfirming] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [sharedSnippet, setSharedSnippet] = useState<Shared | null>(null);
  const [shareNotice, setShareNotice] = useState("");
  const [loading, setLoading] = useState(false);

  // Open a shared snippet from /?s=<id>.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("s");
    if (!id) return;
    const controller = new AbortController();

    async function load(id: string) {
      setLoading(true);
      setShareNotice("loading shared snippet…");
      try {
        const response = await fetch(
          `${RUNNER_URL}/snippets/${encodeURIComponent(id)}`,
          { signal: controller.signal },
        );
        if (!response.ok) {
          setShareNotice(await errorMessage(response));
        } else {
          const data: unknown = await response.json();
          if (!isSharedSnippet(data)) {
            throw new Error("Invalid shared snippet response");
          }
          const sharedFiles =
            "files" in data
              ? data.files
              : [{ name: "main.go", content: data.code }];
          const loadedFiles = sharedFiles.map(
            (file: { name: string; content: string }) => ({
              id: nextId.current++,
              ...file,
            }),
          );
          setFileState(loadedFiles);
          setOpenId(loadedFiles[0].id);
          setInput(data.input);
          setSharedSnippet({ id, deleteKey: savedKey(id) });
          setShareNotice(
            `shared snippet, expires ${new Date(data.expiresAt).toLocaleDateString()}`,
          );
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error(error);
        setShareNotice("could not load the shared snippet");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    load(id);
    return () => controller.abort();
  }, []);

  async function createLink() {
    setSharing(true);
    setShareNotice("saving…");
    try {
      const response = await fetch(`${RUNNER_URL}/snippets`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          files.length === 1 && files[0].name === "main.go"
            ? { code: files[0].content, input }
            : {
                files: files.map(({ name, content }) => ({ name, content })),
                input,
              },
        ),
      });
      if (!response.ok) {
        setShareNotice(await errorMessage(response));
      } else {
        const { id, deleteKey } = await response.json();
        try {
          localStorage.setItem(keyName(id), deleteKey);
        } catch {}
        setSharedSnippet({ id, deleteKey });
        setConfirming(false);
        setShareNotice("link created. it expires in 30 days.");
      }
    } catch {
      setShareNotice("could not reach the GoLab runner");
    }
    setSharing(false);
  }

  async function deleteSnippet({ id, deleteKey }: Shared) {
    if (!deleteKey || !window.confirm("Delete this shared snippet?")) return;
    try {
      const response = await fetch(`${RUNNER_URL}/snippets/${id}`, {
        method: "DELETE",
        headers: { "X-Delete-Key": deleteKey },
      });
      if (!response.ok) {
        setShareNotice(await errorMessage(response));
        return;
      }
      try {
        localStorage.removeItem(keyName(id));
      } catch {}
      window.history.replaceState(null, "", window.location.pathname);
      setSharedSnippet(null);
      setShareNotice("snippet deleted. the link no longer works.");
    } catch {
      setShareNotice("could not reach the GoLab runner");
    }
  }

  /** Gets ready to send the program in the editor to the runner. */
  function startProgram() {
    const { signal } = (controller.current = new AbortController());
    const wasCancelled = afterCancel.current;
    afterCancel.current = false;

    // A single main.go goes out as `code`, so it also runs on a runner that
    // doesn't know `files` yet. The two are not deployed together.
    const program =
      files.length === 1 && files[0].name === "main.go"
        ? { code: files[0].content }
        : { files: files.map(({ name, content }) => ({ name, content })) };

    async function send(input: string) {
      const post = () =>
        fetch(`${RUNNER_URL}/run`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...program, input }),
          signal,
        });

      let response = await post();

      // The runner is busy for up to a second while it cleans up after a cancel.
      for (let i = 0; wasCancelled && response.status === 429 && i < 10; i++) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        response = await post();
      }
      return response;
    }

    return { signal, send };
  }

  async function runExamples() {
    if (!examples) return;
    const { signal, send } = startProgram();

    await checkExamples(examples, send, signal, (checks) => {
      // Another challenge may have been opened since.
      if (controller.current?.signal === signal) setChecked({ checks, files });
    });
  }

  async function runCode() {
    const { signal, send } = startProgram();

    setState("running");
    setStdout("");
    setStderr("");
    setStdoutTruncated(false);
    setStderrTruncated(false);
    setRuntimeMs(null);
    setCompileMs(null);
    setExecutionMs(null);
    setTotalMs(null);
    setExitCode(null);

    try {
      const response = await send(input);
      const raw = await response.text();

      if (!response.ok) {
        setState("error");
        setStderr(`runner error (${response.status})\n\n${raw}`);
        return;
      }

      let data: RunResponse;
      try {
        data = JSON.parse(raw);
      } catch {
        setState("error");
        setStderr(`runner returned invalid JSON\n\n${raw}`);
        return;
      }

      setStdout(data.stdout ?? "");
      setStderr(data.stderr ?? "");
      setStdoutTruncated(Boolean(data.stdoutTruncated));
      setStderrTruncated(Boolean(data.stderrTruncated));
      setRuntimeMs(data.runtimeMs);
      setCompileMs(data.compileMs ?? null);
      setExecutionMs(data.executionMs ?? null);
      setTotalMs(data.totalMs ?? null);
      setExitCode(data.exitCode);
      setState(data.exitCode === 0 ? "ok" : "error");
    } catch (err) {
      if (signal.aborted) return;

      console.error(err);
      setState("connection-error");
      setStderr("could not reach the GoLab runner. is it running?");
    }
  }

  const isRunning = state === "running";
  const hasResult = stdout || stderr || stdoutTruncated || stderrTruncated;
  const isChecking =
    checked?.checks.some(({ status }) => status === "running") ?? false;
  const runDisabled = isRunning || isChecking || loading;
  const runCodeRef = useRef(runCode);

  useEffect(() => {
    runCodeRef.current = runCode;
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!shouldHandleRunShortcut(event, runDisabled)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void runCodeRef.current();
    }

    // Capture phase intercepts Ctrl/Cmd+Enter before Monaco's insertLineAfter
    // and guarantees the run flow triggers once regardless of editor focus.
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [runDisabled]);

  return (
    <main className="golab-root">
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap"
      />

      {/* Header */}
      <header className="golab-header">
        <div className="golab-brand">
          <Image src="/logo.svg" alt="" width={30} height={30} priority />
          <div className="golab-brand-text">
            <span className="golab-name">GoLab</span>
            <a
              className="golab-by"
              href="https://golangforall.in"
              target="_blank"
              rel="noreferrer"
            >
              by GolangForAll
            </a>
          </div>
        </div>
        <Link className="golab-link ml-auto mr-2" href="/challenges">
          challenges
        </Link>
        <a
          className="golab-link"
          href="https://go.dev"
          target="_blank"
          rel="noreferrer"
        >
          go.dev/doc
        </a>
      </header>

      <ChallengeBar onLoad={openChallenge} />
      {examples && (
        <Checks
          examples={examples}
          checks={checked?.checks ?? null}
          outdated={checked !== null && checked.files !== files}
          disabled={runDisabled}
          onCheck={runExamples}
        />
      )}
      {(confirming || sharedSnippet || shareNotice) && (
        <section className="share-bar" aria-label="Share snippet">
          <p role="status">{shareNotice}</p>

          {confirming && (
            <>
              <p>
                Sharing stores your code and stdin on the GoLab server for 30
                days. Anyone with the link can read them. Output is not saved.
                Do not include passwords, keys or personal data.
              </p>
              <button
                className="share-btn"
                onClick={createLink}
                disabled={sharing}
              >
                create link
              </button>
              <button
                className="share-btn"
                onClick={() => {
                  setConfirming(false);
                  setShareNotice("");
                }}
                disabled={sharing}
              >
                cancel
              </button>
            </>
          )}

          {!confirming && sharedSnippet && (
            <>
              <input
                className="share-link"
                aria-label="Share link"
                readOnly
                value={`${window.location.origin}/?s=${sharedSnippet.id}`}
                onFocus={(e) => e.target.select()}
              />
              {sharedSnippet.deleteKey && (
                <>
                  <span>
                    delete key (kept in this browser):{" "}
                    <code>{sharedSnippet.deleteKey}</code>
                  </span>
                  <button
                    className="share-btn"
                    onClick={() => deleteSnippet(sharedSnippet)}
                  >
                    delete snippet
                  </button>
                </>
              )}
            </>
          )}
        </section>
      )}

      <div className="golab-grid">
        {/* Left column */}
        <section className="golab-col">
          <div className="term-window editor-window">
            <div className="term-bar">
              <div className="term-dots">
                <span className="dot dot-red" />
                <span className="dot dot-yellow" />
                <span className="dot dot-green" />
              </div>
              <FileTabs
                files={files}
                openId={openId}
                onOpen={setOpenId}
                onAdd={addFile}
                onRename={(name) => changeOpenFile({ name })}
                onDelete={deleteOpenFile}
              />

              <div className="run-actions">
                {/* Not the run button itself, so a double click on that
                    doesn't cancel the run it just started. */}
                {(isRunning || isChecking) && (
                  <button
                    onClick={cancelRun}
                    className="run-btn"
                    aria-label={isRunning ? "Cancel the run" : "Cancel the check"}
                  >
                    <span className="cancel-caret">^C</span>
                    <span>cancel</span>
                  </button>
                )}
                <button
                  onClick={runCode}
                  disabled={runDisabled}
                  className="run-btn"
                  aria-label="Run Go program (Ctrl+Enter or Cmd+Enter)"
                  aria-keyshortcuts="Control+Enter Meta+Enter"
                  title="Run Go program (Ctrl+Enter / Cmd+Enter)"
                >
                  <span className="run-caret">{isRunning ? "…" : "$"}</span>
                  <span className="run-cmd">
                    {isRunning ? "running" : "go run"}
                  </span>
                </button>
              </div>
              <button
                onClick={() => {
                  setConfirming(true);
                  setShareNotice("");
                }}
                disabled={loading || sharing}
                className="share-btn"
              >
                share
              </button>
            </div>

            <div
              id="file-editor"
              role="tabpanel"
              aria-labelledby={tabId(openId)}
              className="editor-wrap"
            >
              <Editor
                height="100%"
                language="go"
                theme="golab-dark"
                // One path, one undo history. It has to survive a new name.
                path={`file-${openId}`}
                value={openFile.content}
                onChange={(value) => changeOpenFile({ content: value ?? "" })}
                onMount={(mounted) => {
                  editor.current = mounted;
                }}
                beforeMount={(monaco) => {
                  monaco.editor.defineTheme("golab-dark", {
                    base: "vs-dark",
                    inherit: true,
                    rules: [],
                    colors: {
                      "editor.background": "#0d1117",
                    },
                  });
                }}
                options={{
                  ariaLabel: "Go code editor, main.go",
                  readOnly: loading,
                  minimap: { enabled: false },
                  fontSize: 14,
                  fontFamily:
                    "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
                  lineNumbers: "on",
                  wordWrap: "on",
                  automaticLayout: true,
                  tabSize: 4,
                  scrollBeyondLastLine: false,
                  padding: { top: 12, bottom: 12 },
                }}
              />
            </div>
          </div>

          <div className="term-window term-window-input">
            <div className="term-bar">
              <label className="term-path" htmlFor="program-input">
                stdin<span className="sr-only"> (program input)</span>
              </label>
              <span id="program-input-hint" className="term-hint">
                fed to fmt.Scan / os.Stdin
              </span>
            </div>
            <textarea
              id="program-input"
              aria-describedby="program-input-hint"
              value={input}
              readOnly={loading}
              onChange={(e) => setInput(e.target.value)}
              placeholder="type program input here..."
              className="stdin-area"
              spellCheck={false}
            />
          </div>
        </section>

        {/* Right column */}
        <section className="term-window golab-output" aria-label="Program output">
          <div className="term-bar">
            <div className="term-dots">
              <span className="dot dot-red" />
              <span className="dot dot-yellow" />
              <span className="dot dot-green" />
            </div>
            <span className="term-path">stdout</span>
            <StatusPill state={state} />
          </div>

          <div className="output-body">
            {!hasResult && state === "idle" && (
              <p className="output-empty">
                run your program to see what it prints. nothing here yet.
              </p>
            )}
            {state === "running" && (
              <p className="output-empty output-empty-running">
                compiling and running program…
              </p>
            )}
            {state === "cancelled" && (
              <p className="output-empty">run cancelled.</p>
            )}
            {(stdout || stdoutTruncated) && (
              <>
                <h2 className="sr-only">Standard output</h2>
                <pre className="output-stdout">{stdout}</pre>
                {stdoutTruncated && (
                  <p className="output-truncated" role="status">
                    stdout truncated (exceeded output limit)
                  </p>
                )}
              </>
            )}
            {(stderr || stderrTruncated) && (
              <>
                <h2 className="sr-only">Error output</h2>
                <pre className="output-stderr">{stderr}</pre>
                {stderrTruncated && (
                  <p className="output-truncated" role="status">
                    stderr truncated (exceeded output limit)
                  </p>
                )}
              </>
            )}
          </div>

          <div className="output-status">
            <span>
              exit code:{" "}
              <b className={exitCode === 0 ? "ok-text" : exitCode ? "err-text" : ""}>
                {exitCode ?? "—"}
              </b>
            </span>
            <span>
              compile: <b>{compileMs != null ? `${compileMs} ms` : "—"}</b>
            </span>
            <span>
              exec: <b>{executionMs != null ? `${executionMs} ms` : "—"}</b>
            </span>
            <span>
              total: <b>{totalMs != null ? `${totalMs} ms` : "—"}</b>
            </span>
          </div>
        </section>
      </div>

      <style jsx global>{`
        :root {
          --bg: #0a0e14;
          --panel: #0d1117;
          --panel-border: #21262d;
          --text: #e6edf3;
          --muted: #6e7681;
          --cyan: #00add8;
          --green: #3fb950;
          --red: #f85149;
          --amber: #d29922;
          --header-h: 52px;
          --stdin-h: 96px;
          --gap: 12px;
        }

        html,
        body {
          background: var(--bg);
          height: 100%;
          overflow: hidden;
        }

        .golab-root {
          height: 100vh;
          display: flex;
          flex-direction: column;
          background: var(--bg);
          color: var(--text);
          padding: 14px 20px;
          font-family: "JetBrains Mono", ui-monospace, SFMono-Regular,
            monospace;
          box-sizing: border-box;
        }

        .golab-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          height: var(--header-h);
          flex: 0 0 var(--header-h);
          padding-bottom: 10px;
          border-bottom: 1px solid var(--panel-border);
        }

        .golab-brand {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .golab-brand-text {
          display: flex;
          flex-direction: column;
          line-height: 1.1;
        }

        .golab-name {
          font-family: "Space Grotesk", ui-sans-serif, system-ui, sans-serif;
          font-size: 17px;
          font-weight: 700;
          letter-spacing: -0.01em;
        }

        .golab-by {
          font-size: 10.5px;
          color: var(--muted);
          margin-top: 1px;
          text-decoration: none;
          transition: color 0.15s ease;
        }

        .golab-by:hover {
          color: var(--cyan);
        }

        .golab-link {
          font-size: 12px;
          color: var(--muted);
          text-decoration: none;
          border: 1px solid var(--panel-border);
          padding: 5px 10px;
          border-radius: 6px;
          transition: color 0.15s ease, border-color 0.15s ease;
        }

        .golab-link:hover {
          color: var(--cyan);
          border-color: var(--cyan);
        }

        .golab-grid {
          flex: 1;
          min-height: 0;
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--gap);
          max-width: 1440px;
          width: 100%;
          margin: 12px auto 0;
        }

        @media (min-width: 1024px) {
          .golab-grid {
            grid-template-columns: 1fr 420px;
          }
        }

        .golab-col {
          min-width: 0;
          min-height: 0;
          display: flex;
          flex-direction: column;
          gap: var(--gap);
        }

        .term-window {
          border: 1px solid var(--panel-border);
          border-radius: 8px;
          overflow: hidden;
          background: var(--panel);
          display: flex;
          flex-direction: column;
        }

        .editor-window {
          flex: 1;
          min-height: 0;
        }

        .editor-wrap {
          flex: 1;
          min-height: 0;
        }

        .term-bar {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 8px 12px;
          border-bottom: 1px solid var(--panel-border);
          background: #11161d;
          flex: 0 0 auto;
        }

        .term-dots {
          display: flex;
          gap: 6px;
          margin-right: 2px;
        }

        .dot {
          width: 9px;
          height: 9px;
          border-radius: 50%;
          display: inline-block;
        }

        .dot-red {
          background: #ff5f56;
        }
        .dot-yellow {
          background: #ffbd2e;
        }
        .dot-green {
          background: #27c93f;
        }

        .term-path {
          font-size: 12px;
          color: var(--text);
          opacity: 0.85;
        }

        .term-hint {
          margin-left: auto;
          font-size: 10.5px;
          color: var(--muted);
        }

        .editor-window .term-bar {
          position: relative;
        }

        .file-tabs {
          flex: 1 1 0;
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 2px;
        }

        .file-list {
          position: relative;
          min-width: 0;
          display: flex;
          gap: 2px;
          overflow-x: auto;
          scrollbar-width: none;
        }

        .file-tab {
          flex: 0 0 auto;
          max-width: 180px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          background: transparent;
          border: 1px solid transparent;
          border-radius: 6px;
          padding: 3px 8px;
          font-family: inherit;
          font-size: 12px;
          color: var(--text);
          opacity: 0.6;
          cursor: pointer;
          transition: color 0.15s ease, border-color 0.15s ease;
        }

        .file-tab:hover {
          color: var(--cyan);
        }

        .file-tab[aria-selected="true"] {
          border-color: var(--panel-border);
          background: var(--panel);
          opacity: 1;
        }

        .file-tab:focus-visible {
          outline-offset: -2px;
        }

        .file-actions {
          margin-left: auto;
          display: flex;
          gap: 2px;
        }

        .file-btn {
          flex: 0 0 auto;
          width: 24px;
          height: 24px;
          display: grid;
          place-items: center;
          background: transparent;
          border: none;
          border-radius: 6px;
          font-family: inherit;
          font-size: 15px;
          color: var(--muted);
          cursor: pointer;
          transition: color 0.15s ease, background 0.15s ease;
        }

        .file-btn:hover:not(:disabled) {
          color: var(--cyan);
          background: #0f1720;
        }

        .file-btn:disabled {
          cursor: not-allowed;
          opacity: 0.5;
        }

        .file-name {
          flex: 1 0 130px;
          max-width: 220px;
        }

        .file-name input {
          width: 100%;
          background: var(--panel);
          border: 1px solid var(--cyan);
          border-radius: 6px;
          padding: 3px 8px;
          font-family: inherit;
          font-size: 12px;
          color: var(--text);
          outline: none;
        }

        .file-name input[aria-invalid="true"] {
          border-color: var(--red);
        }

        .file-name input::placeholder {
          color: #3d444d;
        }

        /* Over the first line of the code, so nothing moves. */
        .file-problem {
          position: absolute;
          z-index: 20;
          top: 100%;
          left: 0;
          right: 0;
          margin: 0;
          padding: 5px 12px;
          border-bottom: 1px solid var(--panel-border);
          background: #11161d;
          font-size: 11.5px;
          color: var(--red);
        }

        .run-actions {
          margin-left: auto;
          display: flex;
          gap: 8px;
        }

        .run-btn {
          display: flex;
          align-items: center;
          gap: 6px;
          background: transparent;
          border: 1px solid var(--panel-border);
          border-radius: 6px;
          padding: 4px 10px;
          font-family: inherit;
          font-size: 12px;
          color: var(--text);
          cursor: pointer;
          transition: border-color 0.15s ease, background 0.15s ease;
        }

        .run-btn:hover:not(:disabled) {
          border-color: var(--cyan);
          background: #0f1720;
        }

        .run-btn:disabled {
          cursor: not-allowed;
          opacity: 0.7;
        }

        .share-btn {
          background: transparent;
          border: 1px solid var(--panel-border);
          border-radius: 6px;
          padding: 4px 10px;
          font-family: inherit;
          font-size: 12px;
          color: var(--text);
          cursor: pointer;
        }

        .share-btn:hover:not(:disabled) {
          border-color: var(--cyan);
        }

        .share-btn:disabled {
          cursor: not-allowed;
          opacity: 0.7;
        }

        .share-bar {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px 12px;
          width: 100%;
          max-width: 1440px;
          margin: 12px auto 0;
          font-size: 12px;
          overflow-wrap: anywhere;
        }

        .share-bar p {
          margin: 0;
        }

        .share-bar p:empty {
          position: absolute;
        }

        .share-link {
          flex: 1 1 260px;
          background: var(--panel);
          border: 1px solid var(--panel-border);
          border-radius: 6px;
          padding: 4px 8px;
          color: var(--text);
          font-family: inherit;
        }

        .run-caret {
          color: var(--green);
          font-weight: 600;
        }

        .run-cmd {
          color: var(--cyan);
        }

        .cancel-caret {
          color: var(--red);
          font-weight: 600;
        }

        .term-window-input {
          flex: 0 0 var(--stdin-h);
        }

        .term-window-input .stdin-area {
          flex: 1;
          width: 100%;
          resize: none;
          border: none;
          background: var(--panel);
          color: var(--text);
          font-family: inherit;
          font-size: 13px;
          padding: 10px 12px;
          outline: none;
        }

        .stdin-area::placeholder {
          color: #3d444d;
        }

        .golab-output {
          min-height: 0;
        }

        .output-body {
          flex: 1;
          min-height: 0;
          padding: 14px;
          overflow: auto;
        }

        .output-empty {
          font-size: 13px;
          color: var(--muted);
        }

        .output-empty-running {
          color: var(--amber);
        }

        .output-stdout {
          white-space: pre-wrap;
          word-break: break-word;
          font-size: 13px;
          line-height: 1.55;
          color: var(--text);
          margin: 0 0 12px;
        }

        .output-stderr {
          white-space: pre-wrap;
          word-break: break-word;
          font-size: 13px;
          line-height: 1.55;
          color: var(--red);
          margin: 0;
        }

        .output-truncated {
          margin: 6px 0 12px;
          font-size: 11.5px;
          color: var(--amber);
        }

        .output-status {
          flex: 0 0 auto;
          display: flex;
          flex-wrap: wrap;
          gap: 14px 20px;
          padding: 8px 14px;
          border-top: 1px solid var(--panel-border);
          background: #11161d;
          font-size: 11.5px;
          color: var(--muted);
        }

        .ok-text {
          color: var(--green);
        }

        .err-text {
          color: var(--red);
        }

        .status-pill {
          margin-left: auto;
          font-size: 10.5px;
          padding: 2px 8px;
          border-radius: 100px;
          border: 1px solid var(--panel-border);
        }

        .status-pill.idle,
        .status-pill.cancelled {
          color: var(--muted);
        }
        .status-pill.running {
          color: var(--amber);
          border-color: var(--amber);
        }
        .status-pill.ok {
          color: var(--green);
          border-color: var(--green);
        }
        .status-pill.error,
        .status-pill.connection-error {
          color: var(--red);
          border-color: var(--red);
        }

        @media (max-width: 1023px) {
          html,
          body {
            overflow: auto;
          }
          .golab-root {
            height: auto;
            overflow: visible;
          }
          .editor-window .editor-wrap {
            min-height: 320px;
          }
        }

        /* Room for a tab next to the cancel and the run button. */
        @media (max-width: 480px) {
          .editor-window .term-dots {
            display: none;
          }
        }

        a:focus-visible,
        button:focus-visible,
        input:focus-visible,
        textarea:focus-visible {
          outline: 2px solid var(--cyan);
          outline-offset: 2px;
        }
      `}</style>
    </main>
  );
}

function StatusPill({ state }: { state: RunState }) {
  const labels: Record<RunState, string> = {
    idle: "idle",
    running: "running",
    ok: "exit 0",
    error: "failed",
    cancelled: "cancelled",
    "connection-error": "no runner",
  };
  const announcements: Record<RunState, string> = {
    idle: "Ready to run",
    running: "Running Go program",
    ok: "Program completed successfully",
    error: "Program failed",
    cancelled: "Run cancelled",
    "connection-error": "Could not reach the GoLab runner",
  };

  return (
    <span className={`status-pill ${state}`} role="status" aria-atomic="true">
      <span aria-hidden="true">{labels[state]}</span>
      <span className="sr-only">{announcements[state]}</span>
    </span>
  );
}