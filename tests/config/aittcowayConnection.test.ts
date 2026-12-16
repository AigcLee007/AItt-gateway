import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchAittcowayModels,
  modelListError,
} from "@/lib/aittcowayConnection";

const fetchModels = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/model-fetch", () => ({ fetchModelsForConfig: fetchModels }));

beforeEach(() => fetchModels.mockReset());

describe("Aittcoway New API model discovery", () => {
  it("uses the station catalog and trims the supplied key", async () => {
    fetchModels.mockResolvedValue([
      { id: " zeta " },
      { id: "alpha" },
      { id: "alpha" },
      { id: " " },
    ]);
    expect(
      (await fetchAittcowayModels(" fixture-key ")).map((model) => model.id),
    ).toEqual(["alpha", "zeta"]);
    expect(fetchModels).toHaveBeenCalledWith(
      "https://api.aittco.com",
      "fixture-key",
      false,
      "https://api.aittco.com/v1/models",
    );
  });
  it("preserves a successful empty list", async () => {
    fetchModels.mockResolvedValue([]);
    expect(await fetchAittcowayModels("fixture-key")).toEqual([]);
  });
  it.each([
    ["HTTP 401 secret", "认证失败"],
    ["HTTP 403 secret", "无权读取"],
    ["HTTP 429 secret", "限流"],
    ["request timed out secret", "超时"],
    ["Failed to parse secret", "格式无效"],
    ["service unavailable secret", "网络和站点服务"],
  ])("maps %s without disclosing the response body", (error, expected) => {
    expect(modelListError(error)).toContain(expected);
    expect(modelListError(error)).not.toContain("secret");
  });
});
