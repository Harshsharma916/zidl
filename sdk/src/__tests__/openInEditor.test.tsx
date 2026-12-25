import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Pin, Task } from "@common/session";
import TaskDrawer from "../components/DevScribePanel/modules/Tasks/TaskDrawer";
import {
  editorUrl,
  isAbsoluteSourcePath,
} from "../components/DevScribePanel/modules/Tasks/utils/editorLink";
import { launchViaDevServer } from "../components/DevScribePanel/modules/Tasks/utils/devServerEditor";
import { readUiState } from "../utils/uiState";
import { rememberLocalRoot, writeRootOverride } from "../utils/localSourceRoot";

describe("editorUrl", () => {
  it("builds a link whose URI path is the file path", () => {
    expect(editorUrl("vscode", "/Users/you/shop/src/Cart.tsx", 42, 7)).toBe(
      "vscode://file/Users/you/shop/src/Cart.tsx:42:7",
    );
  });

  it("uses the scheme of the chosen editor", () => {
    expect(editorUrl("cursor", "/a/b.tsx", 3)).toBe("cursor://file/a/b.tsx:3");
    expect(editorUrl("windsurf", "/a/b.tsx", 3)).toBe(
      "windsurf://file/a/b.tsx:3",
    );
    expect(editorUrl("vscode-insiders", "/a/b.tsx", 3)).toBe(
      "vscode-insiders://file/a/b.tsx:3",
    );
  });

  it("separates a windows drive path from the authority", () => {
    expect(editorUrl("vscode", "C:\\work\\shop\\src\\Cart.tsx", 5)).toBe(
      "vscode://file/C:/work/shop/src/Cart.tsx:5",
    );
  });

  it("omits a column with no line, which would read as a line", () => {
    expect(editorUrl("vscode", "/a/b.tsx", undefined, 9)).toBe(
      "vscode://file/a/b.tsx",
    );
  });

  it("refuses a path that cannot address a file on disk", () => {
    expect(editorUrl("vscode", "src/Cart.tsx", 42)).toBeUndefined();
    expect(editorUrl("vscode", undefined)).toBeUndefined();
    expect(isAbsoluteSourcePath("src/Cart.tsx")).toBe(false);
    expect(isAbsoluteSourcePath("/src/Cart.tsx")).toBe(true);
  });
});

describe("launchViaDevServer", () => {
  const reply = (status: number, contentType?: string) =>
    vi.fn(
      async (_url: RequestInfo | URL) =>
        ({
          status,
          headers: new Headers(
            contentType ? { "content-type": contentType } : {},
          ),
        }) as unknown as Response,
    );

  it("reads 204 as opened", async () => {
    expect(await launchViaDevServer("src/a.tsx", 4, 2, reply(204))).toBe(
      "opened",
    );
  });

  it("sends 1-based line1/column1, the names Next reads", async () => {
    const f = reply(204);
    await launchViaDevServer("src/a.tsx", 42, 7, f);
    const url = new URL(String(f.mock.calls[0][0]), "http://app.local");
    expect(url.searchParams.get("line1")).toBe("42");
    expect(url.searchParams.get("column1")).toBe("7");
  });

  // Both a missing file and a missing endpoint answer 404; only the latter
  // renders an HTML page, which is what separates them.
  it("separates a missing file from a missing endpoint by content type", async () => {
    expect(await launchViaDevServer("src/a.tsx", 1, 1, reply(404))).toBe(
      "not-found",
    );
    expect(
      await launchViaDevServer("src/a.tsx", 1, 1, reply(404, "text/html")),
    ).toBe("unavailable");
  });

  it("reports a launch failure separately from an absent endpoint", async () => {
    expect(await launchViaDevServer("src/a.tsx", 1, 1, reply(500))).toBe(
      "error",
    );
  });

  it("treats an unreachable dev server as unavailable, not an error", async () => {
    const dead = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(
      await launchViaDevServer(
        "src/a.tsx",
        1,
        1,
        dead as unknown as typeof fetch,
      ),
    ).toBe("unavailable");
  });
});

