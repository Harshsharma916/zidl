/** The panel's views. Persisted in `zidl.ui`, so the names are storage keys. */
export type Tab = "tasks" | "comments" | "notes";

/** Everything the collapsed rail can pick: the chat plus the drawer's tabs. */
export type RailKey = "chat" | Tab;
