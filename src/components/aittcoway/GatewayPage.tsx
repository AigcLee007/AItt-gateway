import {
  checkStore,
  boundId,
  validateTarget,
  matchesLogin,
  type Target,
} from "./officialBindings";
import { OfficialAccounts } from "./OfficialAccounts";
import { poolEvent, beginManualSwitch } from "./CodexPool";
import { DesktopPanel, isDesktop, protectSwitch } from "./DesktopPanel";
import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Eye,
  EyeOff,
  CircleDollarSign,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Waypoints,
} from "lucide-react";
import { parse } from "smol-toml";
import { AppPageHeader } from "@/components/shell/AppPageHeader";
import { AppGlyph } from "@/components/shell/AppGlyph";
import { providersApi } from "@/lib/api/providers";
import { settingsApi } from "@/lib/api/settings";
import { authGetStatus, type AuthCenterTarget } from "@/lib/api/auth";
import type { FetchedModel } from "@/lib/api/model-fetch";
import {
  fetchAittcowayModels,
  modelListError,
} from "@/lib/aittcowayConnection";
import { aittcowayApi } from "@/lib/api/aittcoway";
import {
  AITTCO_BASE_URL,
  AITTCO_TOKEN_URL,
  AITTCO_TOPUP_URL,
  AITTCO_CLAUDE_DESKTOP_ROUTES,
  buildAittcowayProvider,
  codexMenuModels,
  type AittcowayApp,
} from "@/lib/aittcoway";
import type { Provider } from "@/types";
import { isAittcowayProvider } from "@/config/aittcowayProduct";
import { extractErrorMessage } from "@/utils/errorUtils";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import "./gateway.css";

const CLIENTS = [
  { id: "codex", name: "Codex", official: "ChatGPT", auth: "codex_oauth" },
  {
    id: "claude-desktop",
    name: "Claude Desktop",
    official: "Claude",
    auth: null,
  },
  {
    id: "claude",
    name: "Claude Code",
    official: "Claude",
    auth: "claude_official",
  },
  { id: "gemini", name: "Gemini CLI", official: "Google", auth: null },
  {
    id: "workbuddy",
    name: "WorkBuddy",
    official: "WorkBuddy",
    auth: "workbuddy_account",
  },
] as const;
type ClientId = AittcowayApp;
type Section = "clients" | "accounts" | "models";
type ClientState = {
  provider?: Provider;
  current: string;
  model: string;
  officialAccount?: string;
  managed?: boolean;
  installed?: boolean;
  version?: string;
  error?: string;
  checked?: string;
};
type ClientStates = Partial<Record<ClientId, ClientState>>;
const OFFICIAL_IDS: Partial<Record<ClientId, string>> = {
  codex: "codex-official",
  claude: "claude-official",
  "claude-desktop": "claude-desktop-official",
  gemini: "gemini-official",
};

function savedModel(provider: Provider | undefined, app: ClientId): string {
  if (!provider) return "";
  const config = provider.settingsConfig;
  if (app === "workbuddy") return String(config.models?.[0]?.id ?? "");
  if (app === "codex") {
    try {
      return String(parse(config.config).model ?? "");
    } catch {
      return "";
    }
  }
  if (app === "claude-desktop")
    return (
      provider.meta?.claudeDesktopModelRoutes?.[AITTCO_CLAUDE_DESKTOP_ROUTES[0]]
        ?.model ?? ""
    );
  return String(
    config.env?.[app === "gemini" ? "GEMINI_MODEL" : "ANTHROPIC_MODEL"] ?? "",
  );
}
function savedKey(provider: Provider | undefined, app: ClientId): string {
  const config = provider?.settingsConfig;
  if (!config) return "";
  if (app === "workbuddy") return String(config.apiKey ?? "");
  if (app === "codex") return String(config.auth?.OPENAI_API_KEY ?? "");
  return String(
    config.env?.[
      app === "gemini" ? "GEMINI_API_KEY" : "ANTHROPIC_AUTH_TOKEN"
    ] ?? "",
  );
}

