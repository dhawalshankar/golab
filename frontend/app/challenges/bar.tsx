"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useEffectEvent, useState } from "react";

import { selectExample } from "@/lib/challenge-example";

import styles from "./challenges.module.css";

type Props = { onLoad: (starter: string, input: string) => void };

type Result =
  | { slug: string; selection: string | null; title: string; goal: string; warning?: string; problem?: undefined }
  | { slug: string; selection: string | null; problem: string };

/** The line above the editor for /?challenge=<slug>. It also loads the challenge. */
export default function ChallengeBar(props: Props) {
  // The playground is a static page, only the browser knows its address.
  return (
    <Suspense>
      <Bar {...props} />
    </Suspense>
  );
}

function Bar({ onLoad }: Props) {
  const params = useSearchParams();
  const slug = params.get("challenge");
  const selection = params.get("example");
  const [result, setResult] = useState<Result>();
  const load = useEffectEvent(onLoad);

  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();

    async function loadChallenge(slug: string) {
      try {
        const response = await fetch(
          `/challenges/${encodeURIComponent(slug)}/starter.json`,
          { signal: controller.signal },
        );
        if (response.status === 404) {
          if (controller.signal.aborted) return;
          setResult({ slug, selection, problem: "there is no challenge with this name." });
          return;
        }
        if (!response.ok) throw new Error(`status ${response.status}`);

        const { title, goal, starter, examples } = await response.json();
        if (controller.signal.aborted) return;
        const { input, warning } = selectExample(examples, selection);
        load(starter, input);
        setResult({ slug, selection, title, goal, warning });
      } catch (err) {
        if (controller.signal.aborted) return;

        console.error(err);
        setResult({
          slug,
          selection,
          problem: "could not load the challenge. reload the page to try again.",
        });
      }
    }

    loadChallenge(slug);
    return () => controller.abort();
  }, [slug, selection]);

  if (!slug) return null;

  return (
    <div className={styles.bar} role="status">
      {result?.slug !== slug || result.selection !== selection ? (
        "loading the challenge…"
      ) : result.problem !== undefined ? (
        <>
          <span className={styles.problem}>{result.problem}</span>
          <Link href="/challenges">all challenges</Link>
        </>
      ) : (
        <>
          <b>{result.title}</b>
          <span>{result.goal}</span>
          {result.warning && <span className={styles.problem}>{result.warning}</span>}
          {/* A new tab, because leaving the playground loses the code. */}
          <Link href={`/challenges/${slug}`} target="_blank">
            read the task
          </Link>
        </>
      )}
    </div>
  );
}
