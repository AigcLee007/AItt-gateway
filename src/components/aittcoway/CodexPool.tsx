import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { authGetStatus } from "@/lib/api/auth";
import { providersApi } from "@/lib/api/providers";
import { settingsApi } from "@/lib/api/settings";
import { proxyApi } from "@/lib/api/proxy";
import { subscriptionApi } from "@/lib/api/subscription";
import type { SubscriptionQuota } from "@/types/subscription";
import {
  boundId,
  checkStore,
  matchesLogin,
  readProfiles,
  validateTarget,
  type Target,
} from "./officialBindings";
import { protectSwitch } from "./DesktopPanel";

type Availability = "ready" | "empty" | "unknown" | "expired";
type Result = {
  states: Record<string, Availability>;
  message: string;
  switched?: Target;
};
export function quotaState(
  q: Pick<SubscriptionQuota, "success" | "credentialStatus" | "tiers">,
): Availability {
  if (q.credentialStatus === "expired") return "expired";
  if (
    !q.success ||
    q.credentialStatus !== "valid" ||
    !q.tiers.length ||
    q.tiers.some(
      (t) =>
        !Number.isFinite(t.utilization) ||
        t.utilization < 0 ||
        t.utilization > 100,
    )
  )
    return "unknown";
  if (q.tiers.some((t) => t.utilization === 100)) return "empty";
  return "ready";
}
export const poolEvent = "aittcoway:codex-pool-switched";
const key = "aittcoway.codex.pool.v1";
let manual = false,
  switching = false,
  generation = 0;
export function beginManualSwitch() {
  if (switching || manual) return null;
  manual = true;
  generation++;
  return () => {
    manual = false;
  };
}
class AutomaticSwitchFailure extends Error {}
async function direct() {
  const state = await proxyApi.getAppMode("codex");
  return state.mode === "direct" && state.attached === false;
}
export async function checkPool(
  client: QueryClient,
  valid: () => boolean,
): Promise<Result> {
  const states: Result["states"] = {};
  const stop = (message: string) => ({ states, message });
  if (!valid() || manual) return stop("等待手动操作完成");
  if ((await settingsApi.get()).officialQuotaManualOnly)
    return stop("已暂停，请在授权中心开启自动查询额度。");
  if (!(await direct())) return stop("路由或聚合模式下暂停，仅支持直连。");
  const [cards, old, status] = await Promise.all([
    providersApi.getAll("codex"),
    providersApi.getCurrent("codex"),
    authGetStatus("codex_oauth"),
  ]);
  const active = boundId(cards[old]);
  if (!active) return stop("请先在下方选择官方账号并启动。");
  const order = readProfiles("codex").map((p) => p.id);
  const rank = (id: string) =>
    order.includes(id) ? order.indexOf(id) : Infinity;
  const targets: Target[] = [];
  for (const a of status.accounts) {
    const card = Object.values(cards).find((p) => boundId(p) === a.id);
    if (!card) continue;
    if (a.reauth_required || a.requires_reauth) {
      states[a.id] = "expired";
      continue;
    }
    targets.push({ id: a.id, login: a.login, providerId: card.id, label: "" });
  }
  targets.sort((a, b) => rank(a.id) - rank(b.id));
  if (!targets.some((t) => t.id === active))
    return stop("当前账号需重新授权。");
  for (const t of targets) {
    if (!valid()) return stop("已取消检查");
    try {
      const q = await subscriptionApi.getCodexOauthQuota(t.id);
      states[t.id] = quotaState(q);
      client.setQueryData(["codex_oauth", "quota", t.id], q);
    } catch {
      states[t.id] = "unknown";
    }
  }
  if (states[active] !== "empty")
    return stop(
      states[active] === "ready"
        ? targets.some((t) => t.id !== active && states[t.id] === "ready")
          ? "当前账号可用，备用账号就绪。"
          : "当前账号可用，暂无可用备用账号。"
        : "当前账号额度无法确认，暂不切换。",
    );
  const next = targets.find((t) => t.id !== active && states[t.id] === "ready");
  if (!next) return stop("额度已用完，暂无可用备用账号，恢复后自动重查。");
  const unchanged = async () =>
    valid() &&
    !manual &&
    (await direct()) &&
    (await providersApi.getCurrent("codex")) === old &&
    (await matchesLogin(active)) &&
    valid();
  if (!(await unchanged())) return stop("登录或连接已变化，未切换。");
  await checkStore();
  await validateTarget("codex", next, await providersApi.getAll("codex"));
  if (!valid() || manual || switching) return stop("已取消检查");
  switching = true;
  publish({ message: "正在核对登录并切换…" });
  try {
    const changed = await protectSwitch(
      "codex",
      cards,
      async () => {
        await validateTarget("codex", next, await providersApi.getAll("codex"));
        if (!(await unchanged())) throw Error("账号状态已变化");
        await providersApi.switch(next.providerId, "codex");
        if (
          (await providersApi.getCurrent("codex")) !== next.providerId ||
          !(await matchesLogin(next.id))
        )
          throw Error("目标登录身份不匹配");
      },
      false,
      { expected: old, canProceed: unchanged },
    );
    if (!changed) return stop("等待 Codex 运行且登录与当前配置一致后再切换。");
    const verified = await matchesLogin(next.id).catch(() => false);
    return {
      states,
      switched: next,
      message: verified
        ? "已切换到 " + next.login
        : "已重启，请在 Codex 内核对实际登录。",
    };
  } catch (error) {
    const detail =
      error instanceof Error && error.message.includes("恢复")
        ? error.message
        : "请确认 Codex 可以正常退出并重启。";
    throw new AutomaticSwitchFailure("切换失败，已关闭自动切换。" + detail);
  } finally {
    switching = false;
  }
}

