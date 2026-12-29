import type { AppId } from "@/lib/api/types";
import type { Provider } from "@/types";

export const AITTCO_BASE_URL = "https://api.aittco.com";
export const AITTCO_TOKEN_URL = `${AITTCO_BASE_URL}/console/token`;
export const AITTCO_TOPUP_URL = `${AITTCO_BASE_URL}/console/topup`;
export const AITTCO_CLAUDE_DESKTOP_ROUTES = [
  "claude-sonnet-5",
  "claude-opus-5",
  "claude-haiku-4-5",
];
export const AITTCO_MODEL_CATALOG_FILENAME = "aittcoway-model-catalog.json";

export type AittcowayApp = Extract<
  AppId,
  "codex" | "claude" | "claude-desktop" | "gemini" | "workbuddy"
>;

export function codexMenuModels(selected: string, ids: readonly string[]) {
  const models = new Set([selected.trim()]);
  for (const raw of ids) {
    const id = raw.trim();
    if (!/^[a-z0-9._:/-]+$/i.test(id)) continue;
    models.add(id);
  }
  return [...models].filter(Boolean).map((model) => ({ model }));
}

export function buildAittcowayProvider(
  app: AittcowayApp,
  apiKey: string,
  model: string,
  modelIds: readonly string[] = [],
): Provider {
  if (
    !["codex", "claude", "claude-desktop", "gemini", "workbuddy"].includes(app)
  ) {
    throw new Error("Unsupported client");
  }
  const key = apiKey.trim();
  const selectedModel = model.trim();
  if (!key) throw new Error("API Key is required");
  if (!selectedModel) throw new Error("Choose a model first");
  if (
    /[\u0000-\u001f\u007f]/.test(key) ||
    /[\u0000-\u001f\u007f]/.test(selectedModel)
  ) {
    throw new Error("API Key and model must not contain control characters");
  }

  const base: Provider = {
    id: `aittcoway-${app}`,
    name: "Aittcoway",
    websiteUrl: AITTCO_BASE_URL,
    category: "third_party",
    icon: app === "claude" || app === "claude-desktop" ? "anthropic" : app,
    iconColor: "#15803D",
    settingsConfig: {},
  };

  if (app === "codex") {
    const toml = (value: string) => JSON.stringify(value);
    base.settingsConfig = {
      auth: { OPENAI_API_KEY: key },
      modelCatalog: { models: codexMenuModels(selectedModel, modelIds) },
      config: [
        'model_provider = "custom"',
        `model = ${toml(selectedModel)}`,
        'model_reasoning_effort = "high"',
        "",
        "[model_providers.custom]",
        'name = "aittcoway"',
        `base_url = ${toml(`${AITTCO_BASE_URL}/v1`)}`,
        'wire_api = "responses"',
        "requires_openai_auth = true",
      ].join("\n"),
    };
    base.meta = { apiFormat: "openai_responses" };
  } else if (app === "claude") {
    base.settingsConfig = {
      env: {
        ANTHROPIC_BASE_URL: AITTCO_BASE_URL,
        ANTHROPIC_AUTH_TOKEN: key,
        ANTHROPIC_MODEL: selectedModel,
        ANTHROPIC_DEFAULT_SONNET_MODEL: selectedModel,
        ANTHROPIC_DEFAULT_OPUS_MODEL: selectedModel,
        ANTHROPIC_DEFAULT_HAIKU_MODEL: selectedModel,
      },
    };
    base.meta = { apiFormat: "anthropic", apiKeyField: "ANTHROPIC_AUTH_TOKEN" };
  } else if (app === "claude-desktop") {
    base.settingsConfig = {
      env: {
        ANTHROPIC_BASE_URL: AITTCO_BASE_URL,
        ANTHROPIC_AUTH_TOKEN: key,
      },
    };
    base.meta = {
      apiFormat: "anthropic",
      apiKeyField: "ANTHROPIC_AUTH_TOKEN",
      claudeDesktopMode: "proxy",
      claudeDesktopModelRoutes: Object.fromEntries(
        AITTCO_CLAUDE_DESKTOP_ROUTES.map((routeId) => [
          routeId,
          { model: selectedModel },
        ]),
      ),
    };
  } else if (app === "workbuddy") {
    base.settingsConfig = {
      vendor: "Aittcoway",
      url: `${AITTCO_BASE_URL}/v1/chat/completions`,
      apiKey: key,
      models: [{ id: selectedModel }],
    };
  } else {
    base.settingsConfig = {
      env: {
        GOOGLE_GEMINI_BASE_URL: AITTCO_BASE_URL,
        GEMINI_API_KEY: key,
        GEMINI_MODEL: selectedModel,
      },
    };
  }

  return base;
}
