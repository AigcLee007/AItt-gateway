import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { useTranslation } from "react-i18next";
import { ExternalLink } from "lucide-react";
import { settingsApi } from "@/lib/api/settings";
import { AITTCO_BASE_URL } from "@/lib/aittcoway";
import license from "../../../LICENSE?raw";

export function AboutSection() {
  const { t } = useTranslation();
  const [version, setVersion] = useState("");
  useEffect(() => {
    void getVersion()
      .then(setVersion)
      .catch(() => setVersion(""));
  }, []);
  return (
    <section className="space-y-6 rounded-2xl border border-border bg-surface p-6 md:p-8">
      <header className="flex items-center gap-3">
        <h2 className="text-2xl font-semibold">Aittcoway</h2>
        {version && (
          <span className="rounded-md bg-muted px-2 py-1 text-xs">
            v{version}
          </span>
        )}
      </header>
      <div className="flex flex-wrap gap-2" aria-label="支持的客户端">
        {[
          "Claude Desktop",
          "Codex",
          "WorkBuddy",
          "Claude Code",
          "Gemini CLI",
        ].map((name) => (
          <span
            key={name}
            className="rounded-lg border border-border px-3 py-2 text-sm text-fg-2"
          >
            {name}
          </span>
        ))}
      </div>
      <button
        className="flex min-h-10 items-center gap-2 rounded-lg text-sm text-primary hover:underline"
        onClick={() => void settingsApi.openExternal(AITTCO_BASE_URL)}
      >
        {t("settings.officialWebsite")} · api.aittco.com{" "}
        <ExternalLink size={15} />
      </button>
      <details className="border-t pt-4 text-sm text-muted-foreground">
        <summary className="cursor-pointer">MIT License</summary>
        <pre className="mt-3 whitespace-pre-wrap font-sans text-xs leading-relaxed">
          {license}
        </pre>
      </details>
    </section>
  );
}