export function GatewayPage({
  onManage,
  onManageOfficial,
  onRestore,
}: {
  onManage: (app: ClientId) => void;
  onManageOfficial: (target: AuthCenterTarget) => void;
  onRestore?: () => void;
}) {
  const native = isTauri();
  const queryClient = useQueryClient();
  const [section, setSection] = useState<Section>("clients");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<FetchedModel[]>([]);
  const [states, setStates] = useState<ClientStates>({});
  const [modes, setModes] = useState<
    Partial<Record<ClientId, "relay" | "official">>
  >({});
  const [loading, setLoading] = useState(native);
  const [installing, setInstalling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [modelChecked, setModelChecked] = useState("");
  const [testPending, setTestPending] = useState<ClientId | null>(null);
  const [testing, setTesting] = useState<ClientId | null>(null);
  const [testError, setTestError] = useState("");
  const [testResults, setTestResults] = useState<
    Partial<Record<ClientId, number>>
  >({});
  const [guide, setGuide] = useState<Target | null>(null);
  const [confirmed, setConfirmed] = useState<Target | null>(null);
  const [pending, setPending] = useState<{
    app: ClientId;
    mode: "relay" | "official";
    launch?: boolean;
    target?: Target;
  } | null>(null);
  const mounted = useRef(true);
  const locked = useRef(false);
  const revision = useRef(0);
  const testSequence = useRef(0);
  const activeTestId = useRef<string | null>(null);
  const keyEdited = useRef(false);

  useEffect(() => {
    mounted.current = true;
    if (!native) return;
    let cancelled = false;
    async function load() {
      const rows = await Promise.all(
        CLIENTS.map(
          async ({ id, auth }): Promise<readonly [ClientId, ClientState]> => {
            try {
              const [providers, current] = await Promise.all([
                providersApi.getAll(id),
                providersApi.getCurrent(id),
              ]);
              const candidate = providers["aittcoway-" + id];
              const provider =
                candidate && isAittcowayProvider(id, candidate)
                  ? candidate
                  : undefined;
              let officialAccount: string | undefined;
              if (auth) {
                try {
                  const status = await authGetStatus(auth);
                  officialAccount = status.accounts.find(
                    (a) =>
                      a.id ===
                      (id === "codex"
                        ? boundId(providers[current])
                        : status.default_account_id),
                  )?.login;
                } catch {
                  /* Client configuration remains available when account status fails. */
                }
              }
              return [
                id,
                {
                  provider,
                  current,
                  model: savedModel(provider, id),
                  officialAccount,
                  managed: id === "codex" && !!boundId(providers[current]),
                  checked: new Date().toLocaleString(),
                },
              ] as const;
            } catch (error) {
              return [
                id,
                {
                  current: "",
                  model: "",
                  error: extractErrorMessage(error) || "读取配置失败",
                },
              ] as const;
            }
          },
        ),
      );
      if (cancelled) return;
      setStates((previous) =>
        Object.fromEntries(
          rows.map(([id, state]) => [id, { ...previous[id], ...state }]),
        ),
      );
      setModes(
        Object.fromEntries(
          rows.map(([id, state]) => [
            id,
            state.managed ||
            (OFFICIAL_IDS[id] && state.current === OFFICIAL_IDS[id])
              ? "official"
              : "relay",
          ]),
        ),
      );
      if (!keyEdited.current)
        setApiKey(
          rows
            .map(([id, state]) => savedKey(state.provider, id))
            .find(Boolean) ?? "",
        );
      setLoading(false);
    }
    void load();
    void settingsApi
      .getToolVersions(["claude", "gemini"])
      .then((rows) => {
        if (cancelled) return;
        setStates((previous) => {
          const next = { ...previous };
          for (const row of rows) {
            const id = row.name as ClientId;
            if (!["codex", "claude", "gemini"].includes(id)) continue;
            next[id] = {
              current: "",
              model: "",
              ...next[id],
              installed: !!row.version || row.installed_but_broken,
              version: row.version ?? undefined,
            };
          }
          return next;
        });
      })
      .catch(() => {});
    void settingsApi
      .isDesktopAppInstalled("workbuddy")
      .then((installed) => {
        if (!cancelled)
          setStates((p) => ({
            ...p,
            workbuddy: { current: "", model: "", ...p.workbuddy, installed },
          }));
      })
      .catch(() => {});
    void providersApi
      .getClaudeDesktopStatus()
      .then((status) => {
        if (!cancelled)
          setStates((p) => ({
            ...p,
            "claude-desktop": {
              current: "",
              model: "",
              ...p["claude-desktop"],
              installed: status.installed,
            },
          }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      mounted.current = false;
      if (activeTestId.current) {
        void aittcowayApi.cancelCall(activeTestId.current).catch(() => {});
      }
    };
  }, [native]);

  function safeError(error: unknown) {
    const message = extractErrorMessage(error) || "操作失败，请重试";
    return apiKey.trim()
      ? message.split(apiKey.trim()).join("••••••")
      : message;
  }
  async function loadModels() {
    if (!native || locked.current || !apiKey.trim()) return;
    locked.current = true;
    setBusy(true);
    setNotice("");
    const currentRevision = revision.current;
    try {
      const result = await fetchAittcowayModels(apiKey);
      if (!mounted.current || currentRevision !== revision.current) return;
      setModels(result);
      if (result.length) {
        setStates((prev) => {
          const next = { ...prev };
          for (const id of ["codex", "claude-desktop"] as const) {
            const suggested = result.find((m) =>
              id === "codex"
                ? /^(gpt-|codex)/i.test(m.id)
                : /^claude-/i.test(m.id),
            );
            if (suggested && !prev[id]?.model)
              next[id] = { current: "", ...prev[id], model: suggested.id };
          }
          return next;
        });
      }
      setModelChecked(new Date().toLocaleString());
      setNotice(
        result.length
          ? "模型列表已更新。下一步请前往「客户端」确认模型并启动。"
          : "模型列表为空，请检查密钥权限。",
      );
    } catch (error) {
      if (mounted.current && currentRevision === revision.current) {
        setModels([]);
        setModelChecked("");
        setNotice(modelListError(error));
      }
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function runCallTest(app: ClientId) {
    if (locked.current || !native) return;
    const model = states[app]?.model.trim();
    const key = apiKey.trim();
    if (!model || !key) return;
    locked.current = true;
    setBusy(true);
    setTesting(app);
    setNotice("");
    setTestError("");
    const requestId = `aittcoway-${Date.now()}-${++testSequence.current}`;
    activeTestId.current = requestId;
    const currentRevision = revision.current;
    try {
      const result = await aittcowayApi.testCall(requestId, app, model, key);
      if (
        !mounted.current ||
        currentRevision !== revision.current ||
        activeTestId.current !== requestId
      )
        return;
      setTestResults((previous) => ({
        ...previous,
        [app]: result.responseTimeMs,
      }));
      setNotice(
        `${CLIENTS.find((client) => client.id === app)?.name} 收到模型回复，用时 ${result.responseTimeMs} ms。此状态只表示中转站 API 请求成功。`,
      );
      setTestPending(null);
    } catch (error) {
      if (
        mounted.current &&
        currentRevision === revision.current &&
        activeTestId.current === requestId
      ) {
        setTestResults((previous) => ({ ...previous, [app]: undefined }));
        if (safeError(error) === "连接测试已取消") {
          setNotice("连接测试已取消。");
          setTestPending(null);
        } else {
          setTestError(safeError(error));
        }
      }
    } finally {
      if (activeTestId.current === requestId) {
        activeTestId.current = null;
        locked.current = false;
        if (mounted.current) {
          setTesting(null);
          setBusy(false);
        }
      }
    }
  }
  async function cancelCallTest() {
    const requestId = activeTestId.current;
    if (!requestId) return;
    try {
      const cancelled = await aittcowayApi.cancelCall(requestId);
      if (!cancelled || !mounted.current) return;
    } catch {
      if (mounted.current && activeTestId.current === requestId) {
        setTestError("取消请求失败，请稍后重试。");
      }
      return;
    }
    if (activeTestId.current === requestId) {
      activeTestId.current = null;
      locked.current = false;
      setTesting(null);
      setBusy(false);
      setNotice("连接测试已取消。");
      setTestPending(null);
    }
  }
  useEffect(() => {
    function changed(event: Event) {
      const target = (event as CustomEvent<Target>).detail;
      setStates((p) => ({
        ...p,
        codex: {
          model: "",
          ...p.codex,
          current: target.providerId,
          managed: true,
          officialAccount: target.login,
        },
      }));
      setPending((p) => (p?.app === "codex" ? null : p));
      setNotice("账号池已更新 Codex 配置，请在客户端核对登录。");
    }
    window.addEventListener(poolEvent, changed);
    return () => window.removeEventListener(poolEvent, changed);
  }, []);
  async function apply() {
    if (!pending || locked.current || !native) return;
    const finish = pending.app === "codex" ? beginManualSwitch() : undefined;
    if (finish === null) {
      setPending(null);
      setNotice("账号池正在切换，请稍后再试。");
      return;
    }
    locked.current = true;
    setBusy(true);
    const { app, mode } = pending;
    try {
      if (app === "claude-desktop" && mode === "official")
        await providersApi.ensureClaudeDesktopOfficialProvider();
      const providers = await providersApi.getAll(app);
      const target = pending.target;
      if (target) await validateTarget(app, target, providers);
      if (target && app === "codex") await checkStore();
      let provider: Provider | undefined;
      let current = "";
      let warnings: string[] = [];
      const commit = async () => {
        let id: string;
        if (mode === "relay") {
          const previous = providers["aittcoway-codex"];
          const cached = previous?.settingsConfig.modelCatalog?.models;
          const modelIds = models.map(({ id }) => id);
          if (
            app === "codex" &&
            !modelIds.length &&
            savedKey(previous, app) === apiKey.trim() &&
            Array.isArray(cached)
          ) {
            for (const entry of cached) {
              if (typeof entry?.model === "string") modelIds.push(entry.model);
            }
          }
          provider = buildAittcowayProvider(
            app,
            apiKey,
            states[app]?.model ?? "",
            modelIds,
          );
          id = provider.id;
          const existing = providers[id];
          const saved = existing
            ? await providersApi.update(
                {
                  ...existing,
                  ...provider,
                  meta: { ...existing.meta, ...provider.meta },
                  settingsConfig: {
                    ...existing.settingsConfig,
                    ...provider.settingsConfig,
                    ...(provider.settingsConfig.env
                      ? {
                          env: {
                            ...existing.settingsConfig.env,
                            ...provider.settingsConfig.env,
                          },
                        }
                      : {}),
                  },
                },
                app,
              )
            : await providersApi.add(provider, app, false);
          if (!saved) throw new Error("配置保存失败");
        } else {
          id = target?.providerId ?? OFFICIAL_IDS[app] ?? "";
          if (!providers[id])
            throw new Error("请先在客户端设置中创建官方连接。");
        }
        if (target)
          await validateTarget(app, target, await providersApi.getAll(app));
        const result = await providersApi.switch(id, app);
        warnings = result.warnings;
        current = await providersApi.getCurrent(app);
        if (app === "workbuddy") {
          provider = (await providersApi.getAll(app))[id] ?? provider;
        }
        if (app !== "workbuddy" && current !== id)
          throw new Error("配置尚未启用，请检查客户端设置。");
        if (target && app === "codex" && !(await matchesLogin(target.id)))
          throw Error("无法核对 Codex 登录身份，已取消启动");
      };
      if (pending.launch && isDesktop(app)) {
        await protectSwitch(app, providers, commit, mode === "relay");
        if (
          target &&
          app === "codex" &&
          !(await matchesLogin(target.id).catch(() => false))
        )
          warnings.push(
            "客户端已启动，但无法再次确认登录身份，请在 Codex 核实账号后再使用。",
          );
        setModes((p) => ({ ...p, [app]: mode }));
      } else await commit();
      if (!mounted.current) return;
      if (app === "claude-desktop") {
        setConfirmed(null);
        setGuide(target ?? null);
      }
      if (app === "codex")
        void queryClient.invalidateQueries({ queryKey: ["aw-official"] });
      setStates((p) => ({
        ...p,
        [app]: {
          model: "",
          ...p[app],
          ...(app === "codex"
            ? {
                managed: !!boundId(providers[current]),
                officialAccount: target?.login,
              }
            : {}),
          ...(provider ? { provider } : {}),
          current,
          error: undefined,
          checked: new Date().toLocaleString(),
        },
      }));
      setNotice(
        warnings.length
          ? warnings.join("\n")
          : target && app === "claude-desktop"
            ? "Claude 已打开，请在客户端完成账号切换。"
            : target && app === "codex"
              ? "已用 " +
                target.login +
                " 的配置启动 Codex，请在桌面版核对邮箱。"
              : pending.launch
                ? "客户端已启动。请在客户端发送消息验证连接。"
                : app === "workbuddy"
                  ? "模型已添加。请在 WorkBuddy 模型菜单中选择对应模型。"
                  : "配置已启用，请重启客户端。实际调用尚未验证。",
      );
      setPending(null);
      await queryClient.invalidateQueries({ queryKey: ["providers"] });
    } catch (error) {
      if (mounted.current) {
        setPending(null);
        setNotice(safeError(error));
      }
    } finally {
      finish?.();
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const enabled = CLIENTS.filter(({ id }) =>
    id === "workbuddy"
      ? states[id]?.provider?.meta?.liveConfigManaged === true
      : !!states[id]?.provider && states[id]?.current === "aittcoway-" + id,
  ).length;
  const changeSection = (next: Section) => {
    setSection(next);
    setNotice("");
  };
  const accountPanel = (
    <section className="aw-panel">
      <div className="aw-section-title">
        <div>
          <h2>AITTCO 中转站</h2>
          <p>使用 api.aittco.com 的 API Key 获取模型并配置客户端。</p>
        </div>
        <ShieldCheck size={23} />
      </div>
      <label className="aw-label" htmlFor="aw-key">
        AITTCO API Key
      </label>
      <div className="aw-key-row">
        <div className="aw-secret">
          <input
            id="aw-key"
            type={showKey ? "text" : "password"}
            value={apiKey}
            autoComplete="off"
            spellCheck={false}
            placeholder="sk-…"
            disabled={busy}
            onChange={(event) => {
              keyEdited.current = true;
              revision.current++;
              setApiKey(event.target.value);
              setModels([]);
              setModelChecked("");
              setTestResults({});
              setNotice("");
            }}
          />
          <button
            aria-label={showKey ? "隐藏密钥" : "显示密钥"}
            disabled={busy}
            onClick={() => setShowKey(!showKey)}
          >
            {showKey ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        <button
          className="aw-primary"
          disabled={!native || busy || !apiKey.trim()}
          onClick={() => void loadModels()}
        >
          <RefreshCw size={16} />
          获取模型
        </button>
      </div>
      <p className="aw-hint">
        应用配置时，密钥将保存到本机客户端配置。获取模型不会写入客户端配置。
      </p>
      <div className="aw-station-links">
        <button
          className="aw-link"
          onClick={() => void settingsApi.openExternal(AITTCO_TOKEN_URL)}
        >
          管理 API Key <ArrowUpRight size={14} />
        </button>
        <button
          className="aw-link"
          onClick={() => void settingsApi.openExternal(AITTCO_TOPUP_URL)}
        >
          <CircleDollarSign size={15} /> 充值中心 <ArrowUpRight size={14} />
        </button>
      </div>
    </section>
  );

  return (
    <>
      <AppPageHeader
        title="连接工作台"
        icon={<Waypoints size={20} />}
        actions={
          <a
            className="aw-site-link"
            href={AITTCO_BASE_URL}
            target="_blank"
            rel="noreferrer"
          >
            打开中转站
            <ArrowUpRight size={15} />
          </a>
        }
      />
      <main id="main-content" className="aw-scroll">
        <div className="aw-page">
          <header className="aw-hero">
            <div>
              <span className="aw-eyebrow">Aittcoway</span>
              <h1>你的 AI 工作空间</h1>
              <p>连接常用客户端，管理模型与账号。</p>
            </div>
            <div className="aw-summary">
              <span className="aw-status-dot" />
              <strong>{enabled}</strong>
              <span>个客户端已启用中转站</span>
            </div>
          </header>
          <nav className="aw-tabs" aria-label="工作台页面">
            {(
              [
                ["clients", "客户端"],
                ["accounts", "账号与密钥"],
                ["models", "模型"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                disabled={installing}
                aria-current={section === id ? "page" : undefined}
                onClick={() => changeSection(id)}
              >
                {label}
              </button>
            ))}
          </nav>
          {!native && (
            <p className="aw-banner">界面预览 · 请在桌面版中应用配置。</p>
          )}
          {loading && <p role="status">读取连接状态</p>}
          {notice && (
            <p className="aw-banner" role="status">
              {notice}
            </p>
          )}
          {section === "clients" && (
            <>
              <div className="aw-section-title">
                <div>
                  <h2>客户端</h2>
                  <p>
                    安装客户端后，选择「官方账号」切换登录，或使用 API Key
                    连接中转站。
                  </p>
                </div>
                <button className="aw-link" onClick={onRestore}>
                  备份与恢复
                </button>
              </div>
              {!apiKey && !installing && (
                <button
                  className="aw-setup"
                  onClick={() => changeSection("accounts")}
                >
                  添加 AITTCO API Key <ArrowUpRight size={17} />
                </button>
              )}
              <div className="aw-clients-grid">
                {CLIENTS.map((client) => {
                  const state = states[client.id];
                  const mode = modes[client.id] ?? "relay";
                  const active =
                    client.id === "workbuddy"
                      ? state?.provider?.meta?.liveConfigManaged === true
                      : !!state?.provider &&
                        state.current === "aittcoway-" + client.id;
                  const official =
                    !!state?.managed ||
                    (!!OFFICIAL_IDS[client.id] &&
                      state?.current === OFFICIAL_IDS[client.id]);
                  return (
                    <article
                      className="aw-client-card"
                      data-testid="aw-client"
                      key={client.id}
                    >
                      <div className="aw-client-top">
                        <div className="aw-client-icon">
                          <AppGlyph app={client.id} size={26} />
                        </div>
                        <div>
                          <h3>{client.name}</h3>
                          {!isDesktop(client.id) && (
                            <span>
                              {state?.installed === undefined
                                ? "安装状态待确认"
                                : state.installed
                                  ? "已检测到安装"
                                  : "未检测到安装"}
                              {state?.version ? " · " + state.version : ""}
                            </span>
                          )}
                        </div>
                      </div>
                      {isDesktop(client.id) && (
                        <DesktopPanel
                          embedded
                          client={client.id}
                          busy={busy || loading}
                          installing={installing}
                          setInstalling={setInstalling}
                          active={active}
                          official={official}
                          ready={!!apiKey.trim() && !!state?.model.trim()}
                          request={(mode) =>
                            setPending({ app: client.id, mode, launch: true })
                          }
                          diagnose={async () => {
                            const current = await providersApi.getCurrent(
                              client.id,
                            );
                            if (
                              current === OFFICIAL_IDS[client.id] ||
                              (client.id === "codex" &&
                                boundId(
                                  (await providersApi.getAll("codex"))[current],
                                ))
                            )
                              return "已选择官方连接，请在客户端确认登录。";
                            if (current !== "aittcoway-" + client.id)
                              return "尚未启用中转站，请先应用配置。";
                            if (client.id === "claude-desktop") {
                              const live =
                                await providersApi.getClaudeDesktopStatus();
                              if (
                                !live.configured ||
                                !live.proxyRunning ||
                                live.missingRouteMappings ||
                                live.staleRawModels ||
                                !live.gatewayTokenConfigured
                              )
                                return "网关未就绪，请重新应用配置并保持 Aittcoway 运行。";
                            }
                            return "中转站配置已启用。可点击测试调用检查 API，最终请在客户端发送消息。";
                          }}
                        />
                      )}
                      <div
                        className="aw-mode"
                        role="group"
                        aria-label={client.name + " 接入方式"}
                      >
                        <button
                          aria-pressed={mode === "relay"}
                          disabled={busy || loading}
                          onClick={() =>
                            setModes((p) => ({ ...p, [client.id]: "relay" }))
                          }
                        >
                          AITTCO 中转站
                        </button>
                        <button
                          aria-pressed={mode === "official"}
                          disabled={busy || loading}
                          onClick={() =>
                            setModes((p) => ({ ...p, [client.id]: "official" }))
                          }
                        >
                          官方账号
                        </button>
                      </div>
                      {mode === "relay" ? (
                        <div className="aw-card-content">
                          <label
                            className="aw-label"
                            htmlFor={"aw-model-" + client.id}
                          >
                            模型
                          </label>
                          <input
                            className="aw-input"
                            id={"aw-model-" + client.id}
                            list="aw-models"
                            placeholder="选择或输入模型 ID"
                            value={state?.model ?? ""}
                            disabled={busy || loading}
                            onChange={(event) => {
                              const model = event.target.value;
                              setTestResults((previous) => ({
                                ...previous,
                                [client.id]: undefined,
                              }));
                              setStates((p) => ({
                                ...p,
                                [client.id]: {
                                  current: "",
                                  ...p[client.id],
                                  model,
                                },
                              }));
                            }}
                          />
                          <p className="aw-hint">
                            {client.id === "codex"
                              ? models.length
                                ? `应用后重启 Codex，可在模型菜单切换 ${
                                    codexMenuModels(
                                      state?.model ?? "",
                                      models.map((m) => m.id),
                                    ).length
                                  } 个模型。图片和向量模型可能无法对话。请使用中转站启动，官方账号会切回官方模型。`
                                : "点击「获取模型」同步 GPT、Gemini 和 Claude，应用后重启 Codex。"
                              : client.id === "workbuddy"
                                ? "添加后在 WorkBuddy 的模型菜单中选择。"
                                : client.id === "claude-desktop"
                                  ? "Sonnet、Opus、Haiku 使用所选模型。"
                                  : "选择与此客户端兼容的模型。"}
                          </p>
                        </div>
                      ) : isDesktop(client.id) ? (
                        <>
                          <OfficialAccounts
                            client={client.id}
                            busy={busy || loading || installing || !native}
                            current={state?.current ?? ""}
                            onProfilesChanged={() => setConfirmed(null)}
                            manage={() => onManageOfficial("codex_oauth")}
                            manualLogin={() =>
                              setPending({
                                app: "codex",
                                mode: "official",
                                launch: true,
                              })
                            }
                            choose={(target) =>
                              setPending({
                                app: client.id,
                                mode: "official",
                                target,
                                launch: true,
                              })
                            }
                          />
                          {client.id === "claude-desktop" &&
                            confirmed &&
                            official && (
                              <p className="aw-hint">
                                上次手动确认 · {confirmed.label}{" "}
                                {confirmed.login}
                              </p>
                            )}
                        </>
                      ) : (
                        <div className="aw-card-content">
                          <h4>{client.official} 账号</h4>
                          <p>在客户端完成官方登录</p>
                          <p className="aw-hint">
                            {state?.officialAccount ??
                              "账号状态以官方客户端为准"}
                          </p>
                        </div>
                      )}
                      <div className="aw-state-list">
                        <div>
                          <span>当前配置</span>
                          <strong>
                            {active
                              ? client.id === "workbuddy"
                                ? "中转站模型已添加"
                                : "中转站已启用"
                              : official
                                ? "官方配置已启用"
                                : state?.provider
                                  ? "配置已保存"
                                  : state?.current
                                    ? "已有其他配置"
                                    : "尚未配置"}
                          </strong>
                        </div>
                        <div>
                          <span>当前模型</span>
                          <span>
                            {active
                              ? savedModel(state?.provider, client.id) ||
                                "未指定"
                              : official
                                ? "由官方客户端选择"
                                : "尚未启用中转站模型"}
                          </span>
                        </div>
                        <div>
                          <span>最近检查</span>
                          <span>{state?.checked ?? "尚未检查"}</span>
                        </div>
                        <div>
                          <span>API 请求测试</span>
                          <span>
                            {mode !== "relay" ||
                            testResults[client.id] === undefined
                              ? "尚未验证"
                              : `收到回复 · ${testResults[client.id]} ms`}
                          </span>
                        </div>
                        <div>
                          <span>客户端实测</span>
                          <span>尚未验证</span>
                        </div>
                      </div>
                      {state?.error && (
                        <p className="aw-error" role="alert">
                          {state.error}
                        </p>
                      )}
                      <div className="aw-client-bottom">
                        <button
                          className="aw-link"
                          disabled={busy}
                          onClick={() => onManage(client.id)}
                        >
                          配置详情
                        </button>
                        {mode === "relay" && (
                          <button
                            className="aw-link"
                            disabled={
                              !native ||
                              busy ||
                              !apiKey.trim() ||
                              !state?.model.trim()
                            }
                            onClick={() => {
                              setTestError("");
                              setTestPending(client.id);
                            }}
                          >
                            <Sparkles size={15} /> 测试调用
                          </button>
                        )}
                        {isDesktop(client.id) && mode === "relay" && (
                          <button
                            className="aw-link"
                            disabled={
                              !native ||
                              busy ||
                              loading ||
                              installing ||
                              !apiKey.trim() ||
                              !state?.model.trim()
                            }
                            onClick={() => setPending({ app: client.id, mode })}
                          >
                            应用配置
                          </button>
                        )}
                        {!(client.id === "codex" && mode === "official") && (
                          <button
                            className="aw-primary"
                            disabled={
                              !native ||
                              busy ||
                              installing ||
                              loading ||
                              (mode === "relay" &&
                                (!apiKey.trim() || !state?.model.trim()))
                            }
                            onClick={() => {
                              if (
                                mode === "official" &&
                                client.id === "workbuddy"
                              )
                                onManageOfficial("workbuddy_account");
                              else
                                setPending({
                                  app: client.id,
                                  mode,
                                  launch: isDesktop(client.id),
                                });
                            }}
                          >
                            {isDesktop(client.id)
                              ? mode === "relay"
                                ? "应用并启动"
                                : "启动官方客户端"
                              : mode === "official"
                                ? client.id === "workbuddy"
                                  ? "管理账号"
                                  : "切换官方配置"
                                : "应用配置"}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
          {section === "accounts" && (
            <div className="aw-stack">
              {accountPanel}
              <section className="aw-panel">
                <div className="aw-section-title">
                  <div>
                    <h2>官方账号</h2>
                    <p>各客户端的订阅和额度由对应官方平台管理。</p>
                  </div>
                </div>
                {CLIENTS.map((client) => (
                  <div className="aw-account-row" key={client.id}>
                    <AppGlyph app={client.id} size={23} />
                    <div>
                      <strong>{client.name}</strong>
                      <p>
                        {states[client.id]?.officialAccount ??
                          "在客户端完成官方登录"}
                      </p>
                    </div>
                    <button
                      className="aw-secondary"
                      onClick={() =>
                        client.id === "claude-desktop"
                          ? (setModes((p) => ({
                              ...p,
                              "claude-desktop": "official",
                            })),
                            changeSection("clients"))
                          : client.auth
                            ? onManageOfficial(client.auth)
                            : onManage(client.id)
                      }
                    >
                      管理账号
                    </button>
                  </div>
                ))}
              </section>
            </div>
          )}
          {section === "models" && (
            <div className="aw-stack">
              {accountPanel}
              <section className="aw-panel">
                <div className="aw-section-title">
                  <div>
                    <h2>可用模型</h2>
                    <p>
                      {modelChecked
                        ? "最近获取 " + modelChecked
                        : "输入密钥并获取模型列表"}
                    </p>
                  </div>
                  <span>{models.length} 个</span>
                </div>
                {models.length > 0 && (
                  <button
                    className="aw-primary"
                    disabled={busy || loading}
                    onClick={() => {
                      setModes((p) => ({ ...p, codex: "relay" }));
                      setStates((p) => {
                        const old = p.codex?.model;
                        const model =
                          models.find((m) => m.id === old)?.id ??
                          models.find((m) => /^gpt-/i.test(m.id))?.id ??
                          models[0].id;
                        return {
                          ...p,
                          codex: { current: "", ...p.codex, model },
                        };
                      });
                      changeSection("clients");
                      setNotice(
                        "已选择 Codex 中转站。请在 Codex 卡片点击「应用并启动」，官方账号仅使用官方模型。",
                      );
                    }}
                  >
                    在 Codex 中配置全部模型
                  </button>
                )}
                {models.length ? (
                  <ul className="aw-model-list">
                    {models.map((model) => (
                      <li key={model.id}>
                        <code>{model.id}</code>
                        <button
                          className="aw-link"
                          onClick={() => {
                            const id = /^claude-/i.test(model.id)
                              ? "claude-desktop"
                              : /^(gpt-|codex|gemini-)/i.test(model.id)
                                ? "codex"
                                : null;
                            if (id) {
                              setModes((p) => ({ ...p, [id]: "relay" }));
                              setStates((p) => ({
                                ...p,
                                [id]: {
                                  current: "",
                                  ...p[id],
                                  model: model.id,
                                },
                              }));
                              setTestResults((p) => ({
                                ...p,
                                [id]: undefined,
                              }));
                            }
                            changeSection("clients");
                          }}
                        >
                          配置客户端
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="aw-empty">
                    获取模型后，可在客户端页面选择使用。
                  </div>
                )}
              </section>
            </div>
          )}
          <datalist id="aw-models">
            {models.map((model) => (
              <option key={model.id} value={model.id} />
            ))}
          </datalist>
          <footer className="aw-footer">
            <span>api.aittco.com</span>
            <span>配置保存在本机</span>
          </footer>
        </div>
      </main>
      <Dialog
        open={!!pending}
        onOpenChange={(open) => {
          if (!open && !busy) setPending(null);
        }}
      >
        {pending && (
          <DialogContent className="aw-confirm" aria-describedby={undefined}>
            <DialogTitle>
              {pending.launch ? "切换并启动客户端" : "确认应用配置"}
            </DialogTitle>
            <p>
              将修改 {CLIENTS.find((client) => client.id === pending.app)?.name}{" "}
              的连接配置。
            </p>
            <dl>
              <dt>接入方式</dt>
              <dd>{pending.mode === "relay" ? "AITTCO 中转站" : "官方账号"}</dd>
              {pending.target && (
                <>
                  <dt>目标账号</dt>
                  <dd>
                    {pending.target.label} {pending.target.login}
                  </dd>
                </>
              )}
              {pending.mode === "relay" && (
                <>
                  <dt>服务地址</dt>
                  <dd>{AITTCO_BASE_URL}</dd>
                  <dt>模型</dt>
                  <dd>{states[pending.app]?.model}</dd>
                </>
              )}
            </dl>
            <p className="aw-hint">
              {pending.target && pending.app === "claude-desktop"
                ? "请保存任务。将重启 Claude Desktop，需在客户端内选择工作区或退出并登录目标邮箱。"
                : pending.launch
                  ? "请先保存任务。将备份配置，尝试正常退出并重新启动客户端。若仍在托盘运行，请手动退出。官方账号可能需要重新登录。"
                  : "应用后请重启客户端。设置的数据页面提供数据库恢复和原始配置备份目录入口。"}
            </p>
            <button
              className="aw-link"
              disabled={busy}
              onClick={() => {
                setPending(null);
                onRestore?.();
              }}
            >
              查看备份与恢复
            </button>
            <div className="aw-dialog-actions">
              <button
                autoFocus
                className="aw-secondary"
                disabled={busy}
                onClick={() => setPending(null)}
              >
                取消
              </button>
              <button
                className="aw-primary"
                disabled={busy}
                onClick={() => void apply()}
              >
                {busy
                  ? "正在应用"
                  : pending.launch
                    ? "确认切换并启动"
                    : "确认应用"}
              </button>
            </div>
          </DialogContent>
        )}
      </Dialog>
      <Dialog
        open={!!guide}
        onOpenChange={(open) => {
          if (!open) setGuide(null);
        }}
      >
        {guide && (
          <DialogContent className="aw-confirm" aria-describedby={undefined}>
            <DialogTitle>在 Claude Desktop 完成切换</DialogTitle>
            <p>
              目标账号 · {guide.label} {guide.login}
            </p>
            <p>
              点击 Claude
              左下角头像。同一邮箱可直接选择相应工作区。不同邮箱请退出当前账号，再用目标邮箱登录。登录后核对邮箱和工作区。
            </p>
            <p className="aw-hint">
              Aittcoway 无法读取 Claude 当前会话。此确认只作本次使用记录。
            </p>
            <div className="aw-dialog-actions">
              <button className="aw-secondary" onClick={() => setGuide(null)}>
                暂不确认
              </button>
              <button
                className="aw-primary"
                onClick={() => {
                  setConfirmed(guide);
                  setGuide(null);
                  setNotice("已记录手动确认，实际登录以 Claude 为准。");
                }}
              >
                我已核对并切换
              </button>
            </div>
          </DialogContent>
        )}
      </Dialog>
      <Dialog
        open={!!testPending}
        onOpenChange={(open) => {
          if (!open && !busy) setTestPending(null);
        }}
      >
        {testPending && (
          <DialogContent className="aw-confirm" aria-describedby={undefined}>
            <DialogTitle>确认发送最小测试请求</DialogTitle>
            <p>
              将向 AITTCO 中转站发送一条短请求，使用所选模型并最多请求 16
              个输出令牌。
            </p>
            <dl>
              <dt>客户端协议</dt>
              <dd>
                {CLIENTS.find((client) => client.id === testPending)?.name}
              </dd>
              <dt>模型</dt>
              <dd>{states[testPending]?.model}</dd>
              <dt>目的地</dt>
              <dd>{AITTCO_BASE_URL}</dd>
            </dl>
            <p className="aw-hint">
              请求可能计费，取消后已产生的费用仍由站点结算。测试使用工作台中填写的密钥和模型，客户端配置无需保存。
            </p>
            {testError && (
              <p className="aw-error" role="alert">
                {testError}
              </p>
            )}
            <div className="aw-dialog-actions">
              <button
                className="aw-secondary"
                disabled={busy && !testing}
                onClick={() =>
                  testing ? void cancelCallTest() : setTestPending(null)
                }
              >
                {testing ? "取消测试" : "取消"}
              </button>
              <button
                className="aw-primary"
                disabled={busy}
                onClick={() => void runCallTest(testPending)}
              >
                {testing ? "正在等待模型回复" : "发送测试请求"}
              </button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