function pinnedTask(file?: string): Task {
  const pin = {
    locator: "",
    locatorMethod: "",
    xNorm: 0.5,
    yNorm: 0.5,
    captureW: 1200,
    captureH: 800,
    detectedFile: file,
    detectedLine: 42,
    pinnedUrl: "http://localhost:4173/checkout?id=7",
  } as Pin;
  return {
    id: "a",
    route: "/checkout",
    title: "Cart total wrong",
    description: "",
    severity: "med",
    status: "open",
    createdAt: 0,
    updatedAt: 0,
    pin,
  };
}

describe("Open in code", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("opens the pinned file in the remembered editor, and remembers a change", async () => {
    const assign = vi.fn();
    // The control navigates the top window; intercept rather than let jsdom
    // attempt an unhandled protocol.
    vi.spyOn(window, "location", "get").mockReturnValue({
      get href() {
        return "http://localhost/";
      },
      set href(v: string) {
        assign(v);
      },
    } as Location);

    render(
      <TaskDrawer
        initialTask={pinnedTask("/Users/you/shop/src/pages/Cart.tsx")}
        route="/"
        right={380}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        onJumpToPin={vi.fn()}
      />,
    );
    const row = screen.getByTestId("zidl-drawer-body");

    await userEvent.click(
      within(row).getByRole("button", { name: /open in code/i }),
    );
    expect(assign).toHaveBeenCalledWith(
      "vscode://file/Users/you/shop/src/pages/Cart.tsx:42",
    );

    // Switching editors sticks, so a default that was wrong is wrong once.
    await userEvent.click(
      within(row).getByRole("button", { name: /choose editor/i }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Cursor" }),
    );
    expect(readUiState().editor).toBe("cursor");

    assign.mockClear();
    await userEvent.click(
      within(row).getByRole("button", { name: /open in code/i }),
    );
    expect(assign).toHaveBeenCalledWith(
      "cursor://file/Users/you/shop/src/pages/Cart.tsx:42",
    );
  });

  // A webpack source map names sources relative to the repo, which no protocol
  // link can address — the dev server resolves them against its project root.
  it("routes a relative path through the dev server instead of a protocol link", async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL) =>
        ({ status: 204, headers: new Headers() }) as unknown as Response,
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <TaskDrawer
        initialTask={pinnedTask("src/pages/Cart.tsx")}
        route="/"
        right={380}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        onJumpToPin={vi.fn()}
      />,
    );
    const row = screen.getByTestId("zidl-drawer-body");
    const btn = within(row).getByRole("button", { name: /open in code/i });
    expect(btn).toBeEnabled();

    await userEvent.click(btn);
    const called = new URL(
      String(fetchMock.mock.calls[0][0]),
      "http://app.local",
    );
    expect(called.pathname).toBe("/__nextjs_launch-editor");
    expect(called.searchParams.get("file")).toBe("src/pages/Cart.tsx");
    expect(called.searchParams.get("line1")).toBe("42");
    vi.unstubAllGlobals();
  });

  it("says so when no dev server is there to resolve the path", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          ({
            status: 404,
            headers: new Headers({ "content-type": "text/html" }),
          }) as unknown as Response,
      ),
    );
    render(
      <TaskDrawer
        initialTask={pinnedTask("src/pages/Cart.tsx")}
        route="/"
        right={380}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        onJumpToPin={vi.fn()}
      />,
    );
    const row = screen.getByTestId("zidl-drawer-body");
    await userEvent.click(
      within(row).getByRole("button", { name: /open in code/i }),
    );
    expect(
      await screen.findByText(/not being served by one that offers that/i),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("shows nothing to open when the pin resolved no file at all", () => {
    render(
      <TaskDrawer
        initialTask={pinnedTask(undefined)}
        route="/"
        right={380}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        onJumpToPin={vi.fn()}
      />,
    );
    const row = screen.getByTestId("zidl-drawer-body");
    expect(
      within(row).queryByRole("button", { name: /open in code/i }),
    ).toBeNull();
    // …but the page is still reachable.
    expect(
      within(row).getByRole("button", { name: /jump to pin/i }),
    ).toBeInTheDocument();
  });
});

