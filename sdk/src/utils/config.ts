export interface ZidlConfig {
  env: string;
  commit?: string;
  /** Server base URL for the board, teams and entitlements. From the env file. */
  apiBase?: string;
  /**
   * Activation key, from the embed tag's data-zidl-key and nothing else.
   * Absent or blank means local mode: the panel makes no API calls, apart from
   * one anonymous daily ping (utils/demoPing.ts) so keyless installs can be counted.
   */
  zidlKey?: string;
  force: boolean;
  /**
   * Hostnames the overlay may mount on, from `data-hosts`.
   *
   * Present means it REPLACES the `data-env` check — see `shouldActivate`.
   * Absent (or empty) means env decides, as before.
   */
  hosts?: string[];
  /**
   * False when the embed tag says `data-demo-ping="off"`. Zidl's own site sets
   * it so its local dev copy (on localhost) is never counted as a demo install.
   */
  demoPing?: boolean;
}

/**
 * Build-time env (Vite statically replaces `import.meta.env.VITE_*`). The API
 * base comes from the env file, never from the embed `<script>`. Read directly
 * so Vite can inline it at build time.
 *
 * The zidl key is NOT resolved here — it accepts a `data-zidl-key` override on
 * the embed tag, so `parseConfig` owns it.
 */
export function resolveApiEnv(): { apiBase?: string } {
  return {
    apiBase: import.meta.env.VITE_ZIDL_API_BASE || undefined,
  };
}

// Everything a host page can set is read under the `zidl` spelling first and the
// old `zidl` one second. The rename is ours; a customer's build should not have
// to redeploy the same day we ship it.
function resolveCommit(
  script: HTMLScriptElement | null,
  win: Window,
): string | undefined {
  const fromAttr = script?.getAttribute("data-commit");
  if (fromAttr) return fromAttr;
  const globals = win as unknown as {
    __ZIDL_COMMIT__?: string;
    __ZILD_COMMIT__?: string;
  };
  const fromGlobal = globals.__ZIDL_COMMIT__ ?? globals.__ZILD_COMMIT__;
  if (fromGlobal) return fromGlobal;
  const meta = win.document.head.querySelector(
    'meta[name="zidl-commit"], meta[name="zild-commit"]',
  );
  const fromMeta = meta?.getAttribute("content");
  return fromMeta ?? undefined;
}

/**
 * Parse `data-hosts` into patterns.
 *
 * An attribute that is present but empty parses to undefined rather than to an
 * empty list, so a build that interpolated nothing (`data-hosts="%VITE_X%"`
 * with the variable unset) falls back to the env rule — which defaults to
 * production, and therefore to inert. A templating slip should never be the
 * thing that puts the overlay in front of customers.
 */
function parseHosts(raw: string | null): string[] | undefined {
  if (raw == null) return undefined;
  const hosts = raw
    .split(",")
    .map((h) => normaliseHost(h))
    .filter(Boolean);
  return hosts.length ? hosts : undefined;
}

/** Lower-cased, without a port, surrounding space, or a trailing root dot. */
function normaliseHost(host: string): string {
  return host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

/**
 * The embed tag's key, or undefined for local mode. Blank counts as absent, and
 * so does an unfilled template (`data-zidl-key="%VITE_ZIDL_KEY%"` with the
 * variable unset), rather than being sent to the server as a key.
 */
export function parseKey(raw: string | null): string | undefined {
  const key = raw?.trim();
  if (!key || /^%.*%$/.test(key)) return undefined;
  return key;
}

/**
 * Whether a hostname is covered by one `data-hosts` pattern.
 *
 * `*` matches anything. A leading `*.` matches subdomains only — `*.acme.com`
 * covers `staging.acme.com` but NOT `acme.com`, because the whole point of
 * this attribute is keeping the overlay off the domain customers use. Anyone
 * who does want both can list both.
 */
export function matchesHost(pattern: string, hostname: string): boolean {
  const host = normaliseHost(hostname);
  const p = normaliseHost(pattern);
  if (!p || !host) return false;
  if (p === "*") return true;
  if (p.startsWith("*.")) return host.endsWith(p.slice(1)) && host !== p.slice(2);
  return host === p;
}

export function parseConfig(
  script: HTMLScriptElement | null,
  win: Window & typeof globalThis,
): ZidlConfig {
  return {
    env: script?.getAttribute("data-env") ?? "production",
    commit: resolveCommit(script, win),
    force: script?.hasAttribute("data-force") ?? false,
    hosts: parseHosts(script?.getAttribute("data-hosts") ?? null),
    demoPing: script?.getAttribute("data-demo-ping")?.trim().toLowerCase() !== "off",
    zidlKey: parseKey(
      script?.getAttribute("data-zidl-key") ??
        script?.getAttribute("data-zild-key") ??
        null,
    ),
    // apiBase comes from the env file only. Spread last, but it carries no
    // zidlKey key, so it cannot clobber the one resolved above.
    ...resolveApiEnv(),
  };
}

/** Touch is the only way in — no hover, no cursor. */
export const TOUCH_ONLY = "(pointer: coarse) and (hover: none)";

/** Tablet-or-larger. Both axes, so a landscape phone does not qualify. */
const ROOMY = "(min-width: 600px) and (min-height: 600px)";

function media(
  query: string,
  win: Pick<Window, "matchMedia"> | undefined,
): boolean {
  if (typeof win?.matchMedia !== "function") return false;
  return win.matchMedia(query).matches === true;
}

/**
 * A phone — no room for the panel. Tablets and touchscreen laptops are fine and
 * deliberately excluded from this. A browser that cannot answer counts as
 * desktop. Mirrored in sdk/loader/embed.loader.js, isPhone(); keep in step.
 */
export function isPhone(
  win: Pick<Window, "matchMedia"> | undefined = typeof window === "undefined"
    ? undefined
    : window,
): boolean {
  return media(TOUCH_ONLY, win) && !media(ROOMY, win);
}

export function shouldActivate(
  config: Pick<ZidlConfig, "env" | "force" | "hosts">,
  hostname: string = typeof location === "undefined" ? "" : location.hostname,
  win?: Pick<Window, "matchMedia">,
): boolean {
  if (config.force) return true;

  // Outranks the host rule: no tag can put the overlay on a phone.
  if (isPhone(win)) return false;

  // `data-hosts` REPLACES the env rule rather than adding to it.
  //
  // `data-env` describes how the app was BUILT; `data-hosts` describes where it
  // is RUNNING, and only the second is knowable from inside the browser. Teams
  // whose staging branch is built in production mode (Amplify, Vercel preview,
  // any CI that builds every branch the same way) cannot express "staging" as a
  // build flag at all — the flag says production and the tag goes silent, or
  // they hardcode `development` and the overlay greets their real customers.
  //
  // Combining the two rules would keep that second failure: OR-ing them lets a
  // hardcoded `development` mount everywhere, and AND-ing them makes a correct
  // host list do nothing without a second correct attribute. So when hosts are
  // given, they are the whole rule, and the tag can sit in index.html unchanged
  // in every environment.
  if (config.hosts?.length) {
    return config.hosts.some((pattern) => matchesHost(pattern, hostname));
  }

  return config.env === "development" || config.env === "staging";
}
