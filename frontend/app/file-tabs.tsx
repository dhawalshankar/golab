import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { flushSync } from "react-dom";

const MAX_FILES = 10;
const MAX_NAME_LENGTH = 64;

type FileTabsProps = {
  files: { id: number; name: string }[];
  openId: number;
  onOpen: (id: number) => void;
  onAdd: (name: string, startTyping: boolean) => void;
  onRename: (name: string) => void;
  onDelete: () => void;
};

export const tabId = (id: number) => `file-tab-${id}`;

// The same rules as in backend/files.go.
function nameProblem(name: string, otherNames: string[]) {
  if (!name.endsWith(".go")) return "the name has to end with .go";
  if (/[^A-Za-z0-9_.-]/.test(name)) {
    return "only letters, digits, _, - and . can be in the name";
  }
  if (!/^[A-Za-z0-9]/.test(name)) {
    return "the name has to start with a letter or a digit";
  }
  if (name.endsWith("_test.go")) return "go leaves _test.go files out of a run";
  if (name.length > MAX_NAME_LENGTH) {
    return `${MAX_NAME_LENGTH} characters at most`;
  }

  const same = otherNames.find(
    (other) => other.toLowerCase() === name.toLowerCase(),
  );
  return same ? `there is already a ${same}` : null;
}

// Moves only the tabs. scrollIntoView could move the page as well.
function scrollToTab(id: number) {
  const slot = document.getElementById(tabId(id))?.parentElement;
  const list = slot?.parentElement;
  if (!slot || !list) return;

  const end = slot.offsetLeft + slot.offsetWidth - list.clientWidth;
  list.scrollLeft = Math.min(Math.max(list.scrollLeft, end), slot.offsetLeft);
}

// One tab per file. Rename and delete are for the one that is open.
export default function FileTabs({
  files,
  openId,
  onOpen,
  onAdd,
  onRename,
  onDelete,
}: FileTabsProps) {
  const [naming, setNaming] = useState<"new" | "open" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const at = files.findIndex((file) => file.id === openId);
  const openName = files[at].name;
  const isFull = files.length >= MAX_FILES;

  useEffect(() => scrollToTab(openId), [openId, openName, naming]);

  function openAndFocus(id: number) {
    onOpen(id);
    document.getElementById(tabId(id))?.focus();
    // It may be open already, and out of sight.
    scrollToTab(id);
  }

  function moveByKey(event: KeyboardEvent) {
    // Arrow keys in the inline text editor move its caret, not the active tab.
    if (!(event.target instanceof HTMLButtonElement) || event.target.getAttribute("role") !== "tab") return;
    const last = files.length - 1;
    const keys: Record<string, number | undefined> = {
      ArrowLeft: at === 0 ? last : at - 1,
      ArrowRight: at === last ? 0 : at + 1,
      Home: 0,
      End: last,
    };
    const next = keys[event.key];

    // Alt and an arrow key go back and forward in the browser.
    if (next === undefined || event.altKey || event.metaKey) return;

    event.preventDefault();
    openAndFocus(files[next].id);
  }

  function deleteOpenFile() {
    if (!window.confirm(`Delete ${openName}? You can't undo this.`)) return;

    onDelete();
    openAndFocus((files[at + 1] ?? files[at - 1]).id);
  }

  function finishNaming(name: string | null, byKey: boolean) {
    function close() {
      setNaming(null);
      setProblem(null);
    }

    if (name && naming === "new") {
      close();
      onAdd(name, byKey);
      return;
    }

    if (byKey) {
      // Restore the visible tab before moving keyboard focus back to it.
      flushSync(() => {
        close();
        if (name) onRename(name);
      });
      openAndFocus(openId);
    } else {
      close();
      if (name) onRename(name);
    }
  }

  return (
    <div className="file-tabs">
      <div
        role="tablist"
        aria-label="Files"
        className="file-list"
        onKeyDown={moveByKey}
        onWheel={(event) => {
          event.currentTarget.scrollLeft += event.deltaY;
        }}
      >
        {files.map((file) => {
          const editing = naming === "open" && file.id === openId;
          return (
            <div key={file.id} className="file-tab-slot" role="presentation">
              <button
                id={tabId(file.id)}
                role="tab"
                aria-selected={file.id === openId}
                aria-controls="file-editor"
                tabIndex={file.id === openId && !editing ? 0 : -1}
                title={file.name}
                className={editing ? "file-tab file-tab-editing" : "file-tab"}
                onClick={() => onOpen(file.id)}
              >
                {file.name}
              </button>
              {editing && (
                <NameField
                  label={`New name of ${openName}`}
                  start={openName}
                  otherNames={files.filter((other) => other.id !== openId).map((other) => other.name)}
                  problem={problem}
                  onProblem={setProblem}
                  onFinish={finishNaming}
                />
              )}
            </div>
          );
        })}
      </div>

      {naming === "new" ? (
        <NameField
          label="Name of the new file"
          start=""
          otherNames={files.map((file) => file.name)}
          problem={problem}
          onProblem={setProblem}
          onFinish={finishNaming}
        />
      ) : naming === null ? (
        <>
          <button
            className="file-btn"
            onClick={() => setNaming("new")}
            disabled={isFull}
            aria-label="Add a file"
            title={isFull ? `${MAX_FILES} files at most` : "Add a file"}
          >
            +
          </button>
          <div className="file-actions">
            <button
              className="file-btn"
              onClick={() => setNaming("open")}
              aria-label={`Rename ${openName}`}
              title={`Rename ${openName}`}
            >
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
                <path
                  d="M10.5 3.5l2 2L6 12l-2.8.8L4 10zM9 14h4.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            {files.length > 1 && (
              <button
                className="file-btn"
                onClick={deleteOpenFile}
                aria-label={`Delete ${openName}`}
                title={`Delete ${openName}`}
              >
                ×
              </button>
            )}
          </div>
        </>
      ) : null}
      {problem && (
        <p id="file-problem" role="alert" className="file-problem">
          {problem}
        </p>
      )}
    </div>
  );
}

type NameFieldProps = {
  label: string;
  start: string;
  otherNames: string[];
  problem: string | null;
  onProblem: (problem: string | null) => void;
  onFinish: (name: string | null, byKey: boolean) => void;
};

function NameField({ label, start, otherNames, problem, onProblem, onFinish }: NameFieldProps) {
  const [text, setText] = useState(start);
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const name = text.trim();

  useEffect(() => {
    input.current?.focus({ preventScroll: true });
    // Not the ending, so that it stays when the user starts to type.
    input.current?.setSelectionRange(0, start.replace(/\.go$/, "").length);
  }, [start]);

  function finish(result: string | null, byKey: boolean) {
    // Enter and Escape move the focus, and that fires onBlur.
    if (finished.current) return;

    finished.current = true;
    onFinish(result, byKey);
  }

  function submit(event: FormEvent) {
    event.preventDefault();

    const found = nameProblem(name, otherNames);
    if (found) onProblem(found);
    else finish(name, true);
  }

  // A click somewhere else takes a good name too, and forgets a bad one.
  function leave() {
    // Only the window lost the focus.
    if (document.activeElement === input.current) return;

    finish(nameProblem(name, otherNames) ? null : name, false);
  }

  return (
    <form className="file-name" onSubmit={submit}>
      <input
        ref={input}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          onProblem(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            finish(null, true);
          }
        }}
        onBlur={leave}
        aria-label={label}
        aria-invalid={problem !== null}
        aria-describedby={problem ? "file-problem" : undefined}
        placeholder="util.go"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
      />
    </form>
  );
}