// A pin filed on a teammate's laptop stores THEIR absolute path. The file is
// the same file; only the prefix in front of the repo is different, and the
// editor link has to be rebuilt around this machine's prefix or it opens
// nothing at all — silently, which is the worst version of the failure.
const THEIRS = "/Users/alice/code/shop/src/pages/Cart.tsx";

describe("Open in code across machines", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  /** Intercept the top-level navigation an editor link performs. */
  function captureNavigation() {
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      get href() {
        return "http://localhost/";
      },
      set href(v: string) {
        assign(v);
      },
    } as Location);
    return assign;
  }

  async function clickOpen() {
    render(
      <TaskDrawer
        initialTask={pinnedTask(THEIRS)}
        route="/"
        right={380}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        onJumpToPin={vi.fn()}
      />,
    );
    const row = screen.getByTestId("zidl-drawer-body");
    await userEvent.click(
      within(row).getByRole("button", { name: /open in code/i }),
    );
  }

  it("opens a teammate’s pin under this machine’s copy of the repo", async () => {
    // Learned the way it is learned in practice: from a pin captured here.
    rememberLocalRoot("/Users/dev/work/shop/src/App.tsx");
    const assign = captureNavigation();

    await clickOpen();

    expect(assign).toHaveBeenCalledWith(
      "vscode://file/Users/dev/work/shop/src/pages/Cart.tsx:42",
    );
  });

  it("uses the root set in Settings when nothing has been pinned here yet", async () => {
    writeRootOverride("/Users/dev/work");
    const assign = captureNavigation();

    await clickOpen();

    expect(assign).toHaveBeenCalledWith(
      "vscode://file/Users/dev/work/shop/src/pages/Cart.tsx:42",
    );
  });

  // No root learned and none configured: this machine cannot vouch for the
  // stored path, and the dev server is the one thing here that knows where its
  // own project root is. It gets the path from the source root down.
  it("asks the dev server when it cannot place the repo itself", async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL) =>
        ({ status: 204, headers: new Headers() }) as unknown as Response,
    );
    vi.stubGlobal("fetch", fetchMock);
    const assign = captureNavigation();

    await clickOpen();

    const called = new URL(
      String(fetchMock.mock.calls[0][0]),
      "http://app.local",
    );
    expect(called.pathname).toBe("/__nextjs_launch-editor");
    expect(called.searchParams.get("file")).toBe("src/pages/Cart.tsx");
    expect(called.searchParams.get("line1")).toBe("42");
    // It opened it — no reason to also fire a link at an editor.
    expect(assign).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("still tries the stored path when there is no dev server to ask", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          ({
            status: 404,
            headers: new Headers({ "content-type": "text/html" }),
          }) as unknown as Response,
      ),
    );
    const assign = captureNavigation();

    await clickOpen();

    expect(assign).toHaveBeenCalledWith("vscode://file" + THEIRS + ":42");
    vi.unstubAllGlobals();
  });

  // The common case, and the one that must not get slower or change editors:
  // the reader pinned it themselves, so the stored path is already local.
  it("goes straight to the editor for a pin filed on this machine", async () => {
    rememberLocalRoot("/Users/dev/work/shop/src/App.tsx");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const assign = captureNavigation();

    render(
      <TaskDrawer
        initialTask={pinnedTask("/Users/dev/work/shop/src/pages/Cart.tsx")}
        route="/"
        right={380}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        onJumpToPin={vi.fn()}
      />,
    );
    const row = screen.getByTestId("zidl-drawer-body");
    await userEvent.click(
      within(row).getByRole("button", { name: /open in code/i }),
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith(
      "vscode://file/Users/dev/work/shop/src/pages/Cart.tsx:42",
    );
    vi.unstubAllGlobals();
  });
});
