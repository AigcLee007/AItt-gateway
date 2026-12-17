import { it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  DesktopPanel,
  protectSwitch,
} from "@/components/aittcoway/DesktopPanel";
import type { Provider } from "@/types";

const api = vi.hoisted(() => ({
  invoke: vi.fn(),
  getCurrent: vi.fn(),
  switch: vi.fn(),
  update: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: api.invoke,
  Channel: class {},
}));
vi.mock("@/lib/api/providers", () => ({ providersApi: api }));
const old = {
  "codex-official": {} as Provider,
  "aittcoway-codex": {} as Provider,
};
beforeEach(() => {
  vi.resetAllMocks();
  api.getCurrent.mockResolvedValue("codex-official");
  api.invoke.mockResolvedValue({ version: "1", running: false });
  api.update.mockResolvedValue(true);
});
it("backs up and waits for a clean exit before configuring and launching", async () => {
  const events: string[] = [];
  api.invoke.mockImplementation(async (name, p) => {
    events.push(p?.action ?? name);
    return { version: "1", running: true };
  });
  await protectSwitch("codex", old, async () => {
    events.push("commit");
  });
  expect(events).toEqual([
    "status",
    "create_db_backup",
    "close",
    "commit",
    "launch",
  ]);
});
it("does not write if the client stays open", async () => {
  api.invoke.mockImplementation(async (_, p) => {
    if (p?.action === "close") throw Error("tray");
    return { version: "1", running: true };
  });
  const commit = vi.fn();
  await expect(protectSwitch("codex", old, commit)).rejects.toThrow("tray");
  expect(commit).not.toHaveBeenCalled();
});
it("reverts provider edits after a failed launch", async () => {
  api.invoke.mockImplementation(async (_, p) => {
    if (p?.action === "launch") throw Error("failed");
    return { version: "1", running: false };
  });
  await expect(protectSwitch("codex", old, async () => {})).rejects.toThrow(
    "已恢复原连接",
  );
  expect(api.update).toHaveBeenCalledWith(old["aittcoway-codex"], "codex");
  expect(api.switch).toHaveBeenCalledWith("codex-official", "codex");
});
it("only passes client and progress channel to installer and enables both modes after success", async () => {
  const request = vi.fn();
  api.invoke.mockImplementation(async (name) =>
    name === "desktop_install"
      ? { version: "2", message: "installed" }
      : { version: null },
  );
  render(
    <DesktopPanel
      client="claude-desktop"
      busy={false}
      active={false}
      official={false}
      ready
      request={request}
      setInstalling={vi.fn()}
      installing={false}
      diagnose={vi.fn()}
    />,
  );
  await screen.findByText("尚未安装");
  fireEvent.click(screen.getByText("一键下载安装"));
  await waitFor(() => expect(screen.getByText(/安装成功/)).toBeTruthy());
  expect(Object.keys(api.invoke.mock.calls[1][1]).sort()).toEqual([
    "client",
    "progress",
  ]);
  fireEvent.click(screen.getByText("API Key"));
  fireEvent.click(screen.getByText("官方账号"));
  expect(request.mock.calls).toEqual([["relay"], ["official"]]);
});
