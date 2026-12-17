export const labels = {
  "windows-x86_64": "Windows 10 / 11 · x64",
  "darwin-aarch64": "macOS · Apple Silicon（M 系列）",
  "darwin-x86_64": "macOS · Intel",
};
export function detectPlatform(navigator, renderer = "") {
  const platform =
    navigator.userAgentData?.platform || navigator.platform || "";
  const agent = navigator.userAgent || "";
  if (/Windows|Win32/i.test(platform) || /Windows/i.test(agent))
    return "windows-x86_64";
  if (/Mac/i.test(platform + agent) && !(navigator.maxTouchPoints > 1)) {
    const architecture = navigator.userAgentData?.architecture || "";
    if (/arm|Apple M/i.test(architecture + renderer)) return "darwin-aarch64";
    if (/Intel|x86/i.test(architecture + renderer)) return "darwin-x86_64";
    return "mac-unknown";
  }
  return null;
}
export function packageUrl(entry, version, origin) {
  const url = new URL(entry.download_url || entry.url);
  const prefix = "/aittcoway/releases/" + version + "/";
  if (
    url.origin !== origin ||
    !url.pathname.startsWith(prefix) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw Error("无效下载地址");
  }
  return url;
}
