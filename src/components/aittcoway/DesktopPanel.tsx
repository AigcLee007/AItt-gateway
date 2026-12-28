import { useEffect, useState } from "react";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { Download, Play, RefreshCw } from "lucide-react";
import { providersApi } from "@/lib/api/providers";
import type { Provider } from "@/types";

type Desktop = "codex" | "claude-desktop";
export const isDesktop = (id: string): id is Desktop =>
  id === "codex" || id === "claude-desktop";
type Status = { version: string | null; running: boolean; message: string };
type Progress = {
  bytes: number;
  speed: number;
  total: number;
  verifying?: boolean;
};
export async function action(
  client: Desktop,
  action: "status" | "close" | "launch",
) {
  return invoke<Status>("desktop_action", { client, action });
}
export async function protectSwitch(
  client: Desktop,
  providers: Record<string, Provider>,
  apply: () => Promise<void>,
  editsRelay = true,
  automatic?: { expected: string; canProceed: () => Promise<boolean> },
) {
  const old = await providersApi.getCurrent(client);
  const previous = providers["aittcoway-" + client];
  const status = await action(client, "status");
  if (!status.version) throw Error("请先安装客户端");
  if (
    automatic &&
    (!status.running ||
      old !== automatic.expected ||
      !(await automatic.canProceed()))
  )
    return false;
  await invoke("create_db_backup");
  if (automatic && !(await automatic.canProceed())) return false;
  if (status.running) await action(client, "close");
  try {
    await apply();
    await action(client, "launch");
    return true;
  } catch (error) {
    try {
      const live = await action(client, "status");
      if (live.running) throw Error("running");
      if (
        editsRelay &&
        previous &&
        !(await providersApi.update(previous, client))
      )
        throw Error("update");
      const target = old || client + "-official";
      if (!providers[target]) throw Error("missing");
      await providersApi.switch(target, client);
      if ((await providersApi.getCurrent(client)) !== target)
        throw Error("switch");
      if (
        editsRelay &&
        !previous &&
        (await providersApi.getAll(client))["aittcoway-" + client]
      ) {
        if (!(await providersApi.delete("aittcoway-" + client, client)))
          throw Error("remove");
      }
      if (automatic && status.running) await action(client, "launch");
    } catch {
      throw Error("无法确认已恢复原配置，请退出客户端并检查「备份与恢复」。");
    }
    throw Error(
      (error instanceof Error ? error.message : String(error)) +
        (old ? "。已恢复原连接配置。" : "。已恢复官方配置。"),
    );
  }
}
const mb = (n: number) => (n / 1e6).toFixed(1);
export function DesktopPanel({
  client,
  busy,
  active,
  official,
  ready,
  request,
  setInstalling,
  installing,
  diagnose,
  embedded = false,
}: {
  client: Desktop;
  busy: boolean;
  active: boolean;
  official: boolean;
  ready: boolean;
  request: (mode: "relay" | "official") => void;
  setInstalling: (value: boolean) => void;
  installing: boolean;
  embedded?: boolean;
  diagnose: () => Promise<string>;
}) {
  const [status, setStatus] = useState<Status>();
  const [progress, setProgress] = useState<Progress>();
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const native = isTauri();
  useEffect(() => {
    if (!native) return;
    let live = true;
    action(client, "status")
      .then((s) => {
        if (live) setStatus(s);
      })
      .catch(() => {
        if (live) setMessage("未能检测 桌面应用，请重新检测。");
      });
    return () => {
      live = false;
    };
  }, [client, native, busy]);
  async function refresh() {
    setChecking(true);
    try {
      const s = await action(client, "status");
      setStatus(s);
      setMessage(
        s.version
          ? (s.running ? "正在运行。" : "已安装，尚未启动。") +
              (await diagnose())
          : "未发现 支持的桌面安装版本。",
      );
    } catch {
      setMessage("检测失败，请检查 桌面应用安装服务。");
    } finally {
      setChecking(false);
    }
  }
  async function install() {
    setInstalling(true);
    setFailed(false);
    setMessage("");
    setProgress({ bytes: 0, speed: 0, total: 0 });
    try {
      const channel = new Channel<Progress>();
      channel.onmessage = setProgress;
      const result = await invoke<Status>("desktop_install", {
        client,
        progress: channel,
      });
      setStatus(result);
      setMessage(
        result.message === "current"
          ? "已是最新版本或本机版本更高。"
          : "安装成功，请选择连接方式。",
      );
    } catch (e) {
      setMessage(String(e));
      setFailed(true);
    } finally {
      setInstalling(false);
      setProgress(undefined);
    }
  }
  const disabled = !native || busy || checking || installing;
  return (
    <section className="aw-desktop">
      <div className="aw-package">
        <span>
          {status?.version
            ? "v" +
              status.version +
              (status.running ? " · 运行中" : " · 已安装")
            : status
              ? "尚未安装"
              : "检测桌面版"}
        </span>
        <button
          type="button"
          className="aw-link"
          disabled={disabled}
          onClick={() => void refresh()}
        >
          <RefreshCw size={14} />
          {checking ? "检测中" : "连接诊断"}
        </button>
      </div>
      {progress ? (
        <div role="status">
          {progress.verifying ? (
            "校验安装包，正在处理安装…"
          ) : (
            <>
              <progress
                max={progress.total || 1}
                value={progress.total ? progress.bytes : undefined}
              />
              <div className="aw-package">
                <span>
                  {mb(progress.bytes)}
                  {progress.total ? " / " + mb(progress.total) : ""} MB ·{" "}
                  {mb(progress.speed)} MB/s
                </span>
                <button
                  className="aw-link"
                  onClick={() => void invoke("desktop_cancel")}
                >
                  取消下载
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <button
          className={status?.version ? "aw-link" : "aw-primary"}
          disabled={disabled}
          onClick={() => void install()}
        >
          <Download size={15} />
          {failed
            ? "重试下载"
            : status?.version
              ? "下载并检查更新"
              : "一键下载安装"}
        </button>
      )}
      <p className="aw-hint">
        离线安装包 · 安装前校验应用身份
        {status?.version ? "，请先退出客户端。" : ""}
      </p>
      {!embedded && (
        <div className="aw-launch-grid">
          {(["relay", "official"] as const).map((mode) => {
            const relay = mode === "relay",
              selected = relay ? active : official;
            return (
              <button
                key={mode}
                data-current={selected}
                disabled={disabled || !status?.version || (relay && !ready)}
                onClick={() => request(mode)}
              >
                <strong>{relay ? "API Key" : "官方账号"}</strong>
                <span>
                  <Play size={13} />
                  {selected ? "当前 · 启动" : "切换并启动"}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {!embedded && !ready && (
        <p className="aw-hint">使用 API Key 前，请先填写密钥并选择模型。</p>
      )}
      {message && (
        <p className="aw-hint" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
