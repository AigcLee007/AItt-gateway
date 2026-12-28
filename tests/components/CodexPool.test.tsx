import { beforeEach, it, expect, vi } from "vitest";
import { fireEvent, render, screen, act } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import {
  PoolControls,
  CodexPoolMonitor,
  checkPool,
  quotaState,
} from "@/components/aittcoway/CodexPool";
const api = vi.hoisted(() => ({
  invoke: vi.fn(),
  switch: vi.fn(),
  getCurrent: vi.fn(),
  getAll: vi.fn(),
  getCodexOauthQuota: vi.fn(),
  getAppMode: vi.fn(),
  auth: vi.fn(),
  get: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: api.invoke,
  isTauri: () => true,
}));
vi.mock("@/lib/api/providers", () => ({ providersApi: api }));
vi.mock("@/lib/api/settings", () => ({ settingsApi: api }));
vi.mock("@/lib/api/proxy", () => ({ proxyApi: api }));
vi.mock("@/lib/api/subscription", () => ({ subscriptionApi: api }));
vi.mock("@/lib/api/auth", () => ({ authGetStatus: api.auth }));
let current = "A",
  running = true;
const usage: Record<string, number> = {};
const quota = (n: number) => ({
  success: true,
  credentialStatus: "valid" as const,
  tiers: [
    { name: "five_hour", utilization: 2, resetsAt: null },
    { name: "seven_day", utilization: n, resetsAt: null },
  ],
});
const run = () => checkPool(new QueryClient(), () => true);
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  current = "A";
  running = true;
  usage.A = 100;
  usage.B = 0;
  api.get.mockResolvedValue({});
  api.getAppMode.mockResolvedValue({ mode: "direct", attached: false });
  api.auth.mockResolvedValue({
    accounts: ["A", "B"].map((id) => ({ id, login: id + "@example.com" })),
  });
  api.getAll.mockResolvedValue(
    Object.fromEntries(
      ["A", "B"].map((id) => [
        id,
        {
          id,
          category: "official",
          meta: {
            authBinding: {
              source: "managed_account",
              authProvider: "codex_oauth",
              accountId: id,
            },
          },
        },
      ]),
    ),
  );
  api.getCurrent.mockImplementation(async () => current);
  api.switch.mockImplementation(async (id) => {
    current = id;
    return { warnings: [] };
  });
  api.getCodexOauthQuota.mockImplementation(async (id) => quota(usage[id]));
  api.invoke.mockImplementation(async (name, p) => {
    if (name === "codex_login_matches") return current === p.accountId;
    if (p?.action === "close") running = false;
    if (p?.action === "launch") running = true;
    return { running, version: "1" };
  });
});
it("switches on weekly exhaustion, restores A to standby without preemption, then uses A", async () => {
  expect((await run()).switched?.id).toBe("B");
  expect(running).toBe(true);
  usage.A = 5;
  expect((await run()).states.A).toBe("ready");
  expect(current).toBe("B");
  usage.B = 100;
  expect((await run()).switched?.id).toBe("A");
  expect(api.switch).toHaveBeenCalledTimes(2);
});
it("does not round up utilization or trust unknown results", () => {
  expect(quotaState(quota(99.9))).toBe("ready");
  expect(quotaState({ ...quota(0), tiers: [] })).toBe("unknown");
  expect(quotaState({ ...quota(0), success: false })).toBe("unknown");
  expect(quotaState(quota(NaN))).toBe("unknown");
  const q = quota(0);
  q.tiers[0].utilization = 100;
  expect(quotaState(q)).toBe("empty");
});
it("leaves the desktop alone on exhaustion of all accounts or lookup failure", async () => {
  usage.B = 100;
  await run();
  api.getCodexOauthQuota.mockRejectedValue(Error("offline"));
  await run();
  expect(api.switch).not.toHaveBeenCalled();
  expect(api.invoke).not.toHaveBeenCalledWith("desktop_action", {
    client: "codex",
    action: "close",
  });
});
it("never starts a closed desktop and pauses during proxy takeover", async () => {
  running = false;
  await run();
  expect(running).toBe(false);
  api.getAppMode.mockResolvedValue({ mode: "stack", attached: false });
  running = true;
  await run();
  expect(api.switch).not.toHaveBeenCalled();
});
it("respects manual quota mode and cancellation", async () => {
  api.get.mockResolvedValueOnce({ officialQuotaManualOnly: true });
  await run();
  expect(api.getCodexOauthQuota).not.toHaveBeenCalled();
  await checkPool(new QueryClient(), () => false);
  expect(api.switch).not.toHaveBeenCalled();
});
it("does not overwrite a manual switch during quota refresh", async () => {
  api.getCodexOauthQuota.mockImplementation(async (id) => {
    current = "other";
    return quota(usage[id]);
  });
  await run();
  expect(api.switch).not.toHaveBeenCalled();
});

it("starts disabled, checks in the background and stops on disable", async () => {
  vi.useFakeTimers();
  try {
    usage.A = 50;
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <CodexPoolMonitor />
        <PoolControls busy={false} />
      </QueryClientProvider>,
    );
    const toggle = screen.getByRole("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(api.getCodexOauthQuota).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(toggle);
    });
    expect(api.getCodexOauthQuota).toHaveBeenCalledTimes(2);
    usage.A = 100;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120000);
    });
    expect(current).toBe("B");
    fireEvent.click(toggle);
    usage.A = 0;
    usage.B = 100;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120000);
    });
    expect(current).toBe("B");
  } finally {
    vi.useRealTimers();
  }
});

it("rolls back and pauses after a failed automatic switch instead of restarting repeatedly", async () => {
  vi.useFakeTimers();
  try {
    api.switch.mockRejectedValueOnce(Error("failed"));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CodexPoolMonitor />
        <PoolControls busy={false} />
      </QueryClientProvider>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("switch"));
    });
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe(
      "false",
    );
    expect(current).toBe("A");
    expect(running).toBe(true);
    expect(api.switch).toHaveBeenLastCalledWith("A", "codex");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(240000);
    });
    expect(api.switch).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
