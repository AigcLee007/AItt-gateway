import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useUpdate } from "@/contexts/UpdateContext";
import { settingsApi } from "@/lib/api";
import { toast } from "@/lib/toast";
import { extractErrorMessage } from "@/utils/errorUtils";

// 提示挂着时多久重取一次路由状态（本机 IPC，开销可忽略）
const ROUTING_REFRESH_MS = 5000;

/**
 * 后台下载期间不打扰用户，安装始终需要确认。
 */
export function AutoUpdatePrompt() {
  const { t } = useTranslation();
  const {
    readyUpdate,
    updateInfo,
    autoUpdateDownloading,
    isDismissed,
    autoUpdateSupported,
    checkUpdate,
    dismissUpdate,
    routingInUse,
    refreshAutoUpdate,
    resetDismiss,
  } = useUpdate();
  const [installing, setInstalling] = useState(false);

  const version = readyUpdate?.version ?? updateInfo?.availableVersion;
  const visible =
    !autoUpdateDownloading && !!version && !isDismissed && autoUpdateSupported;

  // 显示期间定时重取状态：用户可能在提示挂着时才开路由，「请求会中断」的警告要跟上
  useEffect(() => {
    if (!visible) return;
    void refreshAutoUpdate();
    const timer = window.setInterval(
      () => void refreshAutoUpdate(),
      ROUTING_REFRESH_MS,
    );
    return () => window.clearInterval(timer);
  }, [visible, refreshAutoUpdate]);

  const handleLater = useCallback(() => {
    if (!version) return;
    dismissUpdate();
  }, [version, dismissUpdate]);

  const handleInstall = useCallback(async () => {
    setInstalling(true);
    try {
      resetDismiss();
      const installed = await settingsApi.installUpdateAndRestart();
      if (!installed) {
        // 服务器上已经没有更新了（版本被撤回）：后端不再报这个包，提示随之收起
        setInstalling(false);
        await refreshAutoUpdate();
        await checkUpdate();
      }
    } catch (error) {
      console.error("[AutoUpdatePrompt] Install failed", error);
      toast.error(t("autoUpdate.installFailed"), {
        description: extractErrorMessage(error) || undefined,
        closeButton: true,
      });
      setInstalling(false);
    }
  }, [refreshAutoUpdate, resetDismiss, checkUpdate, t]);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute bottom-4 end-4 z-30 w-[264px] max-w-[calc(100%-2rem)] rounded-panel border border-border bg-surface px-3 pb-3 pt-2 shadow-v7-lg duration-200 animate-in fade-in slide-in-from-bottom-2"
    >
      {/* 图标放进标题行，文字和按钮共用卡片的左右内边距：两个按钮等宽铺满，左右两边都对齐 */}
      <div className="flex flex-col gap-0.5">
        <p className="flex items-center gap-1.5 text-body font-medium text-fg-1">
          <Download className="h-3.5 w-3.5 shrink-0 text-action-text" />
          {readyUpdate
            ? t("autoUpdate.readyTitle", { version })
            : t("autoUpdate.availableTitle", { version })}
        </p>
        {/* 缩进 = 图标宽 14px + 间距 6px，和标题文字左对齐 */}
        <p className="ps-5 text-caption text-fg-2">
          {readyUpdate
            ? routingInUse
              ? t("autoUpdate.readyBodyRouting")
              : t("autoUpdate.readyBody")
            : routingInUse
              ? t("autoUpdate.availableBodyRouting")
              : t("autoUpdate.availableBody")}
        </p>
        <div className="grid grid-cols-2 gap-1.5 pt-2">
          <Button
            type="button"
            variant="neutral"
            size="compact"
            onClick={handleLater}
            disabled={installing || autoUpdateDownloading}
          >
            {readyUpdate ? t("autoUpdate.later") : t("autoUpdate.ignore")}
          </Button>
          <Button
            type="button"
            variant="solid"
            size="compact"
            onClick={() => void handleInstall()}
            disabled={installing || autoUpdateDownloading}
          >
            {installing || autoUpdateDownloading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t("autoUpdate.downloading")}
              </>
            ) : readyUpdate ? (
              t("autoUpdate.installNow")
            ) : (
              t("autoUpdate.downloadNow")
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
