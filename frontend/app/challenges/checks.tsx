import type { Check, VisibleExample } from "@/lib/check-examples";

import styles from "./challenges.module.css";

type Props = {
  examples: VisibleExample[];
  checks: Check[] | null;
  /** The program was changed after the check. */
  outdated: boolean;
  disabled: boolean;
  onCheck: () => void;
};

const LABELS: Record<Check["status"], string> = {
  waiting: "waiting",
  running: "running…",
  passed: "passed",
  failed: "failed",
  unchecked: "could not check",
};

/** Runs the program on the public examples of the open challenge. */
export default function Checks({
  examples,
  checks,
  outdated,
  disabled,
  onCheck,
}: Props) {
  return (
    <section className={styles.checks} aria-label="Visible examples">
      <div className={styles.checksHead}>
        <button
          type="button"
          className="share-btn"
          onClick={onCheck}
          disabled={disabled}
        >
          check examples
        </button>
        <p role="status">
          {checks
            ? summary(checks)
            : `runs your program on the ${examples.length === 1 ? "example" : `${examples.length} examples`} of the task`}
          {outdated && " (before your last change)"}
        </p>
        <p className={styles.checksNote}>
          only the public examples, so passing them doesn&apos;t prove the
          solution is right
        </p>
      </div>

      {checks && (
        <ol>
          {checks.map((check, i) => (
            <li key={i}>
              example {i + 1}:{" "}
              <b className={styles[check.status]}>{LABELS[check.status]}</b>
              {"reason" in check && `, ${check.reason}`}
              {check.status === "failed" && (
                <details>
                  <summary>compare the output</summary>
                  <div className={styles.example}>
                    <Output title="expected" text={examples[i].output} />
                    <Output title="your stdout" text={check.stdout} />
                    {check.stderr && (
                      <Output title="your stderr" text={check.stderr} />
                    )}
                  </div>
                </details>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Output({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <h3>{title}</h3>
      <pre>{text || "(nothing)"}</pre>
    </div>
  );
}

function summary(checks: Check[]) {
  const count = (status: Check["status"]) =>
    checks.filter((check) => check.status === status).length;

  const running = checks.findIndex(({ status }) => status === "running");
  if (running >= 0) return `checking example ${running + 1} of ${checks.length}…`;

  const unchecked = count("unchecked");
  return (
    `${count("passed")} of ${checks.length} visible examples passed` +
    (unchecked ? `, ${unchecked} could not be checked` : "")
  );
}
