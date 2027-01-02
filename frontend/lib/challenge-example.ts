/** Example links use one-based numbers, matching the challenge page headings. */
export function selectExample(examples: readonly { input: string }[], selection: string | null) {
  if (examples.length === 0) throw new Error("challenge has no examples");
  const number = selection === null ? 1 : Number(selection);
  const valid = selection === null || (
    /^[1-9]\d*$/.test(selection) && Number.isSafeInteger(number) && number <= examples.length
  );
  return {
    input: examples[(valid ? number : 1) - 1].input,
    warning: valid ? undefined : "example not found. showing example 1 instead.",
  };
}
