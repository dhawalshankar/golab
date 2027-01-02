import assert from "node:assert/strict";
import { test } from "node:test";

import { selectExample } from "./challenge-example.ts";

const examples = [{ input: "first\n" }, { input: "second\n\n" }];

test("an ordinary challenge link loads the first example", () => {
  assert.deepEqual(selectExample(examples, null), { input: "first\n", warning: undefined });
});

test("an explicit example link loads the matching input unchanged", () => {
  assert.deepEqual(selectExample(examples, "2"), { input: "second\n\n", warning: undefined });
  assert.equal(selectExample(examples, "1").input, "first\n");
});

for (const selection of ["", "0", "-1", "3", "1.5", "2e0", "abc", "9007199254740992"]) {
  test(`invalid selection ${JSON.stringify(selection)} falls back with a warning`, () => {
    const result = selectExample(examples, selection);
    assert.equal(result.input, "first\n");
    assert.ok(result.warning);
  });
}

test("a malformed empty example list fails explicitly", () => {
  assert.throws(() => selectExample([], null), /no examples/);
});
