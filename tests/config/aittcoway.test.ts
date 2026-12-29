import { describe, expect, it } from "vitest";
import { parse } from "smol-toml";
import { buildAittcowayProvider, AITTCO_BASE_URL } from "@/lib/aittcoway";
import {
  isAittcowayApp,
  isAittcowayPreset,
  isAittcowayProvider,
} from "@/config/aittcowayProduct";
import type { AppId } from "@/lib/api";
import { AITTCOWAY_APPS } from "@/config/aittcowayProduct";
import { providerPresets } from "@/config/claudeProviderPresets";
import { codexProviderPresets } from "@/config/codexProviderPresets";
import { geminiProviderPresets } from "@/config/geminiProviderPresets";
import {
  workbuddyProviderPresets,
  workbuddyOfficialPreset,
} from "@/config/workbuddyProviderPresets";

describe("Aittcoway connection configuration", () => {
  it("ships only station and official presets for the supported clients", () => {
    for (const presets of [
      providerPresets,
      codexProviderPresets,
      geminiProviderPresets,
      [...workbuddyProviderPresets, workbuddyOfficialPreset],
    ]) {
      expect(presets).toHaveLength(2);
      expect(presets.every(isAittcowayPreset)).toBe(true);
    }
  });
  it.each(AITTCOWAY_APPS)(
    "validates and serializes %s without altering the supplied model",
    (app) => {
      expect(() => buildAittcowayProvider(app, "  ", "model")).toThrow();
      expect(() => buildAittcowayProvider(app, "sk-test", "  ")).toThrow();
      for (const control of ["\u0000", "\u0001", "\n", "\r", "\u007f"]) {
        expect(() =>
          buildAittcowayProvider(app, `sk-${control}test`, "model"),
        ).toThrow();
        expect(() =>
          buildAittcowayProvider(app, "sk-test", `model${control}test`),
        ).toThrow();
      }
      const model = '妯″瀷-"quoted"-\\path';
      const provider = buildAittcowayProvider(app, " sk-test ", ` ${model} `);
      expect(JSON.parse(JSON.stringify(provider))).toEqual(provider);
      if (app === "codex") {
        expect(parse(provider.settingsConfig.config).model).toBe(model);
        expect(provider.settingsConfig.auth.OPENAI_API_KEY).toBe("sk-test");
      } else if (app === "workbuddy") {
        expect(provider.settingsConfig).toEqual({
          vendor: "Aittcoway",
          url: AITTCO_BASE_URL + "/v1/chat/completions",
          apiKey: "sk-test",
          models: [{ id: model }],
        });
      } else if (app === "claude-desktop") {
        expect(
          Object.values(provider.meta!.claudeDesktopModelRoutes!).every(
            (route) => route.model === model,
          ),
        ).toBe(true);
        expect(provider.settingsConfig.env.ANTHROPIC_AUTH_TOKEN).toBe(
          "sk-test",
        );
      } else {
        expect(
          provider.settingsConfig.env[
            app === "gemini" ? "GEMINI_MODEL" : "ANTHROPIC_MODEL"
          ],
        ).toBe(model);
        expect(
          provider.settingsConfig.env[
            app === "gemini" ? "GEMINI_API_KEY" : "ANTHROPIC_AUTH_TOKEN"
          ],
        ).toBe("sk-test");
      }
    },
  );

  it("rejects unsupported runtime clients", () => {
    expect(() =>
      buildAittcowayProvider("opencode" as never, "sk-test", "model"),
    ).toThrow("Unsupported client");
  });
  it("limits supported clients and visible provider presets to Aittcoway or official login", () => {
    expect(
      ["claude-desktop", "codex", "workbuddy", "claude", "gemini"].every(
        (app) => isAittcowayApp(app as AppId),
      ),
    ).toBe(true);
    expect(isAittcowayApp("opencode" as AppId)).toBe(false);
    expect(isAittcowayPreset({ websiteUrl: "https://api.aittco.com" })).toBe(
      true,
    );
    expect(isAittcowayPreset({ websiteUrl: "https://other.example" })).toBe(
      false,
    );
    expect(isAittcowayPreset({ category: "official" })).toBe(true);
    expect(
      isAittcowayPreset({ category: "official", providerType: "xai_oauth" }),
    ).toBe(false);
  });
  it("filters saved provider cards without changing persisted data", () => {
    const relay = buildAittcowayProvider("claude", "sk-test", "claude-test");
    const unrelated = {
      ...relay,
      id: "other",
      name: "Other",
      websiteUrl: "https://other.example",
      settingsConfig: { env: { ANTHROPIC_BASE_URL: "https://other.example" } },
    };
    const official = {
      ...relay,
      id: "claude-official",
      category: "official" as const,
    };
    expect(isAittcowayProvider("claude", relay)).toBe(true);
    expect(isAittcowayProvider("claude", unrelated)).toBe(false);
    expect(
      isAittcowayProvider("claude", {
        ...unrelated,
        id: "aittcoway-claude",
        websiteUrl: "https://api.aittco.com",
      }),
    ).toBe(false);
    expect(
      isAittcowayProvider("claude", { ...unrelated, category: "official" }),
    ).toBe(false);
    expect(isAittcowayProvider("claude", official)).toBe(true);
  });
  it("does not manufacture a model or accept a blank key", () => {
    expect(() => buildAittcowayProvider("codex", "", "gpt-test")).toThrow();
    expect(() => buildAittcowayProvider("codex", "sk-test", "")).toThrow();
  });
  it("syncs distinct relay models to the Codex menu with the default first", () => {
    const p = buildAittcowayProvider("codex", "sk-test", "gemini-pro", [
      "openai/gpt-5",
      "gemini-pro",
      "claude-sonnet",
      " claude-sonnet ",
      "gemini-flash-image",
      "gpt-image-1",
      "gpt-audio",
      "other",
      "claude-\nbad",
    ]);
    expect(p.settingsConfig.modelCatalog.models).toEqual([
      { model: "gemini-pro" },
      { model: "openai/gpt-5" },
      { model: "claude-sonnet" },
      { model: "gemini-flash-image" },
      { model: "gpt-image-1" },
      { model: "gpt-audio" },
      { model: "other" },
    ]);
    expect(parse(p.settingsConfig.config).model).toBe("gemini-pro");
  });
  it("escapes model names in Codex TOML and uses native Responses", () => {
    const p = buildAittcowayProvider("codex", "sk-test", 'model-"quote');
    const config = parse(p.settingsConfig.config);
    expect(config.model).toBe('model-"quote');
    expect(config.model_providers).toMatchObject({
      custom: {
        base_url: AITTCO_BASE_URL + "/v1",
        wire_api: "responses",
      },
    });
    expect(p.settingsConfig.auth).toEqual({ OPENAI_API_KEY: "sk-test" });
  });
  it("gives Claude Code all model roles without changing permission settings", () => {
    const p = buildAittcowayProvider("claude", "sk-test", "claude-test");
    expect(p.settingsConfig.env).toMatchObject({
      ANTHROPIC_BASE_URL: AITTCO_BASE_URL,
      ANTHROPIC_AUTH_TOKEN: "sk-test",
      ANTHROPIC_MODEL: "claude-test",
      ANTHROPIC_DEFAULT_HAIKU_MODEL: "claude-test",
    });
    expect(p.settingsConfig.permissions).toBeUndefined();
  });
  it("maps Claude Desktop roles without claiming 1M context", () => {
    const p = buildAittcowayProvider(
      "claude-desktop",
      "sk-test",
      "claude-test",
    );
    expect(p.meta?.claudeDesktopMode).toBe("proxy");
    const routes = Object.values(p.meta?.claudeDesktopModelRoutes ?? {});
    expect(routes).toHaveLength(3);
    for (const route of routes) {
      expect(route.model).toBe("claude-test");
      expect(route.supports1m).not.toBe(true);
    }
  });
  it("uses Gemini native environment fields and keeps provider ids stable", () => {
    const p = buildAittcowayProvider("gemini", "sk-test", "gemini-test");
    expect(p.settingsConfig.env).toMatchObject({
      GOOGLE_GEMINI_BASE_URL: AITTCO_BASE_URL,
      GEMINI_API_KEY: "sk-test",
      GEMINI_MODEL: "gemini-test",
    });
    expect(p.id).toBe(buildAittcowayProvider("gemini", "sk-other", "other").id);
  });
});
