import { describe, expect, it } from "vitest";
import { claudeDesktopProviderPresets } from "@/config/claudeDesktopProviderPresets";
describe("Aittcoway Claude Desktop presets", () => {
  it("only exposes AITTCO and native official login", () => {
    expect(claudeDesktopProviderPresets).toHaveLength(2);
    expect(claudeDesktopProviderPresets.map((p) => p.name)).toEqual([
      "Aittcoway",
      "Claude Desktop Official",
    ]);
    expect(claudeDesktopProviderPresets[0]).toMatchObject({
      baseUrl: "https://api.aittco.com",
      mode: "proxy",
      apiFormat: "anthropic",
    });
    expect(claudeDesktopProviderPresets[1]).toMatchObject({
      baseUrl: "",
      category: "official",
    });
  });
});
