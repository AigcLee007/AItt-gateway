import type { ProviderCategory } from "@/types";
import type { AgyPresetModel } from "./agyPresetModels";
import type { PresetFamilyFields } from "./presetFamilies";

/**
 * Gemini 预设供应商的视觉主题配置
 */
export interface GeminiPresetTheme {
  /** 图标类型：'gemini' | 'generic' */
  icon?: "gemini" | "generic";
  /** 背景色（选中状态），支持 hex 颜色 */
  backgroundColor?: string;
  /** 文字色（选中状态），支持 hex 颜色 */
  textColor?: string;
}

export interface GeminiProviderPreset extends PresetFamilyFields {
  name: string;
  nameKey?: string; // i18n key for localized display name
  websiteUrl: string;
  apiKeyUrl?: string;
  settingsConfig: object;
  baseURL?: string;
  model?: string;
  description?: string;
  category?: ProviderCategory;
  isPartner?: boolean;
  primePartner?: boolean; // 旧版的置顶合作伙伴标记；v7 起界面不再读取，新预设不写
  partnerPromotionKey?: string;
  endpointCandidates?: string[];
  /**
   * Antigravity 专用的模型表（Gemini CLI 不读），第一个是默认模型。写了以后 agy 只显示这几个，
   * 不再向上游取列表，所以只填这家公开资料里有、走 Gemini 原生协议、并且同一个 Key 分组
   * 都能用的型号（2026-12-07 逐家核对，没写出处的取自 `/api/pricing` 或模型广场）；只有一个型号或 ID 带 `google/` 前缀的不填。
   * 例外：查不到公开列表的几家按维护者判断填了多数中转都有的三个，各自有注释。
   */
  agyModels?: AgyPresetModel[];
  theme?: GeminiPresetTheme;
  // 图标配置
  icon?: string; // 图标名称
  iconColor?: string; // 图标颜色
}

export const geminiProviderPresets: GeminiProviderPreset[] = [
  {
    name: "Aittcoway",
    websiteUrl: "https://api.aittco.com",
    apiKeyUrl: "https://api.aittco.com",
    settingsConfig: {
      env: {
        GOOGLE_GEMINI_BASE_URL: "https://api.aittco.com",
        GEMINI_API_KEY: "",
      },
    },
    baseURL: "https://api.aittco.com",
    category: "third_party",
    endpointCandidates: ["https://api.aittco.com"],
    theme: {
      icon: "gemini",
      backgroundColor: "#166534",
      textColor: "#FFFFFF",
    },
    icon: "gemini",
    iconColor: "#16A34A",
  },
  {
    name: "Google Official",
    websiteUrl: "https://ai.google.dev/",
    apiKeyUrl: "https://aistudio.google.com/apikey",
    settingsConfig: {
      env: {},
    },
    // Gemini CLI 已于 2026-06-18 对个人账号停服，OAuth 只剩 Code Assist 企业版能用；agy 的官方登录不受影响
    description: "Google 官方 OAuth（Gemini CLI 仅限 Code Assist 企业版）",
    category: "official",
    partnerPromotionKey: "google-official",
    theme: {
      icon: "gemini",
      backgroundColor: "#4285F4",
      textColor: "#FFFFFF",
    },
    icon: "gemini",
    iconColor: "#4285F4",
  },
];
