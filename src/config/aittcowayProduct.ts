import type { AppId } from "@/lib/api/types";
import type { Provider, VisibleApps } from "@/types";
import { isOfficialAccount } from "@/utils/providerCapabilities";
import { extractCodexBaseUrl } from "@/utils/codexConfigUtils";

export function isAittcowayEndpoint(value: unknown): boolean {
  try {
    const url = new URL(String(value));
    return (
      url.origin === "https://api.aittco.com" && !url.username && !url.password
    );
  } catch {
    return false;
  }
}

export const AITTCOWAY_APPS = [
  "claude-desktop",
  "codex",
  "workbuddy",
  "claude",
  "gemini",
] as const satisfies readonly AppId[];

export function isAittcowayApp(app: AppId): boolean {
  return (AITTCOWAY_APPS as readonly AppId[]).includes(app);
}

export function aittcowayVisibleApps(saved?: VisibleApps): VisibleApps {
  return Object.fromEntries(
    AITTCOWAY_APPS.map((app) => [app, saved?.[app] ?? true]),
  ) as VisibleApps;
}

export function isAittcowayPreset(preset: {
  category?: string;
  websiteUrl?: string;
  providerType?: string;
}): boolean {
  if (preset.category === "official") {
    return !preset.providerType || preset.providerType === "codex_oauth";
  }
  try {
    return new URL(preset.websiteUrl ?? "").origin === "https://api.aittco.com";
  } catch {
    return false;
  }
}

export function isAittcowayProvider(app: AppId, provider: Provider): boolean {
  if (!isAittcowayApp(app)) return false;
  if (
    provider.meta?.providerType &&
    !["codex_oauth", "claude_official", "workbuddy_account"].includes(
      provider.meta.providerType,
    )
  )
    return false;
  if (provider.meta?.providerType === "codex_oauth" && app !== "codex")
    return false;
  const config = provider.settingsConfig;
  const endpoint =
    app === "codex"
      ? extractCodexBaseUrl(config.config ?? "")
      : app === "workbuddy"
        ? config.url
        : app === "gemini"
          ? config.env?.GOOGLE_GEMINI_BASE_URL
          : config.env?.ANTHROPIC_BASE_URL;
  if (endpoint) return isAittcowayEndpoint(endpoint);
  return isOfficialAccount(app, provider);
}
