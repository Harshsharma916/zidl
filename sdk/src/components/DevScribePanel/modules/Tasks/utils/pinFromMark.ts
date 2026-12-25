import type { Pin } from "@common/session";
import type { ScreenMark } from "@/utils/mark";
import { editorUrl } from "./editorLink";

// A deep link Cursor understands, stamped onto the pin at capture so a
// consumer of the stored session (an agent, an export) has one without
// rebuilding it. The panel's own "Open in code" button does not read this — it
// builds the link for whichever editor the reader picked.
export function cursorUrl(
  file?: string,
  line?: number,
  column?: number,
): string | undefined {
  return editorUrl("cursor", file, line, column);
}

/**
 * Freeze a live capture into the pin stored on a task.
 *
 * The mark is a measurement of the page at click time; the pin is the durable
 * record. Viewport size is stamped here (rather than carried on the mark)
 * because it is only meaningful alongside the normalised coordinates.
 */
export function pinFromMark(mark: ScreenMark): Pin {
  return {
    locator: mark.locator ?? "",
    locatorMethod: mark.locatorMethod ?? "",
    cssPath: mark.cssPath,
    xNorm: mark.x / 100,
    yNorm: mark.y / 100,
    captureW: window.innerWidth,
    captureH: window.innerHeight,
    scrollX: mark.scrollX ?? 0,
    scrollY: mark.scrollY ?? 0,
    offsetXNorm: mark.offsetXNorm,
    offsetYNorm: mark.offsetYNorm,
    viewContext: mark.viewContext,
    componentName: mark.componentName,
    detectedFile: mark.detectedFile,
    detectedLine: mark.detectedLine,
    columnNumber: mark.columnNumber,
    detectionMethod: mark.detectionMethod,
    pinnedUrl: mark.pinnedUrl,
    cursorUrl: cursorUrl(
      mark.detectedFile,
      mark.detectedLine,
      mark.columnNumber,
    ),
    commit: mark.commit,
  };
}
