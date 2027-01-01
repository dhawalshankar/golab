import { useMemo, useSyncExternalStore } from "react";

// Same limit the runner applies to code and stdin on /run.
export const MAX_BYTES = 10 * 1024;

const tooBig = (value: string) => new TextEncoder().encode(value).length > MAX_BYTES;

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

// Reads #code=...&input=... from the URL. The fragment is never sent to the server.
export function useSharedCode() {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );

  return useMemo(() => {
    const params = new URLSearchParams(hash.slice(1));
    const code = params.get("code");
    const input = params.get("input") ?? "";

    if (code === null) return { code: null, input: null, rejected: false };
    if (tooBig(code.trim()) || tooBig(input)) {
      return { code: null, input: null, rejected: true };
    }
    return { code, input, rejected: false };
  }, [hash]);
}
