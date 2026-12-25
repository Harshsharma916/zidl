import type { BundledFrame } from "./sourceMap";

export interface SourceResult {
  found: boolean;
  fileName?: string;
  lineNumber?: number;
  columnNumber?: number;
  componentName?: string | null;
  /**
   * React 19 only: positions in the DEV BUNDLE, innermost first, awaiting a
   * source-map lookup to become real files. Empty on React 18, where
   * `_debugSource` already answered.
   */
  bundledFrames?: BundledFrame[];
}

function getComponentName(node: any): string | null {
  if (!node) return null;
  if (typeof node.type === "string") return node.type;
  return (
    node.type?.displayName ||
    node.type?.name ||
    (node.type?.toString
      ? node.type.toString().match(/function\s+([^\s(]+)/)?.[1]
      : null) ||
    node.elementType?.displayName ||
    node.elementType?.name ||
    null
  );
}

function findReactFiber(el: Element): any {
  const key = Object.keys(el).find(
    (k) =>
      k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"),
  );
  if (key) return (el as any)[key];
  let p = el.parentElement;
  while (p) {
    const k = Object.keys(p).find(
      (kk) =>
        kk.startsWith("__reactFiber$") ||
        kk.startsWith("__reactInternalInstance$"),
    );
    if (k) return (p as any)[k];
    p = p.parentElement;
  }
  return null;
}

// Build-time source stamped onto the DOM as data attributes — the only way to
// recover file:line under React 19 / Next 15, which no longer keeps
// `_debugSource` on fibers (and in production builds generally). Supports
// react-dev-inspector's `data-inspector-*` and a plain
// `data-zidl-source="relative/path.tsx:line:col"`.
function sourceFromDataAttrs(start: Element): SourceResult | null {
  const stop = start.ownerDocument?.body ?? null;
  let el: Element | null = start;
  while (el && el !== stop) {
    const path = el.getAttribute("data-inspector-relative-path");
    if (path && !path.includes("node_modules")) {
      const line = el.getAttribute("data-inspector-line");
      const column = el.getAttribute("data-inspector-column");
      return {
        found: true,
        fileName: path,
        lineNumber: line ? Number(line) : undefined,
        columnNumber: column ? Number(column) : undefined,
        componentName: el.getAttribute("data-inspector-component") || null,
      };
    }
    // The old `data-zidl-` spelling still reads, so a host build that stamps it
    // keeps resolving source until they change it.
    const custom =
      el.getAttribute("data-zidl-source") ?? el.getAttribute("data-zild-source");
    if (custom) {
      const m = custom.match(/^(.*?):(\d+)(?::(\d+))?$/);
      return m
        ? {
            found: true,
            fileName: m[1],
            lineNumber: Number(m[2]),
            columnNumber: m[3] ? Number(m[3]) : undefined,
            componentName: null,
          }
        : { found: true, fileName: custom, componentName: null };
    }
    el = el.parentElement;
  }
  return null;
}

// Frames React itself pushes between the JSX call site and the stack top. The
// call site is whatever comes after them, so they are skipped by name rather
// than by counting — the depth differs between jsx, jsxDEV and the server
// runtime, and a wrong count silently points at React's own bundle.
const REACT_INTERNAL_FRAME =
  /\b(jsxDEV|jsxDEVImpl|jsxWithValidation\w*|jsxs?|createElement|react_stack_bottom_frame|fakeJSXCallSite)\b/;

/**
 * The JSX call sites recorded on a fiber and its ancestors, innermost first.
 *
 * React 19 replaced `_debugSource` with `_debugStack`: an Error captured inside
 * jsxDEV, whose first non-React frame is where the element was written. That
 * frame is a position in the dev bundle, so it is only half an answer — see
 * `sourceMap.ts` for the other half.
 *
 * Ancestors are included because the innermost frame can resolve into a
 * dependency (a host element rendered by antd, say). The resolver walks the
 * list until a frame lands in the app's own code.
 */
export function bundledFramesFromFiber(fiber: any, limit = 8): BundledFrame[] {
  const frames: BundledFrame[] = [];
  let node = fiber;
  while (node && frames.length < limit) {
    const stack: string | undefined =
      node._debugStack?.stack ?? (typeof node._debugStack === "string" ? node._debugStack : undefined);
    if (stack) {
      for (const raw of stack.split("\n")) {
        if (REACT_INTERNAL_FRAME.test(raw)) continue;
        // `at Name (url:line:col)`, or a bare `at url:line:col`.
        const m = raw.match(/(?:\(|\bat\s+)(\S+?):(\d+):(\d+)\)?\s*$/);
        if (!m) continue;
        const [, url, line, column] = m;
        if (!/^https?:/.test(url)) continue;
        frames.push({ url, line: Number(line), column: Number(column) });
        break; // one call site per fiber: the frame that created its element
      }
    }
    node = node.return;
  }
  return frames;
}

export function findReactSource(
  doc: Document,
  x: number,
  y: number,
): SourceResult {
  const el = doc.elementFromPoint(x, y);
  if (!el) return { found: false, componentName: null };

  // 1. Build-time data attributes (React 19 / Next 15 / production builds).
  const fromAttr = sourceFromDataAttrs(el);
  if (fromAttr) return fromAttr;

  const fiber = findReactFiber(el);
  if (!fiber) return { found: false, componentName: null };

  let node = fiber;
  // Closest *component* (not a host tag) — surfaced as the React 19 fallback
  // when neither a data-source attribute nor `_debugSource` is present.
  let componentName: string | null = null;
  // Did React ship ANY debug data on this tree? That is the one reliable
  // dev-vs-production signal available here, and it decides whether the names
  // above are worth reporting — see the return at the bottom.
  let sawDebugInfo = false;

  while (node) {
    const name = getComponentName(node);
    if (!componentName && node.type && typeof node.type !== "string" && name) {
      componentName = name;
    }
    if (
      node._debugSource ||
      node._debugStack ||
      node.alternate?._debugSource ||
      node._source
    ) {
      sawDebugInfo = true;
    }

    if (node._debugSource && node._debugSource.fileName) {
      if (!node._debugSource.fileName.includes("node_modules")) {
        return {
          found: true,
          fileName: node._debugSource.fileName,
          lineNumber: node._debugSource.lineNumber,
          columnNumber: node._debugSource.columnNumber,
          componentName: name,
        };
      }
    }

    if (
      node.alternate &&
      node.alternate._debugSource &&
      node.alternate._debugSource.fileName
    ) {
      if (!node.alternate._debugSource.fileName.includes("node_modules")) {
        return {
          found: true,
          fileName: node.alternate._debugSource.fileName,
          lineNumber: node.alternate._debugSource.lineNumber,
          columnNumber: node.alternate._debugSource.columnNumber,
          componentName: name,
        };
      }
    }

    if (node._source && node._source.fileName) {
      if (!node._source.fileName.includes("node_modules")) {
        return {
          found: true,
          fileName: node._source.fileName,
          lineNumber: node._source.lineNumber,
          componentName: name,
        };
      }
    }

    node = node.return;
  }

  // 3. React 19 dev: no `_debugSource` anywhere. The component name is what we
  // can report synchronously; the bundled frames are the raw material for the
  // async source-map lookup that turns this into a real file.
  //
  // A production bundle reaches here too, and there the name is worse than
  // nothing: React ships no debug data, so no file will ever resolve, and every
  // name left on the tree is whatever the minifier called it — `Dd`, `0`.
  // Rendered where a source location belongs, that reads as a broken file path
  // rather than as "not resolved". So we report null and let the UI show
  // nothing, which is the honest answer.
  return {
    found: false,
    componentName: sawDebugInfo ? componentName : null,
    bundledFrames: bundledFramesFromFiber(fiber),
  };
}
