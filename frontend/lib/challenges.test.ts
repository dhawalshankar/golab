import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { parsePrompt, readChallenges } from "./challenges.ts";

const fields = {
  title: "Count the birds",
  topic: "maps",
  difficulty: "easy",
  goal: "Count things with a map.",
  examples: [{ input: "owl\n", output: "owl: 1\n", note: "Just one." }],
  author: "Asha",
  license: "MIT",
};

// null leaves the file out.
type Files = Record<string, string | null>;

const files: Files = {
  "challenge.json": JSON.stringify(fields),
  "prompt.md": "Count them.\n",
  "starter.go": "package main\n\nfunc main() {}\n",
};

const withFields = (changes: object): Files => ({
  "challenge.json": JSON.stringify({ ...fields, ...changes }),
});
const withExample = (example: unknown) => withFields({ examples: [example] });

const root = mkdtempSync(join(tmpdir(), "golab-challenges-"));
after(() => rmSync(root, { recursive: true }));

function writeContent(challenges: Record<string, Files>) {
  const dir = mkdtempSync(join(root, "content-"));

  for (const [slug, changes] of Object.entries(challenges)) {
    mkdirSync(join(dir, slug));
    for (const [file, text] of Object.entries({ ...files, ...changes })) {
      if (text !== null) writeFileSync(join(dir, slug, file), text);
    }
  }
  return dir;
}

function problemsOf(challenges: Record<string, Files>) {
  try {
    readChallenges(writeContent(challenges));
  } catch (err) {
    return (err as Error).message.split("\n").slice(1);
  }
  return [];
}

test("the challenges in this repo are valid", () => {
  assert.ok(readChallenges().length > 0);
});

test("reads a challenge", () => {
  assert.deepEqual(readChallenges(writeContent({ "count-the-birds-2": {} })), [
    {
      slug: "count-the-birds-2",
      ...fields,
      prompt: files["prompt.md"],
      starter: files["starter.go"],
    },
  ]);
});

test("sorts by difficulty, then by title", () => {
  const dir = writeContent({
    a: withFields({ title: "Zebras", difficulty: "hard" }),
    b: withFields({ title: "Yaks", difficulty: "easy" }),
    c: withFields({ title: "Owls", difficulty: "medium" }),
    d: withFields({ title: "Ants", difficulty: "easy" }),
  });

  assert.deepEqual(
    readChallenges(dir).map(({ slug }) => slug),
    ["d", "b", "c", "a"],
  );
});

test("reads files with CRLF line ends", () => {
  const [challenge] = readChallenges(
    writeContent({
      birds: {
        "prompt.md": "One.\r\n\r\nTwo.\r\n",
        "starter.go": "package main\r\n",
      },
    }),
  );

  assert.equal(challenge.prompt, "One.\n\nTwo.\n");
  assert.equal(challenge.starter, "package main\n");
});

test("ignores files next to the folders", () => {
  const dir = writeContent({ birds: {} });
  writeFileSync(join(dir, "README.md"), "How to add one.\n");

  assert.equal(readChallenges(dir).length, 1);
});

const limit = 10 * 1024;
const code = "package main\n//";

test("allows code and input of exactly 10 KB", () => {
  assert.deepEqual(
    problemsOf({
      birds: {
        ...withExample({ input: "x".repeat(limit), output: "x" }),
        "starter.go": code.padEnd(limit, "x"),
      },
    }),
    [],
  );
});

