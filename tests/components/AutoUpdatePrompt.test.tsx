import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AutoUpdatePrompt } from "@/components/AutoUpdatePrompt";

const update = vi.hoisted(() => ({
  updateInfo: null as { availableVersion: string } | null,
  autoUpdateSupported: true,
  autoUpdateDownloading: false,
  isDismissed: false,
  dismissUpdate: vi.fn(),
  checkUpdate: vi.fn(),
  readyUpdate: null as { version: string } | null,
  routingInUse: false,
  refreshAutoUpdate: vi.fn(async () => {}),
  resetDismiss: vi.fn(),
}));

const api = vi.hoisted(() => ({
  installUpdateAndRestart: vi.fn(async () => true),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { version?: string }) =>
      options?.version ? `${key}:${options.version}` : key,
  }),
}));

vi.mock("@/contexts/UpdateContext", () => ({
  useUpdate: () => update,
}));

vi.mock("@/lib/api", () => ({
  settingsApi: api,
}));

describe("AutoUpdatePrompt", () => {
  beforeEach(() => {
    localStorage.clear();
    update.updateInfo = null;
    update.autoUpdateDownloading = false;
    update.isDismissed = false;
    api.installUpdateAndRestart.mockReset();
    api.installUpdateAndRestart.mockResolvedValue(true);
    update.readyUpdate = null;
    update.routingInUse = false;
    api.installUpdateAndRestart.mockClear();
    update.refreshAutoUpdate.mockClear();
  });

  it("renders nothing until an update has been downloaded", () => {
    const { container } = render(<AutoUpdatePrompt />);
    expect(container).toBeEmptyDOMElement();
  });

  it("stays silent while prefetching and offers installation only after verification", () => {
    update.updateInfo = { availableVersion: "0.4.7" };
    update.autoUpdateDownloading = true;
    const { container, rerender } = render(<AutoUpdatePrompt />);
    expect(container).toBeEmptyDOMElement();
    update.autoUpdateDownloading = false;
    update.readyUpdate = { version: "0.4.7" };
    rerender(<AutoUpdatePrompt />);
    expect(screen.getByText("autoUpdate.installNow")).toBeEnabled();
    expect(api.installUpdateAndRestart).not.toHaveBeenCalled();
  });

  it("asks before installing and warns when routing is in use", () => {
    update.readyUpdate = { version: "4.1.0" };
    update.routingInUse = true;
    render(<AutoUpdatePrompt />);

    expect(screen.getByText("autoUpdate.readyTitle:4.1.0")).toBeInTheDocument();
    expect(screen.getByText("autoUpdate.readyBodyRouting")).toBeInTheDocument();
    expect(api.installUpdateAndRestart).not.toHaveBeenCalled();
  });

  it("installs only when the user confirms", async () => {
    update.readyUpdate = { version: "4.1.0" };
    render(<AutoUpdatePrompt />);

    await userEvent.click(screen.getByText("autoUpdate.installNow"));
    expect(api.installUpdateAndRestart).toHaveBeenCalledTimes(1);
  });

  it("dismisses the prompt and respects the saved dismissal", async () => {
    update.updateInfo = { availableVersion: "4.1.0" };
    const { container, rerender } = render(<AutoUpdatePrompt />);
    await userEvent.click(screen.getByText("autoUpdate.ignore"));
    expect(update.dismissUpdate).toHaveBeenCalled();
    update.isDismissed = true;
    rerender(<AutoUpdatePrompt />);
    expect(container).toBeEmptyDOMElement();
  });

  it("downloads and installs after one confirmation and allows retry after failure", async () => {
    update.updateInfo = { availableVersion: "4.1.0" };
    api.installUpdateAndRestart.mockRejectedValueOnce(new Error("offline"));
    render(<AutoUpdatePrompt />);
    expect(api.installUpdateAndRestart).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText("autoUpdate.downloadNow"));
    await waitFor(() =>
      expect(screen.getByText("autoUpdate.downloadNow")).toBeEnabled(),
    );
    await userEvent.click(screen.getByText("autoUpdate.downloadNow"));
    expect(api.installUpdateAndRestart).toHaveBeenCalledTimes(2);
  });
});
