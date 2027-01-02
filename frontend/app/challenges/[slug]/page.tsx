import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { getChallenge, parsePrompt, readChallenges } from "@/lib/challenges";

import styles from "../challenges.module.css";
import Shell from "../shell";

type Props = PageProps<"/challenges/[slug]">;

// Every page is built in advance, so any other slug is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return readChallenges().map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { title, goal } = getChallenge((await params).slug) ?? notFound();
  return { title, description: goal };
}

export default async function ChallengePage({ params }: Props) {
  const challenge = getChallenge((await params).slug) ?? notFound();

  return (
    <Shell>
      <Link className={styles.back} href="/challenges">
        ← all challenges
      </Link>
      <article className={styles.challenge}>
        <h1>{challenge.title}</h1>
        <div className={styles.tags}>
          <span>{challenge.topic}</span>
          <span className={styles[challenge.difficulty]}>
            {challenge.difficulty}
          </span>
        </div>
        <p className={styles.goal}>{challenge.goal}</p>

        <div className={styles.prompt}>
          <Prompt text={challenge.prompt} />
        </div>

        {challenge.examples.map(({ input, output, note }, i) => (
          <section key={i}>
            <h2>Example {i + 1}</h2>
            <div className={styles.example}>
              <div>
                <h3>input</h3>
                <pre>{input}</pre>
              </div>
              <div>
                <h3>output</h3>
                <pre>{output}</pre>
              </div>
            </div>
            {note && (
              <p className={styles.note}>
                <Text text={note} />
              </p>
            )}
            <Link
              className={styles.exampleLink}
              href={`/?challenge=${challenge.slug}&example=${i + 1}`}
              aria-label={`Open example ${i + 1} in the playground`}
            >
              Open this example in the playground
            </Link>
          </section>
        ))}

        <footer className={styles.footer}>
          <Link className={styles.open} href={`/?challenge=${challenge.slug}`}>
            open in the playground
          </Link>
          <p>
            by {challenge.author}, license: {challenge.license}
          </p>
        </footer>
      </article>
    </Shell>
  );
}

function Prompt({ text }: { text: string }) {
  return parsePrompt(text).map((block, i) =>
    block.type === "list" ? (
      <ul key={i}>
        {block.items.map((item, j) => (
          <li key={j}>
            <Text text={item} />
          </li>
        ))}
      </ul>
    ) : (
      <p key={i}>
        <Text text={block.text} />
      </p>
    ),
  );
}

/** Text with `code` in it. */
function Text({ text }: { text: string }) {
  return text
    .split(/`([^`]+)`/)
    .map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part));
}
