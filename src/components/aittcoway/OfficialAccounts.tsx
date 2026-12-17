import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { authGetStatus } from "@/lib/api/auth";
import { providersApi } from "@/lib/api/providers";
import { subscriptionApi } from "@/lib/api/subscription";
import type { Provider } from "@/types";

export type Target = {
  id: string;
  label: string;
  providerId: string;
  login: string;
};
type Profile = { id: string; label: string; login: string };
const storage = "aittcoway.desktop.profiles.v1.";
export function boundId(p?: Provider) {
  const b = p?.meta?.authBinding;
  return p?.category === "official" &&
    b?.source === "managed_account" &&
    b.authProvider === "codex_oauth"
    ? b.accountId
    : undefined;
}
export function readProfiles(client: string): Profile[] {
  const profiles: Profile[] = JSON.parse(
    localStorage.getItem(storage + client) || "[]",
  );
  if (
    !Array.isArray(profiles) ||
    profiles.some(
      (p) =>
        !p ||
        !p.id ||
        ![p.id, p.label, p.login].every((v) => typeof v === "string"),
    )
  )
    throw Error("账号备注无法读取");
  return profiles;
}
export async function validateTarget(
  client: string,
  target: Target,
  providers: Record<string, Provider>,
) {
  if (client === "codex") {
    const status = await authGetStatus("codex_oauth");
    const row = status.accounts.find((a) => a.id === target.id);
    if (
      !row ||
      row.reauth_required ||
      row.requires_reauth ||
      row.login !== target.login ||
      boundId(providers[target.providerId]) !== target.id
    )
      throw Error("账号或授权已变化，请刷新账号并重新授权。");
  } else if (
    client !== "claude-desktop" ||
    target.providerId !== "claude-desktop-official" ||
    !readProfiles(client).some(
      (p) =>
        p.id === target.id &&
        p.login === target.login &&
        p.label === target.label,
    )
  )
    throw Error("账号已变化，请重新选择。");
}
export async function checkStore() {
  await invoke("check_codex_desktop_store");
}
export async function matchesLogin(id: string) {
  return (
    (await invoke<boolean>("codex_login_matches", { accountId: id })) === true
  );
}
function Quota({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["codex_oauth", "quota", id],
    queryFn: () => subscriptionApi.getCodexOauthQuota(id),
    enabled: false,
    retry: false,
  });
  const data = q.data;
  return (
    <div className="aw-quota">
      <button
        className="aw-link"
        disabled={q.isFetching}
        onClick={() => void q.refetch()}
      >
        {q.isFetching ? "查询中…" : "查询额度"}
      </button>
      {data?.credentialStatus === "expired" ? (
        <span>授权过期，请重新登录</span>
      ) : q.isError || (data && !data.success) ? (
        <span>暂时无法查询</span>
      ) : (
        data?.success && (
          <>
            {data.planName}{" "}
            {data.tiers.map((t, i) => {
              const left = Math.max(
                0,
                Math.min(100, Math.round(100 - t.utilization)),
              );
              return (
                <span key={i} className={left <= 10 ? "aw-error" : ""}>
                  {t.name} 剩余 {left}%{left <= 10 ? " · 额度不足" : ""}
                </span>
              );
            })}
          </>
        )
      )}
    </div>
  );
}
export function OfficialAccounts({
  client,
  busy,
  current,
  manage,
  onProfilesChanged,
  choose,
}: {
  client: "codex" | "claude-desktop";
  busy: boolean;
  current: string;
  manage: () => void;
  onProfilesChanged: () => void;
  choose: (t: Target) => void;
}) {
  const codex = client === "codex";
  const [removing, setRemoving] = useState("");
  const [editing, setEditing] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [profiles, setProfiles] = useState<Profile[]>([]);
  useEffect(() => {
    try {
      setProfiles(readProfiles(client));
    } catch {
      setError("本地账号列表无法读取，请检查存储。");
    }
  }, [client]);
  const query = useQuery({
    queryKey: ["aw-official", client, current],
    enabled: codex && !busy,
    retry: false,
    queryFn: async () => {
      const status = await authGetStatus("codex_oauth");
      const providers = await providersApi.getAll("codex");
      const active = boundId(providers[current]);
      const verified =
        active && (await matchesLogin(active).catch(() => false));
      return status.accounts.map((a) => {
        const card = Object.values(providers).find((p) => boundId(p) === a.id);
        return {
          id: a.id,
          login: a.login,
          label: "",
          providerId: card?.id ?? "",
          expired: !!(a.reauth_required || a.requires_reauth),
          verified: !!verified && active === a.id,
          selected: !!active && active === a.id,
        };
      });
    },
  });
  const rows = codex
    ? (query.data ?? []).map((a) => ({
        ...a,
        label: profiles.find((p) => p.id === a.id)?.label ?? "",
      }))
    : profiles.map((p) => ({
        ...p,
        providerId: "claude-desktop-official",
        expired: false,
        verified: false,
        selected: false,
      }));
  const rank = (id: string) => {
    const i = profiles.findIndex((p) => p.id === id);
    return i < 0 ? Infinity : i;
  };
  rows.sort((a, b) => rank(a.id) - rank(b.id));
  function save(next: Profile[]) {
    try {
      localStorage.setItem(storage + client, JSON.stringify(next));
      setProfiles(next);
      setRemoving("");
      if (!codex) onProfilesChanged();
      setEditing(null);
      setError("");
    } catch {
      setError("本机存储不可用，未保存。");
    }
  }
  function submit() {
    if (!editing) return;
    const row = {
      ...editing,
      label: editing.label.trim(),
      login: editing.login.trim(),
    };
    if (!codex && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.login)) {
      setError("请填写有效的登录邮箱");
      return;
    }
    if (
      !codex &&
      profiles.some(
        (p) =>
          p.id !== row.id &&
          p.login.toLowerCase() === row.login.toLowerCase() &&
          p.label === row.label,
      )
    ) {
      setError("该邮箱和工作区已添加");
      return;
    }
    const next = profiles.filter((p) => p.id !== row.id);
    next.splice(row.id ? rank(row.id) : next.length, 0, {
      ...row,
      id: row.id || crypto.randomUUID(),
      login: codex ? "" : row.login,
    });
    save(next);
  }
  return (
    <div className="aw-card-content aw-accounts">
      <div className="aw-package">
        <h4>{codex ? "ChatGPT" : "Claude Desktop"} 账号</h4>
        <button
          className="aw-link"
          disabled={busy}
          onClick={() =>
            codex ? manage() : setEditing({ id: "", label: "", login: "" })
          }
        >
          {codex ? "添加 / 管理授权" : "＋ 添加账号"}
        </button>
      </div>
      <p className="aw-hint">
        {codex
          ? "在客户端完成官方登录"
          : "仅在本机记录邮箱和工作区。切换时请在 Claude 内选择工作区或重新登录，密码由官方客户端处理。"}
      </p>
      {codex && (
        <button
          className="aw-link"
          disabled={busy || query.isFetching}
          onClick={() => void query.refetch()}
        >
          刷新账号
        </button>
      )}
      {query.isError && <p role="alert">无法读取授权，请刷新重试。</p>}
      {rows.map((row) => (
        <div className="aw-identity" key={row.id}>
          <strong>{row.label || row.login}</strong>
          {row.label && <small>{row.login}</small>}
          {codex && (
            <small>
              {row.expired
                ? "需重新授权"
                : !row.providerId
                  ? "未同步官方配置"
                  : row.verified
                    ? "已核对当前登录配置"
                    : row.selected
                      ? "已选配置 · 登录待核实"
                      : "已授权"}
            </small>
          )}
          {codex && !row.expired && <Quota id={row.id} />}
          <div className="aw-actions">
            <button
              className="aw-link"
              disabled={busy}
              onClick={() =>
                setEditing({ id: row.id, label: row.label, login: row.login })
              }
            >
              备注
            </button>
            {rows.length > 1 && (
              <button
                className="aw-link"
                disabled={busy}
                onClick={() =>
                  save([
                    {
                      id: row.id,
                      label: row.label,
                      login: codex ? "" : row.login,
                    },
                    ...profiles.filter((p) => p.id !== row.id),
                  ])
                }
              >
                置顶
              </button>
            )}
            {!codex && (
              <button
                className="aw-link"
                disabled={busy}
                onClick={() => {
                  if (removing === row.id)
                    save(profiles.filter((p) => p.id !== row.id));
                  else setRemoving(row.id);
                }}
              >
                {removing === row.id ? "确认移除本机记录" : "移除"}
              </button>
            )}
            {removing === row.id && (
              <button className="aw-link" onClick={() => setRemoving("")}>
                取消移除
              </button>
            )}
            <button
              className="aw-primary"
              disabled={busy || row.expired || !row.providerId || query.isError}
              onClick={() => choose(row)}
            >
              {codex ? (row.verified ? "启动" : "切换并启动") : "引导切换"}
            </button>
          </div>
        </div>
      ))}
      {editing && (
        <div className="aw-identity">
          {!codex && (
            <input
              className="aw-input"
              placeholder="Claude 登录邮箱"
              aria-label="Claude 登录邮箱"
              type="email"
              maxLength={254}
              value={editing.login}
              onChange={(e) =>
                setEditing({ ...editing, login: e.target.value })
              }
            />
          )}
          <input
            className="aw-input"
            aria-label="账号备注"
            placeholder={codex ? "例如：工作账号" : "工作区或备注（选填）"}
            maxLength={40}
            value={editing.label}
            onChange={(e) => setEditing({ ...editing, label: e.target.value })}
          />
          <div className="aw-actions">
            <button
              className="aw-link"
              onClick={() => {
                setEditing(null);
                setError("");
              }}
            >
              取消
            </button>
            <button className="aw-primary" disabled={busy} onClick={submit}>
              保存账号
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