type Snapshot = {
  enabled: boolean;
  checking: boolean;
  states: Result["states"];
  message: string;
  last?: string;
};
function readEnabled() {
  try {
    return localStorage.getItem(key) === "on";
  } catch {
    return false;
  }
}
let snapshot: Snapshot = {
  enabled: readEnabled(),
  checking: false,
  states: {},
  message: "",
};
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function publish(p: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...p };
  listeners.forEach((fn) => fn());
}
export function usePool() {
  return useSyncExternalStore(subscribe, () => snapshot);
}
let refresh: (() => void) | undefined;
function toggle(enabled: boolean) {
  if (switching) return;
  try {
    localStorage.setItem(key, enabled ? "on" : "off");
  } catch {
    publish({ message: "无法保存开关，请检查本机存储。" });
    return;
  }
  generation++;
  publish({ enabled, states: {}, message: "", last: undefined });
}
export function CodexPoolMonitor() {
  const client = useQueryClient();
  const { enabled } = usePool();
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    let disposed = false;
    const run = async () => {
      if (disposed || manual || snapshot.checking) return;
      const id = generation;
      const valid = () => !disposed && id === generation && snapshot.enabled;
      publish({ checking: true });
      try {
        const result = await checkPool(client, valid);
        if (result.switched) {
          window.dispatchEvent(
            new CustomEvent(poolEvent, { detail: result.switched }),
          );
          void client.invalidateQueries({ queryKey: ["providers"] });
          void client.invalidateQueries({ queryKey: ["aw-official"] });
        }
        if (valid())
          publish({
            states: result.states,
            message: result.message,
            last: result.switched
              ? new Date().toLocaleTimeString() + " · " + result.message
              : snapshot.last,
          });
      } catch (e) {
        if (valid() && e instanceof AutomaticSwitchFailure) {
          toggle(false);
          publish({ message: e.message });
        } else if (valid())
          publish({
            states: {},
            message: "无法检查账号，请核对授权、登录存储和网络。",
          });
      } finally {
        publish({ checking: false });
      }
    };
    refresh = () => void run();
    const timer = window.setInterval(refresh, 120000);
    queueMicrotask(refresh);
    return () => {
      disposed = true;
      refresh = undefined;
      window.clearInterval(timer);
    };
  }, [enabled, client]);
  return null;
}
export function PoolControls({ busy }: { busy: boolean }) {
  const pool = usePool();
  return (
    <div className="aw-identity">
      <div className="aw-package">
        <strong>官方账号池</strong>
        <button
          type="button"
          role="switch"
          aria-label="官方账号池"
          aria-checked={pool.enabled}
          className={pool.enabled ? "aw-primary" : "aw-link"}
          disabled={busy || switching}
          onClick={() => toggle(!pool.enabled)}
        >
          {pool.enabled ? "关闭自动切换" : "开启自动切换"}
        </button>
      </div>
      <small>
        仅限直连。Aittcoway 运行时每 2
        分钟检查一次。任一额度用完，将按下方顺序切换并重启
        Codex，可能中断任务。恢复后自动回到备用，不会抢回当前账号。
      </small>
      {pool.enabled && (
        <div className="aw-actions">
          <button
            className="aw-link"
            disabled={busy || pool.checking}
            onClick={() => refresh?.()}
          >
            {pool.checking ? "检查中…" : "立即检查"}
          </button>
          <small role="status">{pool.message}</small>
        </div>
      )}
      {!pool.enabled && pool.message && <small>{pool.message}</small>}
      {pool.last && <small>上次切换 · {pool.last}</small>}
    </div>
  );
}
