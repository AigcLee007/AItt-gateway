import { describe, expect, it } from "vitest";
import { orderAppIds } from "@/config/appConfig";
import { AITTCOWAY_APPS } from "@/config/aittcowayProduct";

describe("orderAppIds", () => {
  it("falls back to the default order when nothing is saved", () => {
    expect(orderAppIds(undefined)).toEqual(AITTCOWAY_APPS);
    expect(orderAppIds([])).toEqual(AITTCOWAY_APPS);
  });

  it("keeps the saved order and drops unknown or repeated ids", () => {
    const saved = [...AITTCOWAY_APPS].reverse();
    expect(orderAppIds(["future-app", ...saved, "claude"])).toEqual(saved);
  });

  it("puts an app missing from the saved order after its default predecessor", () => {
    const saved = AITTCOWAY_APPS.filter((app) => app !== "codex");
    // 把 claude-desktop（Codex 默认的前一个）挪到最后，Codex 应跟着它
    const moved = [
      ...saved.filter((app) => app !== "claude-desktop"),
      "claude-desktop",
    ];
    expect(orderAppIds(moved)).toEqual([...moved, "codex"]);
    expect(orderAppIds(AITTCOWAY_APPS.filter((app) => app !== "claude"))[0]).toBe(
      "claude-desktop",
    );
  });
  it("uses page-specific defaults without changing the shared default order", () => {
    const defaults = [...AITTCOWAY_APPS].reverse();
    expect(orderAppIds(undefined, defaults)).toEqual(defaults);
    expect(orderAppIds([], defaults)).toEqual(defaults);
    const [first, ...rest] = defaults;
    expect(orderAppIds(rest, defaults)).toEqual([first, ...rest]);
    expect(orderAppIds(undefined)).toEqual(AITTCOWAY_APPS);
  });
});
