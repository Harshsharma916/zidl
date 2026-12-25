import { FileCode2, Route as RouteIcon } from "lucide-react";
import { splitSourcePath } from "@common/sourcePath";
import SourcePath from "../../shared/SourcePath";
import styles from "./SourceMeta.module.css";

// A name worth putting where a source location goes. Real component names are
// capitalised — `getComponentName` only ever reports a lowercase one for a host
// tag, which never reaches here. What a minifier leaves behind (`0`, `e`) is
// not, so this filters it out.
//
// Capture stopped recording minified names (see findReactSource), but pins
// taken against a production build before that already carry them, and those
// are the ones on screen today.
function isReadableComponentName(name?: string): boolean {
  return !!name && /^[A-Z_$]/.test(name);
}

// Where a pinned task lives: the source file it resolved to, the component when
// no file could be found, and the route it was pinned on.
export default function SourceMeta({
  file,
  line,
  componentName,
  route,
}: {
  /** The full detected path, as stored on the pin. */
  file?: string;
  line?: number;
  componentName?: string;
  route: string;
}) {
  const split = splitSourcePath(file);
  const component = isReadableComponentName(componentName)
    ? componentName
    : undefined;

  if (!split && !component && !route) return null;

  return (
    <div className={styles.meta} data-testid="zidl-source-meta">
      <SourcePath file={file} line={line} wrap />
      {!split && component && (
        <div className={styles.row}>
          <FileCode2 size={13} className={styles.icon} aria-hidden />
          {/* No file resolved (React 19 drops _debugSource): the component name
              is the most specific thing left to point a developer at. */}
          <span className={styles.path}>
            <span className={styles.name}>{component}</span>
          </span>
        </div>
      )}
      {route && (
        <div className={styles.row}>
          <RouteIcon size={13} className={styles.icon} aria-hidden />
          <span className={styles.route}>{route}</span>
        </div>
      )}
    </div>
  );
}
