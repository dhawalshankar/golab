import assert from "node:assert/strict";
import test from "node:test";
import { shouldHandleRunShortcut } from "./run-shortcut.ts";

const baseEvent = {
  key: "Enter",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  repeat: false,
};

test("handles Ctrl+Enter and Cmd+Enter when enabled", () => {
  assert.equal(
    shouldHandleRunShortcut({ ...baseEvent, ctrlKey: true }, false),
    true,
  );
  assert.equal(
    shouldHandleRunShortcut({ ...baseEvent, metaKey: true }, false),
    true,
  );
});

test("ignores shortcut when disabled, repeating, or composing", () => {
  assert.equal(
    shouldHandleRunShortcut({ ...baseEvent, ctrlKey: true }, true),
    false,
  );
  assert.equal(
    shouldHandleRunShortcut(
      { ...baseEvent, ctrlKey: true, repeat: true },
      false,
    ),
    false,
  );
  assert.equal(
    shouldHandleRunShortcut(
      { ...baseEvent, metaKey: true, isComposing: true },
      false,
    ),
    false,
  );
  assert.equal(
    shouldHandleRunShortcut(
      { ...baseEvent, ctrlKey: true, keyCode: 229 },
      false,
    ),
    false,
  );
});

test("ignores plain Enter and extra modifiers", () => {
  assert.equal(shouldHandleRunShortcut(baseEvent, false), false);
  assert.equal(
    shouldHandleRunShortcut(
      { ...baseEvent, ctrlKey: true, shiftKey: true },
      false,
    ),
    false,
  );
  assert.equal(
    shouldHandleRunShortcut(
      { ...baseEvent, metaKey: true, altKey: true },
      false,
    ),
    false,
  );
  assert.equal(
    shouldHandleRunShortcut(
      { ...baseEvent, key: "r", ctrlKey: true },
      false,
    ),
    false,
  );
});