const mistakes: [name: string, changes: Files, problem: string][] = [
  ...["title", "topic", "difficulty", "goal", "examples", "author", "license"].map(
    (field): [string, Files, string] => [
      `no ${field}`,
      withFields({ [field]: undefined }),
      `challenge.json: ${field} is missing`,
    ],
  ),
  ["an unknown field", withFields({ level: 1 }), "challenge.json: level is not a known field"],
  ["a number as title", withFields({ title: 5 }), "challenge.json: title must be text"],
  ["null as goal", withFields({ goal: null }), "challenge.json: goal must be text"],
  ["an empty topic", withFields({ topic: "" }), "challenge.json: topic is empty"],
  ["only spaces as author", withFields({ author: " " }), "challenge.json: author is empty"],
  [
    "an unknown difficulty",
    withFields({ difficulty: "Easy" }),
    "challenge.json: difficulty must be easy, medium or hard",
  ],
  ["examples as text", withFields({ examples: "owl" }), "challenge.json: examples must be a list"],
  [
    "no example",
    withFields({ examples: [] }),
    "challenge.json: examples needs at least one example",
  ],
  ["text as an example", withExample("owl"), "challenge.json: examples[0] must be an object"],
  [
    "an example without output",
    withExample({ input: "owl" }),
    "challenge.json: examples[0].output is missing",
  ],
  [
    "a number as input",
    withExample({ input: 5, output: "5" }),
    "challenge.json: examples[0].input must be text",
  ],
  [
    "an empty note",
    withExample({ input: "owl", output: "1", note: "" }),
    "challenge.json: examples[0].note is empty",
  ],
  [
    "an unknown field in an example",
    withExample({ input: "owl", output: "1", hint: "?" }),
    "challenge.json: examples[0].hint is not a known field",
  ],
  [
    "too much input, counted in bytes",
    withExample({ input: "ü".repeat(limit / 2) + "x", output: "x" }),
    "challenge.json: examples[0].input has 10241 bytes, the runner takes 10240 at most",
  ],
  ["a list as challenge.json", { "challenge.json": "[]" }, "challenge.json: must be an object"],
  ["no challenge.json", { "challenge.json": null }, "challenge.json: the file is missing"],
  ["an empty challenge.json", { "challenge.json": "" }, "challenge.json: the file is empty"],
  ["no prompt.md", { "prompt.md": null }, "prompt.md: the file is missing"],
  ["an empty prompt.md", { "prompt.md": "\n" }, "prompt.md: the file is empty"],
  ["no starter.go", { "starter.go": null }, "starter.go: the file is missing"],
  ["an empty starter.go", { "starter.go": "" }, "starter.go: the file is empty"],
  [
    "a starter in another package",
    { "starter.go": "package mainly\n\nfunc main() {}\n" },
    "starter.go: must have package main",
  ],
  [
    "too much code",
    { "starter.go": code.padEnd(limit + 1, "x") },
    "starter.go: the code has 10241 bytes, the runner takes 10240 at most",
  ],
];

for (const [name, changes, problem] of mistakes) {
  test(`reports ${name}`, () => {
    assert.deepEqual(problemsOf({ birds: changes }), [`birds/${problem}`]);
  });
}

test("reports broken JSON with the reason", () => {
  const [problem, ...others] = problemsOf({
    birds: { "challenge.json": '{ "title": }' },
  });

  assert.match(problem, /^birds\/challenge\.json: not valid JSON, .*\}/);
  assert.deepEqual(others, []);
});

for (const slug of ["Birds", "two birds", "birds_2", "vögel"]) {
  test(`reports the folder name ${slug}`, () => {
    assert.deepEqual(problemsOf({ [slug]: {} }), [
      `${slug}: the folder name can only have a-z, 0-9 and -`,
    ]);
  });
}

test("reports a title that is used twice", () => {
  assert.deepEqual(
    problemsOf({ birds: {}, more: withFields({ title: "Count The Birds" }) }),
    ["more/challenge.json: title is already used by birds"],
  );
});

test("reports all mistakes in all challenges at once", () => {
  const dir = writeContent({
    birds: {
      ...withFields({
        difficulty: "simple",
        goal: undefined,
        examples: [{ input: "owl" }, { output: "1", input: "" }],
      }),
      "starter.go": "package birds\n",
    },
    fish_2: { ...withFields({ title: "Fish", tags: [] }), "prompt.md": null },
  });

  assert.throws(() => readChallenges(dir), {
    message: [
      "problems in content/challenges: 8",
      "birds/starter.go: must have package main",
      "birds/challenge.json: difficulty must be easy, medium or hard",
      "birds/challenge.json: goal is missing",
      "birds/challenge.json: examples[0].output is missing",
      "birds/challenge.json: examples[1].input is empty",
      "fish_2: the folder name can only have a-z, 0-9 and -",
      "fish_2/prompt.md: the file is missing",
      "fish_2/challenge.json: tags is not a known field",
    ].join("\n"),
  });
});

test("splits a prompt into paragraphs and lists", () => {
  const prompt = `
A paragraph that goes on
in the next line.

Then a list:
- one with \`code\`
- two, which
  is longer

<b>The end</b>
`;

  assert.deepEqual(parsePrompt(prompt), [
    { type: "paragraph", text: "A paragraph that goes on in the next line." },
    { type: "paragraph", text: "Then a list:" },
    { type: "list", items: ["one with `code`", "two, which is longer"] },
    { type: "paragraph", text: "<b>The end</b>" },
  ]);
});
