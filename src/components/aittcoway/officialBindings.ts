import { invoke } from "@tauri-apps/api/core";
import { authGetStatus } from "@/lib/api/auth";
import type { Provider } from "@/types";

export type Target = {
  id: string;
  label: string;
  providerId: string;
  login: string;
};
export type Profile = { id: string; label: string; login: string };
export const storage = "aittcoway.desktop.profiles.v1.";
export function boundId(p?: Provider) {
  const b = p?.meta?.authBinding;
  return p?.category === "official" &&
    b?.source === "managed_account" &&
    b.authProvider === "codex_oauth"
    ? b.accountId
    : undefined;
}
export function readProfiles(client: string): Profile[] {
  const profiles: Profile[] = JSON.parse(
    localStorage.getItem(storage + client) || "[]",
  );
  if (
    !Array.isArray(profiles) ||
    profiles.some(
      (p) =>
        !p ||
        !p.id ||
        ![p.id, p.label, p.login].every((v) => typeof v === "string"),
    )
  )
    throw Error("账号备注无法读取");
  return profiles;
}
export async function validateTarget(
  client: string,
  target: Target,
  providers: Record<string, Provider>,
) {
  if (client === "codex") {
    const status = await authGetStatus("codex_oauth");
    const row = status.accounts.find((a) => a.id === target.id);
    if (
      !row ||
      row.reauth_required ||
      row.requires_reauth ||
      row.login !== target.login ||
      boundId(providers[target.providerId]) !== target.id
    )
      throw Error("账号或授权已变化，请刷新账号并重新授权。");
  } else if (
    client !== "claude-desktop" ||
    target.providerId !== "claude-desktop-official" ||
    !readProfiles(client).some(
      (p) =>
        p.id === target.id &&
        p.login === target.login &&
        p.label === target.label,
    )
  )
    throw Error("账号已变化，请重新选择。");
}
export async function checkStore() {
  await invoke("check_codex_desktop_store");
}
export async function matchesLogin(id: string) {
  return (
    (await invoke<boolean>("codex_login_matches", { accountId: id })) === true
  );
}
