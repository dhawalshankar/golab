"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useEffectEvent, useState } from "react";

import type { VisibleExample } from "@/lib/check-examples";

import styles from "./challenges.module.css";

type Props = {
  onLoad: (starter: string, examples: VisibleExample[]) => void;
};

type Result =
  | { slug: string; title: string; goal: string; problem?: undefined }
  | { slug: string; problem: string };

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
  const slug = useSearchParams().get("challenge");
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
          setResult({ slug, problem: "there is no challenge with this name." });
          return;
        }
        if (!response.ok) throw new Error(`status ${response.status}`);

        const { title, goal, starter, examples } = await response.json();
        load(starter, examples);
        setResult({ slug, title, goal });
      } catch (err) {
        if (controller.signal.aborted) return;

        console.error(err);
        setResult({
          slug,
          problem: "could not load the challenge. reload the page to try again.",
        });
      }
    }

    loadChallenge(slug);
    return () => controller.abort();
  }, [slug]);

  if (!slug) return null;

  return (
    <div className={styles.bar} role="status">
      {result?.slug !== slug ? (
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
          {/* A new tab, because leaving the playground loses the code. */}
          <Link href={`/challenges/${slug}`} target="_blank">
            read the task
          </Link>
        </>
      )}
    </div>
  );
}
