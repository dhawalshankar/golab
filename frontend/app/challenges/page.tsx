import type { Metadata } from "next";

import { readChallenges } from "@/lib/challenges";

import Catalog from "./catalog";
import styles from "./challenges.module.css";
import Shell from "./shell";

export const metadata: Metadata = {
  title: "Go challenges",
  description:
    "Small tasks to practice Go, by topic and difficulty. Each one opens in the playground.",
};

export default function Challenges() {
  // Only what the list shows, so the prompts and the code stay out of the page.
  const challenges = readChallenges().map(
    ({ slug, title, topic, difficulty, goal }) => ({
      slug,
      title,
      topic,
      difficulty,
      goal,
    }),
  );

  return (
    <Shell>
      <h1>Go challenges</h1>
      <p className={styles.intro}>
        Small tasks to practice Go, each one about a single thing. Pick one, read
        it, and solve it in the playground.
      </p>
      <Catalog challenges={challenges} />
    </Shell>
  );
}
