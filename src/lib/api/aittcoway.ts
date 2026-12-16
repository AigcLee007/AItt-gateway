import { invoke } from "@tauri-apps/api/core";
import type { AittcowayApp } from "@/lib/aittcoway";

export interface AittcowayCallTestResult {
  responseTimeMs: number;
}

export const aittcowayApi = {
  testCall(
    requestId: string,
    app: AittcowayApp,
    model: string,
    apiKey: string,
  ): Promise<AittcowayCallTestResult> {
    return invoke("test_aittcoway_call", { requestId, app, model, apiKey });
  },
  cancelCall(requestId: string): Promise<boolean> {
    return invoke("cancel_aittcoway_call", { requestId });
  },
};
