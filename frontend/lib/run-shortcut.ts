export type RunShortcutEvent = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
  repeat?: boolean;
};

/**
 * Returns true when a keydown event represents Ctrl+Enter or Cmd+Enter and
 * the run action is currently enabled without an active IME composition.
 */
export function shouldHandleRunShortcut(
  event: RunShortcutEvent,
  disabled: boolean,
): boolean {
  if (disabled || event.repeat) {
    return false;
  }
  if (event.isComposing || event.keyCode === 229) {
    return false;
  }
  if (event.key !== "Enter") {
    return false;
  }
  if (event.altKey || event.shiftKey) {
    return false;
  }
  return event.ctrlKey || event.metaKey;
}
