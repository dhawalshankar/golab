import type { Metadata } from "next";
import Link from "next/link";

import styles from "./challenges/challenges.module.css";
import Shell from "./challenges/shell";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <Shell>
      <h1>There is nothing here</h1>
      <p className={styles.intro}>
        The address may have a typo, or the challenge was renamed or removed.
      </p>
      <Link className={styles.link} href="/challenges">
        show all challenges
      </Link>
    </Shell>
  );
}
