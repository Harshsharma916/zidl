import { useState } from "react";
import { Button, Dropdown, Space, Tooltip } from "antd";
import { Check, ChevronDown, Code2 } from "lucide-react";
import { displaySourcePath, splitSourceLocation } from "@common/sourcePath";
import { readUiState, writeUiState } from "@/utils/uiState";
import { toLocalSourcePath } from "@/utils/localSourceRoot";
import styles from "./OpenInEditor.module.css";
import {
  EDITORS,
  editorById,
  editorUrl,
  isAbsoluteSourcePath,
  openInEditor,
  type EditorId,
} from "./utils/editorLink";
import { launchFailureMessage, launchViaDevServer } from "./utils/devServerEditor";

// "Open in code": opens the file this task was pinned on.
//
// Two routes, chosen by what the source map could tell us. An absolute path
// gets a protocol link — a split button, because the browser cannot know which
// editor is installed and an unhandled scheme fails silently, so the caret
// picks and remembers one. A repo-relative path (webpack) cannot be linked to
// at all from a browser, and is handed to the app's dev server instead, which
// knows its own project root. See `devServerEditor.ts`.
//
// An absolute path also has a second problem the moment a team shares a board:
// it is absolute on the machine that PINNED it. `/Users/alice/code/shop/...`
// names nothing here, and a protocol link to a file that does not exist does
// nothing at all — no error, no editor, no explanation. So before linking, the
// path is rebased onto this machine's copy of that repo (`localSourceRoot.ts`),
// and when this machine cannot place the repo the dev server is asked first:
// it is the one thing on this page that knows what root it is serving from.
export default function OpenInEditor({
  file,
  line,
  column,
}: {
  /** The full detected path, as stored on the pin. */
  file: string;
  line?: number;
  column?: number;
}) {
  const [editor, setEditor] = useState<EditorId>(() => readUiState().editor);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  // The stored path as it exists HERE, when this machine can say so. Undefined
  // means "I would be guessing" — a teammate's pin in a repo nothing has been
  // pinned in yet — which is what routes the click through the dev server.
  const localFile = toLocalSourcePath(file);
  const linkTarget = localFile ?? file;
  const url = editorUrl(editor, linkTarget, line, column);
  const name = editorById(editor).name;
  // From the source root down: what a dev server resolves against its own root.
  const rel = splitSourceLocation(file)?.rel;

  const choose = (id: EditorId) => {
    setEditor(id);
    writeUiState({ editor: id });
  };

  const short = displaySourcePath(file) ?? file;

  // A relative path (a webpack source map, or a build-time source stamp) names
  // a file inside a repo whose location on this machine the browser does not
  // know — so there is no protocol link to build. The app's own dev server does
  // know, and Next's will open the file for us, so the fallback is to ask it.
  // No editor menu on this path: the dev server opens whichever editor is
  // already running, and offering a choice it does not take would be a lie.
  if (!isAbsoluteSourcePath(file) || !url) {
    const openViaServer = async () => {
      setLaunching(true);
      setLaunchError(null);
      const outcome = await launchViaDevServer(rel ?? file, line, column);
      setLaunching(false);
      if (outcome !== "opened") setLaunchError(launchFailureMessage(outcome, short));
    };
    return (
      <Tooltip
        title={
          launchError ??
          `Ask the dev server to open ${short}${line != null ? `:${line}` : ""} in your running editor`
        }
      >
        <Button
          type="text"
          size="small"
          loading={launching}
          icon={<Code2 size={14} />}
          style={{ fontSize: 12 }}
          onClick={openViaServer}
        >
          Open in code
        </Button>
      </Tooltip>
    );
  }

  /*
   * A path this machine can vouch for goes straight to the chosen editor. One
   * it cannot goes to the dev server first — which opens whichever editor is
   * already running, ignoring the choice in the caret menu, and is worth it
   * because it resolves against the root it is actually serving.
   *
   * Either way there is a link to fall back on: an app that is not a Next dev
   * server answers instantly, and firing the stored path at an editor is what
   * this button did before any of this existed. It is right for the person who
   * pinned it, and no worse than silence for anyone else.
   */
  const open = async () => {
    if (localFile) return openInEditor(url);
    setLaunching(true);
    const outcome = rel ? await launchViaDevServer(rel, line, column) : "unavailable";
    setLaunching(false);
    if (outcome !== "opened") openInEditor(url);
  };

  // Composed by hand rather than with Dropdown.Button, which antd v6 deprecates
  // — this SDK runs inside someone else's page, where a console warning is
  // their problem to puzzle over, not ours.
  return (
    <Space.Compact className={styles.group}>
      <Tooltip
        title={
          localFile
            ? `Open ${short}${line != null ? `:${line}` : ""} in ${name}`
            : `Open ${short}${line != null ? `:${line}` : ""} — pinned on another machine, so the dev server is asked where the repo is here`
        }
      >
        <Button
          type="text"
          size="small"
          loading={launching}
          className={styles.openBtn}
          onClick={open}
        >
          <span className={styles.label}>
            <Code2 size={14} />
            Open in code
          </span>
        </Button>
      </Tooltip>
      <Dropdown
        trigger={["click"]}
        menu={{
          selectable: true,
          selectedKeys: [editor],
          onClick: ({ key }) => choose(key as EditorId),
          items: EDITORS.map((e) => ({
            key: e.id,
            label: e.name,
            icon:
              e.id === editor ? (
                <Check size={12} />
              ) : (
                // Holds the checkmark's width so the labels stay in one column.
                <span style={{ display: "inline-block", width: 12 }} />
              ),
          })),
        }}
      >
        {/* Icon-only, so it carries its own name: a tooltip is not one to a
            screen reader. */}
        <Button
          type="text"
          size="small"
          className={styles.caret}
          aria-label="Choose editor"
          icon={<ChevronDown size={13} />}
        />
      </Dropdown>
    </Space.Compact>
  );
}
