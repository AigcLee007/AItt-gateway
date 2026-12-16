import { fetchModelsForConfig, type FetchedModel } from "@/lib/api/model-fetch";
import { AITTCO_BASE_URL } from "@/lib/aittcoway";

export async function fetchAittcowayModels(
  apiKey: string,
): Promise<FetchedModel[]> {
  const models = await fetchModelsForConfig(
    AITTCO_BASE_URL,
    apiKey.trim(),
    false,
    `${AITTCO_BASE_URL}/v1/models`,
  );
  return [
    ...new Map(
      models.map((model) => {
        const id = model.id.trim();
        return [id, { ...model, id }] as const;
      }),
    ).values(),
  ]
    .filter((model) => model.id.length > 0)
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function modelListError(error: unknown): string {
  const message = String(error);
  if (/HTTP 401\b/.test(message))
    return "模型列表认证失败，请检查 API Key（HTTP 401）。";
  if (/HTTP 403\b/.test(message))
    return "无权读取模型列表，请检查密钥权限（HTTP 403）。";
  if (/HTTP 429\b/.test(message))
    return "模型列表请求受到限流，请稍后重试（HTTP 429）。";
  if (/timeout|timed out/i.test(message))
    return "获取模型列表超时，请稍后重试。";
  if (/parse/i.test(message)) return "模型列表响应格式无效，请检查站点服务。";
  return "获取模型列表失败，请检查网络和站点服务。";
}
