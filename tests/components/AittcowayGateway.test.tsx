import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GatewayPage } from "@/components/aittcoway/GatewayPage";
import { buildAittcowayProvider } from "@/lib/aittcoway";
const api = vi.hoisted(() => ({
  invoke: vi.fn(),
  ensureClaudeDesktopOfficialProvider: vi.fn(),
  getAll: vi.fn(),
  getCurrent: vi.fn(),
  add: vi.fn(),
  update: vi.fn(),
  switch: vi.fn(),
  getClaudeDesktopStatus: vi.fn(),
  getToolVersions: vi.fn(),
  isDesktopAppInstalled: vi.fn(),
  getConfigStatus: vi.fn(),
  auth: vi.fn(),
  models: vi.fn(),
  testCall: vi.fn(),
  cancelCall: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: api.invoke,
}));
vi.mock("@/lib/api/providers", () => ({ providersApi: api }));
vi.mock("@/lib/api/settings", () => ({ settingsApi: api }));
vi.mock("@/lib/api/auth", () => ({ authGetStatus: api.auth }));
vi.mock("@/lib/api/model-fetch", () => ({ fetchModelsForConfig: api.models }));
vi.mock("@/lib/api/aittcoway", () => ({
  aittcowayApi: { testCall: api.testCall, cancelCall: api.cancelCall },
}));
vi.mock("@/components/shell/AppPageHeader", () => ({
  AppPageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
  ModalDragStrip: () => null,
}));
vi.mock("@/components/shell/AppGlyph", () => ({ AppGlyph: () => <span /> }));
function mount() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <GatewayPage
        onManage={vi.fn()}
        onManageOfficial={vi.fn()}
        onRestore={vi.fn()}
      />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.invoke.mockImplementation(async (name: string) =>
    name === "codex_login_matches" ? true : { version: "1", running: false },
  );
  api.getAll.mockResolvedValue({
    legacy: { id: "other", name: "ThirdParty", settingsConfig: {} },
  });
  api.getCurrent.mockResolvedValue("");
  api.getToolVersions.mockResolvedValue([]);
  api.isDesktopAppInstalled.mockResolvedValue(false);
  api.getClaudeDesktopStatus.mockResolvedValue({ installed: false });
  api.getConfigStatus.mockResolvedValue({ exists: false, path: "test/config" });
  api.auth.mockResolvedValue({ accounts: [] });
  api.models.mockResolvedValue([{ id: "test-model" }]);
  api.testCall.mockResolvedValue({ responseTimeMs: 321 });
  api.cancelCall.mockResolvedValue(true);
  api.add.mockResolvedValue(true);
  api.switch.mockResolvedValue({ warnings: [] });
});
describe("Aittcoway gateway", () => {
  async function chooseAccountB() {
    const login = await screen.findByText(
      "B@example.com",
      {},
      { timeout: 5000 },
    );
    const row = within(login.parentElement!);
    const button = row.getByRole("button", { name: "切换并启动" });
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
  }
  function setupAccounts() {
    const accounts = ["A", "B"].map((id) => ({
      id,
      login: id + "@example.com",
    }));
    api.auth.mockResolvedValue({ default_account_id: "A", accounts });
    const cards = Object.fromEntries(
      accounts.map((a) => [
        "card" + a.id,
        {
          id: "card" + a.id,
          category: "official",
          meta: {
            authBinding: {
              source: "managed_account",
              authProvider: "codex_oauth",
              accountId: a.id,
            },
          },
        },
      ]),
    );
    api.getAll.mockImplementation(async (app) =>
      app === "codex" ? cards : {},
    );
    let current = "cardA";
    api.getCurrent.mockImplementation(async (app) =>
      app === "codex" ? current : "",
    );
    api.switch.mockImplementation(async (id) => {
      current = id;
      return { warnings: [] };
    });
    mount();
    return accounts;
  }
  it("switches to the chosen binding instead of the default and checks identity before launch", async () => {
    setupAccounts();
    await chooseAccountB();
    expect(screen.getByRole("dialog").textContent).toContain("B@example.com");
    expect(api.switch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认切换并启动" }));
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith("desktop_action", {
        client: "codex",
        action: "launch",
      }),
    );
    expect(api.switch).toHaveBeenCalledWith("cardB", "codex");
    expect(api.invoke).toHaveBeenCalledWith("codex_login_matches", {
      accountId: "B",
    });
    expect(api.update).not.toHaveBeenCalled();
    expect(screen.queryByText("使用客户端自行登录")).toBeNull();
    const back = await waitFor(() => {
      const row = within(screen.getByText("A@example.com").parentElement!);
      const button = row.getByRole("button", { name: "切换并启动" });
      expect(button.hasAttribute("disabled")).toBe(false);
      return button;
    });
    api.invoke.mockClear();
    fireEvent.click(back);
    fireEvent.click(screen.getByRole("button", { name: "确认切换并启动" }));
    await waitFor(() =>
      expect(api.switch).toHaveBeenLastCalledWith("cardA", "codex"),
    );
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith("desktop_action", {
        client: "codex",
        action: "launch",
      }),
    );
    expect(api.invoke).toHaveBeenCalledWith("codex_login_matches", {
      accountId: "A",
    });
  });
  it("restores A if the configured login does not match B", async () => {
    api.invoke.mockImplementation(async (key, p) =>
      key === "codex_login_matches"
        ? p.accountId === "A"
        : { version: "1", running: false },
    );
    setupAccounts();
    await chooseAccountB();
    fireEvent.click(screen.getByRole("button", { name: "确认切换并启动" }));
    await waitFor(() =>
      expect(api.switch).toHaveBeenLastCalledWith("cardA", "codex"),
    );
    expect(api.invoke).not.toHaveBeenCalledWith("desktop_action", {
      client: "codex",
      action: "launch",
    });
  });
  it("rejects removed accounts before backing up or closing the client", async () => {
    const accounts = setupAccounts();
    await chooseAccountB();
    accounts.pop();
    fireEvent.click(screen.getByRole("button", { name: "确认切换并启动" }));
    await screen.findByText(/账号或授权已变化/);
    expect(api.switch).not.toHaveBeenCalled();
    expect(api.invoke).not.toHaveBeenCalledWith("create_db_backup");
  });
  it("keeps Claude Desktop profiles separate from CLI tokens and requires manual confirmation", async () => {
    api.getAll.mockResolvedValue({
      "claude-desktop-official": { id: "claude-desktop-official" },
    });
    api.getCurrent.mockImplementation(async (app) =>
      app === "claude-desktop" ? "claude-desktop-official" : "",
    );
    mount();
    const card = within((await screen.findAllByTestId("aw-client"))[1]);
    for (const name of ["team", "personal"]) {
      fireEvent.click(await card.findByText(/添加账号/));
      fireEvent.change(card.getByLabelText("Claude 登录邮箱"), {
        target: { value: name + "@example.com" },
      });
      fireEvent.click(card.getByText("保存账号"));
    }
    fireEvent.click(card.getAllByText("引导切换")[1]);
    expect(screen.getByRole("dialog").textContent).toContain(
      "personal@example.com",
    );
    fireEvent.click(screen.getByRole("button", { name: "确认切换并启动" }));
    await screen.findByText("在 Claude Desktop 完成切换");
    expect(api.switch).toHaveBeenCalledWith(
      "claude-desktop-official",
      "claude-desktop",
    );
    expect(card.queryByText(/上次手动确认/)).toBeNull();
    fireEvent.click(screen.getByText("我已核对并切换"));
    expect(card.getByText(/上次手动确认/).textContent).toContain(
      "personal@example.com",
    );
    fireEvent.click(card.getAllByText("移除")[1]);
    fireEvent.click(card.getByText("确认移除本机记录"));
    expect(card.queryByText(/上次手动确认/)).toBeNull();
    expect(card.queryByText("personal@example.com")).toBeNull();
    expect(card.getByText("team@example.com")).toBeTruthy();
  });

  it("keeps the active model visible while editing a draft", async () => {
    api.getAll.mockImplementation(async (app: string) =>
      app === "codex"
        ? {
            "aittcoway-codex": buildAittcowayProvider(
              "codex",
              "sk-fixture",
              "saved-model",
            ),
          }
        : {},
    );
    api.getCurrent.mockResolvedValue("aittcoway-codex");
    mount();
    await waitFor(() => expect(screen.queryByText("读取连接状态")).toBeNull());
    const card = screen.getAllByTestId("aw-client")[0];
    fireEvent.change(within(card).getByLabelText("模型"), {
      target: { value: "draft-model" },
    });
    expect(within(card).getByText("saved-model")).toBeTruthy();
    expect(api.update).not.toHaveBeenCalled();
  });
  it("rejects a legacy endpoint even when it uses the station provider id", async () => {
    api.getAll.mockResolvedValue({
      "aittcoway-codex": {
        id: "aittcoway-codex",
        name: "Legacy",
        settingsConfig: {
          config:
            'model = "legacy-model"\nmodel_provider = "legacy"\n[model_providers.legacy]\nbase_url = "https://other.example/v1"',
          auth: { OPENAI_API_KEY: "sk-old" },
        },
      },
    });
    api.getCurrent.mockResolvedValue("aittcoway-codex");
    mount();
    await waitFor(() => expect(screen.queryByText("读取连接状态")).toBeNull());
    expect(screen.queryByText("中转站已启用")).toBeNull();
    expect(
      screen.getAllByTestId("aw-client")[0].querySelector("input")?.value,
    ).toBe("");
    expect(api.update).not.toHaveBeenCalled();
  });
  it("shows five clients and excludes legacy suppliers", async () => {
    mount();
    await waitFor(() =>
      expect(screen.getAllByTestId("aw-client")).toHaveLength(5),
    );
    expect(screen.queryByText("ThirdParty")).toBeNull();
    expect(api.add).not.toHaveBeenCalled();
    expect(api.switch).not.toHaveBeenCalled();
  });
  it("hides relay inputs in official mode", async () => {
    mount();
    await waitFor(() => expect(screen.queryByText("读取连接状态")).toBeNull());
    const card = screen.getAllByTestId("aw-client")[0];
    fireEvent.click(within(card).getByRole("button", { name: "官方账号" }));
    expect(within(card).queryByRole("textbox")).toBeNull();
    expect(await within(card).findByText("使用客户端自行登录")).toBeTruthy();
  });
  it("isolates a failed client status read", async () => {
    api.getAll.mockImplementation(async (app: string) => {
      if (app === "gemini") throw new Error("Gemini config unreadable");
      return {};
    });
    mount();
    await waitFor(() =>
      expect(screen.getByText("Gemini config unreadable")).toBeTruthy(),
    );
    expect(screen.getAllByTestId("aw-client")).toHaveLength(5);
    expect(api.switch).not.toHaveBeenCalled();
  });
  it("writes only the confirmed client and reports activation without claiming a successful call", async () => {
    api.getCurrent.mockImplementation(async (app: string) =>
      api.switch.mock.calls.length && app === "codex" ? "aittcoway-codex" : "",
    );
    mount();
    await waitFor(() => expect(screen.queryByText("读取连接状态")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "账号与密钥" }));
    fireEvent.change(screen.getByLabelText("AITTCO API Key"), {
      target: { value: "sk-fixture" },
    });
    fireEvent.click(screen.getByRole("button", { name: "客户端" }));
    const card = screen.getAllByTestId("aw-client")[0];
    fireEvent.change(within(card).getByLabelText("模型"), {
      target: { value: "test-model" },
    });
    fireEvent.click(within(card).getByRole("button", { name: "应用配置" }));
    fireEvent.click(screen.getByRole("button", { name: "确认应用" }));
    await waitFor(() =>
      expect(api.switch).toHaveBeenCalledWith("aittcoway-codex", "codex"),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.add).toHaveBeenCalledTimes(1);
    expect(within(card).getByText("中转站已启用")).toBeTruthy();
    expect(within(card).getAllByText("尚未验证")).toHaveLength(2);
  });
  it("passes the fetched relay models to the Codex catalog on confirmation", async () => {
    api.models.mockResolvedValueOnce([
      { id: "gpt-5" },
      { id: "gemini-pro" },
      { id: "claude-sonnet" },
      { id: "gpt-image-1" },
    ]);
    mount();
    await waitFor(() => expect(screen.queryByText("读取连接状态")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "模型" }));
    fireEvent.change(screen.getByLabelText("AITTCO API Key"), {
      target: { value: "sk-fixture" },
    });
    fireEvent.click(screen.getByRole("button", { name: "获取模型" }));
    await screen.findByText(/模型列表已更新/);
    fireEvent.click(
      screen.getByRole("button", { name: "在 Codex 中配置全部模型" }),
    );
    const card = screen.getAllByTestId("aw-client")[0];
    expect(within(card).getByText(/切换 4 个模型/)).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "应用配置" }));
    fireEvent.click(screen.getByRole("button", { name: "确认应用" }));
    await waitFor(() => expect(api.add).toHaveBeenCalledTimes(1));
    expect(api.add.mock.calls[0][0].settingsConfig.modelCatalog.models).toEqual(
      [
        { model: "gpt-5" },
        { model: "claude-sonnet" },
        { model: "gemini-pro" },
        { model: "gpt-image-1" },
      ],
    );
  });
  it("requires confirmation before writing configuration", async () => {
    mount();
    await waitFor(() => expect(screen.queryByText("读取连接状态")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "账号与密钥" }));
    const key = screen.getByLabelText("AITTCO API Key");
    expect(key.getAttribute("type")).toBe("password");
    fireEvent.change(key, { target: { value: "sk-fixture" } });
    fireEvent.click(screen.getByRole("button", { name: "客户端" }));
    const card = screen.getAllByTestId("aw-client")[0];
    fireEvent.change(within(card).getByLabelText("模型"), {
      target: { value: "test-model" },
    });
    fireEvent.click(within(card).getByRole("button", { name: "应用配置" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(api.add).not.toHaveBeenCalled();
    expect(api.switch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(api.switch).not.toHaveBeenCalled();
  });
  it("confirms a chargeable native-protocol call and reports the reply separately from activation", async () => {
    api.getAll.mockImplementation(async (app: string) =>
      app === "codex"
        ? {
            "aittcoway-codex": buildAittcowayProvider(
              "codex",
              "sk-fixture",
              "saved-model",
            ),
          }
        : {},
    );
    api.getCurrent.mockResolvedValue("aittcoway-codex");
    mount();
    await waitFor(() => expect(screen.queryByText("读取连接状态")).toBeNull());
    const card = screen.getAllByTestId("aw-client")[0];
    fireEvent.click(within(card).getByRole("button", { name: "测试调用" }));
    expect(screen.getByText(/请求可能计费/)).toBeTruthy();
    expect(api.testCall).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "发送测试请求" }));
    await waitFor(() => expect(api.testCall).toHaveBeenCalledTimes(1));
    expect(api.testCall.mock.calls[0].slice(1)).toEqual([
      "codex",
      "saved-model",
      "sk-fixture",
    ]);
    expect(within(card).getByText("收到回复 · 321 ms")).toBeTruthy();
    expect(api.add).not.toHaveBeenCalled();
    expect(api.switch).not.toHaveBeenCalled();
  });
  it("clears the call result when the API key changes", async () => {
    api.getAll.mockImplementation(async (app: string) =>
      app === "codex"
        ? {
            "aittcoway-codex": buildAittcowayProvider(
              "codex",
              "sk-fixture",
              "saved-model",
            ),
          }
        : {},
    );
    api.getCurrent.mockResolvedValue("aittcoway-codex");
    mount();
    await waitFor(() => expect(screen.queryByText("读取连接状态")).toBeNull());
    const card = screen.getAllByTestId("aw-client")[0];
    fireEvent.click(within(card).getByRole("button", { name: "测试调用" }));
    fireEvent.click(screen.getByRole("button", { name: "发送测试请求" }));
    await waitFor(() =>
      expect(within(card).getByText("收到回复 · 321 ms")).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: "账号与密钥" }));
    fireEvent.change(screen.getByLabelText("AITTCO API Key"), {
      target: { value: "sk-next" },
    });
    fireEvent.click(screen.getByRole("button", { name: "客户端" }));
    expect(
      within(screen.getAllByTestId("aw-client")[0]).queryByText(
        "收到回复 · 321 ms",
      ),
    ).toBeNull();
  });

  it("clears the model list and its status when the API key changes", async () => {
    mount();
    await waitFor(() => expect(screen.queryByText("读取连接状态")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "模型" }));
    const key = screen.getByLabelText("AITTCO API Key");
    fireEvent.change(key, { target: { value: "sk-fixture" } });
    fireEvent.click(screen.getByRole("button", { name: "获取模型" }));
    expect(await screen.findByText("test-model")).toBeTruthy();
    fireEvent.change(key, { target: { value: "sk-next" } });
    expect(screen.queryByText("test-model")).toBeNull();
    expect(screen.queryByText(/模型列表已更新/)).toBeNull();
  });

  it("ignores a late reply after cancelling a call", async () => {
    let reply: (result: { responseTimeMs: number }) => void = () => {};
    api.testCall.mockReturnValueOnce(
      new Promise((resolve) => {
        reply = resolve;
      }),
    );
    mount();
    await waitFor(() => expect(screen.queryByText("读取连接状态")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "账号与密钥" }));
    fireEvent.change(screen.getByLabelText("AITTCO API Key"), {
      target: { value: "sk-fixture" },
    });
    fireEvent.click(screen.getByRole("button", { name: "客户端" }));
    const card = screen.getAllByTestId("aw-client")[0];
    fireEvent.change(within(card).getByLabelText("模型"), {
      target: { value: "test-model" },
    });
    fireEvent.click(within(card).getByRole("button", { name: "测试调用" }));
    fireEvent.click(screen.getByRole("button", { name: "发送测试请求" }));
    fireEvent.click(screen.getByRole("button", { name: "取消测试" }));
    expect(await screen.findByText("连接测试已取消。")).toBeTruthy();
    expect(api.cancelCall).toHaveBeenCalledWith(api.testCall.mock.calls[0][0]);
    reply({ responseTimeMs: 321 });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(card).queryByText("收到回复 · 321 ms")).toBeNull();
  });
});
