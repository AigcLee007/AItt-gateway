import { describe, expect, it } from "vitest";
import { parse as parseToml } from "smol-toml";
import { getCodexCustomTemplate } from "@/config/codexTemplates";
import { codexProviderPresets } from "@/config/codexProviderPresets";
import { providerPresets } from "@/config/claudeProviderPresets";
import { geminiProviderPresets } from "@/config/geminiProviderPresets";
import { claudeDesktopProviderPresets } from "@/config/claudeDesktopProviderPresets";

describe("Codex custom templates", () => {
  it("does not force Codex Goal mode in the custom provider template", () => {
    const template = getCodexCustomTemplate();
    const parsed = parseToml(template.config) as {
      features?: { goals?: boolean };
      model_providers?: Record<string, unknown>;
    };

    expect(template.auth).toEqual({ OPENAI_API_KEY: "" });
    expect(parsed.features?.goals).toBeUndefined();
    expect(parsed.model_providers?.custom).toBeDefined();
  });
});

describe("Codex provider presets", () => {
  it("configures Aittcoway with the native Responses endpoint", () => {
    const preset = codexProviderPresets.find(
      (candidate) => candidate.name === "Aittcoway",
    );
    expect(preset).toBeDefined();
    expect(preset?.websiteUrl).toBe("https://api.aittco.com");
    expect(preset?.endpointCandidates).toEqual([
      "https://api.aittco.com/v1",
    ]);
    expect(preset?.apiFormat).toBe("openai_responses");
    expect(preset?.auth).toEqual({ OPENAI_API_KEY: "" });
    expect(preset?.config).toContain('wire_api = "responses"');
  });

  it("configures Aittcoway for Claude Code and Gemini CLI", () => {
    const claude = providerPresets.find(
      (candidate) => candidate.name === "Aittcoway",
    );
    const gemini = geminiProviderPresets.find(
      (candidate) => candidate.name === "Aittcoway",
    );

    expect(claude?.settingsConfig).toMatchObject({
      env: {
        ANTHROPIC_BASE_URL: "https://api.aittco.com",
        ANTHROPIC_AUTH_TOKEN: "",
      },
    });
    expect(claude?.apiFormat).toBe("anthropic");
    expect(gemini?.settingsConfig).toMatchObject({
      env: {
        GOOGLE_GEMINI_BASE_URL: "https://api.aittco.com",
        GEMINI_API_KEY: "",
      },
    });
  });

  it("configures Aittcoway for the native Claude Desktop gateway", () => {
    const preset = claudeDesktopProviderPresets.find(
      (candidate) => candidate.name === "Aittcoway",
    );
    expect(preset).toMatchObject({
      baseUrl: "https://api.aittco.com",
      apiKeyField: "ANTHROPIC_AUTH_TOKEN",
      mode: "proxy",
      apiFormat: "anthropic",
    });
  });

  it("never route the API key through env_key (#429)", () => {
    // env_key 让 Codex 去读环境变量，表单里填的 Key 不会被写成
    // experimental_bearer_token，用户只能每个终端手动 export。
    for (const preset of codexProviderPresets) {
      const parsed = parseToml(preset.config) as {
        model_providers?: Record<string, { env_key?: unknown }>;
      };
      for (const table of Object.values(parsed.model_providers ?? {})) {
        expect(table.env_key, preset.name).toBeUndefined();
      }
    }
  });
});
