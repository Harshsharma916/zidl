import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronDown } from "lucide-react";
import styles from "./ScrollBox.module.css";

/**
 * A scroll container with no scrollbar. While there is content below, a round
 * chevron hovers over the bottom edge and pages down when clicked.
 */
export default function ScrollBox({
  maxHeight,
  children,
  className,
}: {
  /** Where the content starts scrolling — any CSS length. */
  maxHeight: number | string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);

  const sync = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // 2px of slack: a fractional scroll height never lands exactly on the end.
    setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 2);
  }, []);

  // Content grows and shrinks under the form (a create-label panel, a comment
  // thread), so height is watched rather than measured once.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    for (const child of Array.from(el.children)) ro.observe(child);
    return () => ro.disconnect();
  }, [sync]);

  const pageDown = () => {
    const el = ref.current;
    if (!el) return;
    const reduced = el.ownerDocument.defaultView?.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    el.scrollBy({
      top: el.clientHeight * 0.8,
      behavior: reduced ? "auto" : "smooth",
    });
  };

  return (
    <div className={styles.wrap}>
      <div
        ref={ref}
        className={`${styles.scroller} ${className ?? ""}`}
        style={{ maxHeight }}
        onScroll={sync}
      >
        {children}
      </div>
      {more && (
        <button
          type="button"
          className={styles.more}
          aria-label="Scroll down"
          onClick={pageDown}
        >
          <ChevronDown size={15} aria-hidden />
        </button>
      )}
    </div>
  );
}
