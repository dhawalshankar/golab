"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import type { Challenge } from "@/lib/challenges";

import styles from "./challenges.module.css";

type Props = {
  challenges: Pick<
    Challenge,
    "slug" | "title" | "topic" | "difficulty" | "goal"
  >[];
};

export default function Catalog(props: Props) {
  // The filter is in the address, which only the browser knows. The built page
  // has the whole list, so there is something to read before the script runs.
  return (
    <Suspense fallback={<List {...props} topic="" difficulty="" disabled />}>
      <FilteredList {...props} />
    </Suspense>
  );
}

function FilteredList(props: Props) {
  const params = useSearchParams();

  return (
    <List
      {...props}
      topic={params.get("topic") ?? ""}
      difficulty={params.get("difficulty") ?? ""}
    />
  );
}

function List({
  challenges,
  topic,
  difficulty,
  disabled,
}: Props & { topic: string; difficulty: string; disabled?: boolean }) {
  const shown = challenges.filter(
    (challenge) =>
      (!topic || challenge.topic === topic) &&
      (!difficulty || challenge.difficulty === difficulty),
  );

  return (
    <>
      <div className={styles.filters}>
        <Filter
          name="topic"
          value={topic}
          options={challenges.map((challenge) => challenge.topic).sort()}
          disabled={disabled}
        />
        <Filter
          name="difficulty"
          value={difficulty}
          options={challenges.map((challenge) => challenge.difficulty)}
          disabled={disabled}
        />
        <p role="status">
          {shown.length} of {challenges.length} challenges
        </p>
      </div>

      {shown.length > 0 ? (
        <ul className={styles.list}>
          {shown.map((challenge) => (
            <li key={challenge.slug} className={styles.card}>
              <h2>
                <Link href={`/challenges/${challenge.slug}`}>
                  {challenge.title}
                </Link>
              </h2>
              <p>{challenge.goal}</p>
              <div className={styles.tags}>
                <span>{challenge.topic}</span>
                <span className={styles[challenge.difficulty]}>
                  {challenge.difficulty}
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className={styles.empty}>
          <p>there is no challenge like this yet.</p>
          <Link className={styles.link} href="/challenges">
            show all challenges
          </Link>
        </div>
      )}
    </>
  );
}

function Filter({
  name,
  value,
  options,
  disabled,
}: {
  name: string;
  value: string;
  options: string[];
  disabled?: boolean;
}) {
  // The address can have a value that no challenge has. The select shows it too.
  const values = new Set(value ? [...options, value] : options);

  return (
    <label>
      {name}
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => setFilter(name, e.target.value)}
      >
        <option value="">all</option>
        {[...values].map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}

function setFilter(name: string, value: string) {
  const params = new URLSearchParams(window.location.search);
  if (value) params.set(name, value);
  else params.delete(name);

  // Not pushState: with the arrow keys a select changes at every step, and
  // going back should leave the list.
  const query = params.toString();
  window.history.replaceState(null, "", query ? `?${query}` : "/challenges");
}
