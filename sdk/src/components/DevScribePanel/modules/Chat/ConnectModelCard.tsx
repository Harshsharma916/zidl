import { useEffect, useState } from "react";
import { Alert, Button, Form, Input, Select, Space, Typography } from "antd";
import type { AgentGlobal } from "@/agent/global";
import type { ModelInfo } from "@/agent/messages";
import {
  PROVIDER_DOMAINS,
  PROVIDERS,
  claudeCodeAvailable,
  observeRepo,
  readAiSettings,
  readApiKey,
  writeAiSettings,
  writeApiKey,
  type ProviderId,
} from "@/utils/aiSettings";
import { fetchBridgeHealth, readBridgeToken, writeBridgeToken } from "@/utils/bridge";
import ConfirmFolder from "./ConfirmFolder";
import type { useWorkspace } from "./hooks/useWorkspace";
import styles from "./Chat.module.css";

const CLAUDE_CODE_ID = "claude-code" as const;

/** Not in PROVIDERS (no key, no model list) but still pickable here, and
 * listed first because it is the default. */
const KEY_PROVIDER_OPTIONS = PROVIDERS.map((p) => ({ value: p.id as ProviderId, label: p.label }));
const PROVIDER_OPTIONS = [
  { value: CLAUDE_CODE_ID as ProviderId, label: "Claude Code" },
  ...KEY_PROVIDER_OPTIONS,
];

const BRIDGE_PROBE_MS = 1500;
/** Ten seconds of silence means the bridge was never started, not that it is
 * slow to boot. Saying "waiting" past that point hides the real problem. */
export const BRIDGE_GIVE_UP_MS = 10_000;

type BridgeStatus = "no_token" | "waiting" | "unreachable" | "needs_token" | "no_claude" | "ready";

/**
 * `kind` is a fixed enum, safe to show. `message` is not — it can carry up to
 * 500 chars of the provider's raw response, including a partially-redacted
 * key (OpenAI's 401 body). Never read `.message` here.
 */
function describeLoadError(err: unknown, provider: ProviderId): string {
  const kind = (err as { kind?: string } | null | undefined)?.kind;
  if (kind === "network") {
    return `Could not reach ${PROVIDER_DOMAINS[provider]}. Check your connection, or allow it in this page's Content-Security-Policy connect-src.`;
  }
  if (kind === "rate") return "Rate limited by the provider. Try again in a moment.";
  if (kind === "server") return "The provider had a problem. Try again in a moment.";
  return "Could not list models. Check the key and try again.";
}

/**
 * Bring your own key. The key stays in this browser and goes only to the
 * provider, which is also why the card says other scripts here can read it.
 */
