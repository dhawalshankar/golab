import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The format is described in content/challenges/README.md.
const CONTENT = join(process.cwd(), "content", "challenges");

// The runner takes no more, see maxCodeSize and maxInputSize in backend/main.go.
const MAX_BYTES = 10 * 1024;

const DIFFICULTIES = ["easy", "medium", "hard"] as const;
const FIELDS = [
  "title",
  "topic",
  "difficulty",
  "goal",
  "examples",
  "author",
  "license",
];
const EXAMPLE_FIELDS = ["input", "output", "note"];

export type Example = { input: string; output: string; note?: string };

export type Challenge = {
  slug: string;
  title: string;
  topic: string;
  difficulty: (typeof DIFFICULTIES)[number];
  goal: string;
  examples: Example[];
  author: string;
  license: string;
  prompt: string;
  starter: string;
};

type Report = (problem: string) => void;
type Fields = Record<string, unknown>;

/**
 * Reads every challenge, easy ones first. Throws one error that lists all
 * problems in all of them, so nobody has to fix them one build at a time.
 */
export function readChallenges(dir = CONTENT): Challenge[] {
  const challenges: Challenge[] = [];
  const problems: string[] = [];
  const titles = new Map<string, string>();

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;

    const slug = entry.name;
    if (!/^[a-z0-9-]+$/.test(slug)) {
      problems.push(`${slug}: the folder name can only have a-z, 0-9 and -`);
    }

    const read = (file: string) => {
      const report = (problem: string) =>
        problems.push(`${slug}/${file}: ${problem}`);
      return { text: readText(join(dir, slug, file), report), report };
    };

    const details = read("challenge.json");
    const prompt = read("prompt.md");
    const starter = read("starter.go");

    if (starter.text && !/^package main\b/m.test(starter.text)) {
      starter.report("must have package main");
    }
    checkSize(starter.text, "the code", starter.report);

    const fields = details.text && parseFields(details.text, details.report);
    if (!fields) continue;

    const title = fields.title.toLowerCase();
    if (title && titles.has(title)) {
      details.report(`title is already used by ${titles.get(title)}`);
    }
    titles.set(title, slug);

    challenges.push({
      slug,
      ...fields,
      prompt: prompt.text,
      starter: starter.text,
    });
  }

  if (problems.length > 0) {
    throw new Error(
      `problems in content/challenges: ${problems.length}\n${problems.join("\n")}`,
    );
  }

  return challenges.sort(
    (a, b) =>
      DIFFICULTIES.indexOf(a.difficulty) - DIFFICULTIES.indexOf(b.difficulty) ||
      a.title.localeCompare(b.title, "en"),
  );
}

export function getChallenge(slug: string): Challenge | undefined {
  return readChallenges().find((challenge) => challenge.slug === slug);
}

function readText(path: string, report: Report): string {
  let text: string;
  try {
    // Git on Windows may have checked the file out with CRLF.
    text = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    report("the file is missing");
    return "";
  }

  if (text.trim() === "") report("the file is empty");
  return text;
}

// A wrong value is reported and replaced, so that the rest is checked as well.
// Nobody gets to see the replacement, readChallenges throws in the end.
function parseFields(json: string, report: Report) {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (err) {
    report(`not valid JSON, ${(err as Error).message}`);
    return null;
  }
  if (!isObject(data)) {
    report("must be an object");
    return null;
  }

  checkUnknown(data, FIELDS, "", report);

  const difficulty = DIFFICULTIES.find((known) => known === data.difficulty);
  if (!difficulty) {
    report(
      data.difficulty === undefined
        ? "difficulty is missing"
        : "difficulty must be easy, medium or hard",
    );
  }

  return {
    title: getText(data, "title", "", report),
    topic: getText(data, "topic", "", report),
    difficulty: difficulty ?? "easy",
    goal: getText(data, "goal", "", report),
    examples: parseExamples(data.examples, report),
    author: getText(data, "author", "", report),
    license: getText(data, "license", "", report),
  };
}

function parseExamples(value: unknown, report: Report): Example[] {
  if (value === undefined) {
    report("examples is missing");
    return [];
  }
  if (!Array.isArray(value)) {
    report("examples must be a list");
    return [];
  }
  if (value.length === 0) report("examples needs at least one example");

  return value.map((example: unknown, i) => {
    const at = `examples[${i}]`;
    if (!isObject(example)) {
      report(`${at} must be an object`);
      return { input: "", output: "" };
    }

    checkUnknown(example, EXAMPLE_FIELDS, `${at}.`, report);

    const input = getText(example, "input", `${at}.`, report);
    checkSize(input, `${at}.input`, report);

    return {
      input,
      output: getText(example, "output", `${at}.`, report),
      ...("note" in example && {
        note: getText(example, "note", `${at}.`, report),
      }),
    };
  });
}

function getText(data: Fields, field: string, at: string, report: Report) {
  const value = data[field];

  if (typeof value === "string") {
    if (value.trim() === "") report(`${at}${field} is empty`);
    return value;
  }

  report(`${at}${field} ${value === undefined ? "is missing" : "must be text"}`);
  return "";
}

function checkUnknown(data: Fields, known: string[], at: string, report: Report) {
  for (const field of Object.keys(data)) {
    if (!known.includes(field)) report(`${at}${field} is not a known field`);
  }
}

function checkSize(text: string, what: string, report: Report) {
  const bytes = Buffer.byteLength(text);
  if (bytes > MAX_BYTES) {
    report(`${what} has ${bytes} bytes, the runner takes ${MAX_BYTES} at most`);
  }
}

function isObject(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type PromptBlock =
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[] };

/** Splits a prompt into paragraphs and "- " lists. A line can go on in the next one. */
export function parsePrompt(prompt: string): PromptBlock[] {
  const blocks: PromptBlock[] = [];
  let block: PromptBlock | undefined;

  for (const untrimmed of prompt.split("\n")) {
    const line = untrimmed.trim();

    if (line === "") {
      block = undefined;
    } else if (line.startsWith("- ")) {
      if (block?.type !== "list") {
        block = { type: "list", items: [] };
        blocks.push(block);
      }
      block.items.push(line.slice(2).trim());
    } else if (block?.type === "list") {
      block.items[block.items.length - 1] += ` ${line}`;
    } else if (block) {
      block.text += ` ${line}`;
    } else {
      block = { type: "paragraph", text: line };
      blocks.push(block);
    }
  }

  return blocks;
}
