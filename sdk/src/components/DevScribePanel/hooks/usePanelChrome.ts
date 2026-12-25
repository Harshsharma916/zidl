import { useEffect, useState } from "react";
import { readUiState, writeUiState } from "@/utils/uiState";
import type { Tab } from "../types";

/**
 * The panel's own chrome: whether it is open, collapsed to the icon rail, which
 * tab is showing, whether the launcher button is tucked off the right edge, and
 * whether the tasks/notes drawer is over the chat.
 *
 * All are read synchronously from localStorage on first render and written
 * back on every change, so a reload comes back to the view you left. The initial
 * read has to be synchronous — an async one makes the panel visibly snap into
 * place after mount (see `utils/uiState`).
 */
export function usePanelChrome() {
  const [open, setOpen] = useState(() => readUiState().open);
  // Collapsed to the right-edge icon rail (only meaningful while open).
  const [collapsed, setCollapsed] = useState(() => readUiState().collapsed);
  const [tab, setTab] = useState<Tab>(() => readUiState().tab);
  // Tucked: the launcher is slid to the right screen edge, leaving a clickable
  // sliver (only meaningful while closed).
  const [tucked, setTucked] = useState(() => readUiState().tucked);
  // The chat is the default view, key or not; the drawer opens only on request.
  const [drawer, setDrawer] = useState(() => readUiState().drawer ?? false);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(() => readUiState().activeTaskId);

  useEffect(() => {
    writeUiState({ open, tab, collapsed, tucked, drawer, activeTaskId });
  }, [open, tab, collapsed, tucked, drawer, activeTaskId]);

  return {
    open,
    setOpen,
    collapsed,
    setCollapsed,
    tab,
    setTab,
    tucked,
    setTucked,
    drawer,
    setDrawer,
    activeTaskId,
    setActiveTaskId,
  };
}