export default function ConnectModelCard({
  workspace,
  loadAgent,
  onSaved,
}: {
  workspace: ReturnType<typeof useWorkspace>;
  loadAgent: () => Promise<AgentGlobal>;
  onSaved: () => void;
}) {
  const saved = readAiSettings();
  const [provider, setProvider] = useState<ProviderId>(saved.provider);
  const [apiKey, setApiKey] = useState(() => readApiKey(saved.provider) ?? "");
  const [model, setModel] = useState<string | null>(saved.model);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [loadedEmpty, setLoadedEmpty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [bridgeToken, setBridgeToken] = useState(() => readBridgeToken() ?? "");
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus>("waiting");
  const [claudeVersion, setClaudeVersion] = useState<string | undefined>(undefined);
  const [bridgeRepo, setBridgeRepo] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  // Claude Code needs the app running locally; see claudeCodeAvailable.
  const localApp = claudeCodeAvailable();
  const hint = PROVIDERS.find((p) => p.id === provider)?.keyHint;
  const isClaudeCode = provider === CLAUDE_CODE_ID;

  // Probes /health while this provider is selected, moving through: no bridge
  // reachable yet -> reachable but no valid token -> token accepted but
  // Claude Code isn't on PATH -> ready.
  //
  // The interval exists only to wait for a bridge that has not answered yet.
  // Once it answers, every outcome is settled until something in this effect's
  // deps changes (the token, the provider, an explicit Retry) — and each of
  // those re-runs the effect. Polling past that point re-asked an answered
  // question forty times a minute.
  useEffect(() => {
    if (!isClaudeCode) return;
    const token = bridgeToken.trim();
    // Nothing to authenticate with yet. The unauthenticated probe only ever
    // says "something is listening", which is not worth a request every 1.5s —
    // so stay off the network until the reader pastes a token.
    if (!token) {
      setBridgeStatus("no_token");
      return;
    }
    let cancelled = false;
    const startedAt = Date.now();
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const check = async () => {
      try {
        const health = await fetchBridgeHealth(token);
        if (cancelled) return;
        // Only the bridge knows which repo it is serving, and it withholds the
        // path until the token checks out — so this arrives one step after the
        // reader pastes it, and replaces the guess above from then on.
        if (health.repo) {
          setBridgeRepo(health.repo);
          if (observeRepo(health.repo)) setModel(null);
        }
        if (health.needsToken) {
          setBridgeStatus("needs_token");
        } else if (!health.claude?.installed) {
          setBridgeStatus("no_claude");
        } else {
          setClaudeVersion(health.claude.version);
          setBridgeStatus("ready");
        }
        // It answered. Nothing further to learn on a timer.
        stop();
      } catch {
        if (cancelled) return;
        if (Date.now() - startedAt < BRIDGE_GIVE_UP_MS) {
          setBridgeStatus("waiting");
          return;
        }
        // A token saved against a bridge we cannot reach is stale — usually one
        // left behind by another repo served on this same port. Drop it so the
        // panel stops believing Claude Code is set up here. The input keeps what
        // was typed (it feeds this effect's deps) so Retry can reuse it.
        stop();
        setBridgeStatus("unreachable");
        writeBridgeToken(null);
      }
    };
    // Armed before the first probe so a fast answer can always clear it.
    timer = setInterval(() => void check(), BRIDGE_PROBE_MS);
    void check();
    return () => {
      cancelled = true;
      stop();
    };
  }, [isClaudeCode, bridgeToken, retry]);

  const load = async () => {
    setError(null);
    setLoadedEmpty(false);
    setBusy(true);
    try {
      const agent = await loadAgent();
      const list = await agent.createProvider(provider, apiKey.trim()).listModels();
      setModels(list);
      setLoadedEmpty(list.length === 0);
    } catch (err) {
      setError(describeLoadError(err, provider));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (isClaudeCode) {
      writeBridgeToken(bridgeToken.trim() || null);
      writeAiSettings({ provider: CLAUDE_CODE_ID, model: null });
    } else {
      writeApiKey(provider, apiKey.trim() || null);
      writeAiSettings({ provider, model });
    }
    onSaved();
  };

  // zidl-bridge is published, so npx resolves it anywhere. VITE_ZIDL_BRIDGE_CMD
  // overrides it when running an unreleased bridge from a checkout.
  const runner =
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_ZIDL_BRIDGE_CMD ??
    "npx zidl-bridge";
  const command = runner;
  const copyCommand = () => {
    try {
      void navigator.clipboard?.writeText(command);
    } catch {
      /* clipboard not available; the field itself is still selectable */
    }
  };

  return (
    <div className={styles.connect} data-testid="zidl-connect-model">
      <Form layout="vertical" size="small" component="div">
        <Form.Item label="Provider" style={{ marginBottom: 10 }}>
          <Select
            aria-label="Provider"
            value={provider}
            onChange={(id: ProviderId) => {
              setProvider(id);
              setApiKey(readApiKey(id) ?? "");
              setBridgeToken(readBridgeToken() ?? "");
              setModels([]);
              setLoadedEmpty(false);
              setModel(null);
              setError(null);
            }}
            options={localApp ? PROVIDER_OPTIONS : KEY_PROVIDER_OPTIONS}
          />
        </Form.Item>

        {!localApp && (
          <Alert
            type="info"
            showIcon
            data-testid="zidl-claude-code-local-only"
            style={{ marginBottom: 10 }}
            message="To use Claude Code, run this app on localhost."
            description="Claude Code connects through the Zidl bridge on your machine, so it is available only while the app is served from localhost over plain http."
          />
        )}

        {isClaudeCode ? (
          <>
            <Form.Item
              label="Run this inside the repo you are running Zidl from"
              style={{ marginBottom: 10 }}
              extra="Starts the local bridge that lets Zidl drive your Claude Code install."
            >
              <Space.Compact style={{ width: "100%" }}>
                <Input aria-label="Bridge command" readOnly value={command} />
                <Button aria-label="Copy command" onClick={copyCommand}>
                  Copy
                </Button>
              </Space.Compact>
            </Form.Item>

            <Form.Item label="Bridge token" style={{ marginBottom: 10 }} extra="Printed by the bridge when it starts.">
              <Input
                aria-label="Bridge token"
                placeholder="Paste the token here"
                value={bridgeToken}
                onChange={(e) => setBridgeToken(e.target.value)}
              />
            </Form.Item>

            {bridgeStatus === "unreachable" ? (
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 10 }}
                message="No bridge on 127.0.0.1:4319"
                description="Nothing answered for ten seconds. Run the command above inside the repo you are running Zidl from, then retry."
                action={
                  <Button size="small" onClick={() => setRetry((n) => n + 1)}>
                    Retry
                  </Button>
                }
              />
            ) : bridgeStatus === "no_claude" ? (
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 10 }}
                message="Claude Code isn't installed"
                description={
                  <>
                    The bridge is running, but no `claude` was found on its PATH.{" "}
                    <a href="https://claude.com/claude-code" target="_blank" rel="noreferrer">
                      Install Claude Code
                    </a>{" "}
                    and restart the bridge.
                  </>
                }
              />
            ) : (
              <Typography.Text
                type={bridgeStatus === "ready" ? "success" : "secondary"}
                style={{ fontSize: 12, display: "block", marginBottom: 10 }}
              >
                {bridgeStatus === "no_token" &&
                  "Run the command above inside your repo, then paste the token it prints below."}
                {bridgeStatus === "waiting" && "Waiting for the bridge…"}
                {bridgeStatus === "needs_token" && "Bridge found — paste the token it printed on startup."}
                {bridgeStatus === "ready" &&
                  `Connected. Claude Code ${claudeVersion ?? ""} ready in ${bridgeRepo ?? "your repo"}.`}
              </Typography.Text>
            )}

            <Space size={8} style={{ marginBottom: 10 }}>
              <Button size="small" type="primary" disabled={bridgeStatus !== "ready"} onClick={save}>
                Save
              </Button>
            </Space>
          </>
        ) : (
          <>
            <Form.Item
              label="API key"
              style={{ marginBottom: 10 }}
              extra="Stored in this browser only, and sent only to the provider. Any script on this page can read it, so prefer a key with a spend limit."
            >
              <Input.Password aria-label="API key" placeholder={hint} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
            </Form.Item>

            {models.length > 0 && (
              <Form.Item label="Model" style={{ marginBottom: 10 }}>
                <Select
                  aria-label="Model"
                  value={model ?? undefined}
                  onChange={setModel}
                  options={models.map((m) => ({ value: m.id, label: m.name }))}
                />
              </Form.Item>
            )}

            <Space size={8} style={{ marginBottom: 10 }}>
              <Button size="small" loading={busy} disabled={!apiKey.trim()} onClick={() => void load()}>
                Load models
              </Button>
              <Button size="small" type="primary" disabled={!apiKey.trim() || !model} onClick={save}>
                Save
              </Button>
            </Space>

            {loadedEmpty && (
              <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 10 }}>
                That key worked, but the provider returned no models to choose from.
              </Typography.Text>
            )}

            {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 10 }} />}

            <Form.Item label="Repo folder" style={{ marginBottom: 0 }}>
              {workspace.status === "unsupported" ? (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  This browser cannot grant folder access, so chat runs without code access. Chrome or Edge can edit files.
                </Typography.Text>
              ) : workspace.status === "needs_confirmation" ? (
                <ConfirmFolder workspace={workspace} />
              ) : workspace.status === "ready" ? (
                // The picker closes without a word, so say the grant landed —
                // and leave the door open: the first pick is rarely the last.
                <Space orientation="vertical" size={6}>
                  <Typography.Text type="success" style={{ fontSize: 12 }}>
                    Repo folder granted — editing {workspace.folderName}.
                  </Typography.Text>
                  <Space size={8}>
                    <Button size="small" onClick={() => void workspace.grant()}>
                      Change folder
                    </Button>
                    {workspace.error && (
                      <Typography.Text type="danger" style={{ fontSize: 12 }}>
                        {workspace.error}
                      </Typography.Text>
                    )}
                  </Space>
                </Space>
              ) : (
                <Space size={8}>
                  <Button size="small" onClick={() => void (workspace.status === "needs_permission" ? workspace.reconnect() : workspace.grant())}>
                    {workspace.status === "needs_permission" ? "Reconnect folder" : "Grant repo folder"}
                  </Button>
                  {workspace.error && (
                    <Typography.Text type="danger" style={{ fontSize: 12 }}>
                      {workspace.error}
                    </Typography.Text>
                  )}
                </Space>
              )}
            </Form.Item>
          </>
        )}
      </Form>
    </div>
  );
}
