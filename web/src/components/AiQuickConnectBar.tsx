import { useState } from "react";
import { Link } from "react-router-dom";
import { Bot, Check, Copy, ExternalLink, FileText } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import { buildClientSnippets } from "../lib/mcpLinks";

const DEFAULT_CATALOG_URL = "https://www.andreschirinos.com/datos-bo";

interface Props {
  catalog: CoreCatalogData;
  align?: "left" | "center";
}

type FeedbackState = { key: string; message: string } | null;

export function AiQuickConnectBar({ catalog, align = "left" }: Props) {
  const [feedback, setFeedback] = useState<FeedbackState>(null);

  const catalogUrl = (catalog.config.catalog_url || DEFAULT_CATALOG_URL).replace(/\/+$/, "");
  const snippets = buildClientSnippets({
    siteTitle: catalog.config.site_title,
    catalogUrl,
    mcpUrl: catalog.config.mcp_url,
    repositoryUrl: catalog.config.repository_url,
  });

  const copyWithFeedback = (key: string, value: string, message: string) => {
    navigator.clipboard?.writeText(value).catch(() => undefined);
    setFeedback({ key, message });
    window.setTimeout(() => setFeedback((prev) => (prev?.key === key ? null : prev)), 2600);
  };

  return (
    <div
      className="pt-2.5 border-t border-[var(--dm-border-subtle)] space-y-1.5"
      aria-label="Conexión rápida con asistentes de inteligencia artificial"
    >
      <div
        className={`flex flex-wrap items-center gap-1.5 text-xs ${
          align === "center" ? "justify-center" : "justify-start"
        }`}
      >
        <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-[var(--dm-text-muted)] mr-0.5">
          <Bot className="w-3.5 h-3.5 text-[var(--dm-interactive)]" aria-hidden="true" />
          Conectar IA / MCP:
        </span>

        {snippets.hasRemoteMcp && snippets.remoteMcpUrl && snippets.claudeWebUrl && (
          <a
            href={snippets.claudeWebUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              copyWithFeedback(
                "claude",
                snippets.remoteMcpUrl!,
                "URL del conector copiada — pégala en Claude -> Conectores"
              )
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)] text-[var(--dm-primary)] font-semibold transition-colors"
            title="Copia la URL del conector y abre Conectores de Claude"
          >
            <span>Claude</span>
            <ExternalLink className="w-3 h-3 opacity-70" aria-hidden="true" />
          </a>
        )}

        {snippets.hasRemoteMcp && snippets.remoteMcpUrl && snippets.chatgptWebUrl && (
          <a
            href={snippets.chatgptWebUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              copyWithFeedback(
                "chatgpt",
                snippets.remoteMcpUrl!,
                "URL del conector copiada — pégala en ChatGPT -> Conectores"
              )
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)] text-[var(--dm-primary)] font-semibold transition-colors"
            title="Copia la URL del conector y abre Conectores de ChatGPT"
          >
            <span>ChatGPT</span>
            <ExternalLink className="w-3 h-3 opacity-70" aria-hidden="true" />
          </a>
        )}

        {snippets.hasRemoteMcp && snippets.remoteMcpUrl && (
          <a
            href={snippets.geminiWebUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              copyWithFeedback(
                "gemini",
                snippets.remoteMcpUrl!,
                "URL del conector copiada — pégala en Gemini -> Conectores"
              )
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)] text-[var(--dm-primary)] font-semibold transition-colors"
            title="Copia la URL del conector y abre Conectores de Gemini"
          >
            <span>Gemini</span>
            <ExternalLink className="w-3 h-3 opacity-70" aria-hidden="true" />
          </a>
        )}

        {snippets.hasRemoteMcp && snippets.remoteMcpUrl && (
          <button
            type="button"
            onClick={() =>
              copyWithFeedback("mcp", snippets.remoteMcpUrl!, "URL del servidor MCP copiada al portapapeles")
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)] text-[var(--dm-text-muted)] font-medium transition-colors cursor-pointer"
            title={snippets.remoteMcpUrl}
          >
            {feedback?.key === "mcp" ? (
              <>
                <Check className="w-3 h-3 text-[var(--dm-success)]" aria-hidden="true" />
                <span>MCP copiado</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" aria-hidden="true" />
                <span>Copiar MCP</span>
              </>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            copyWithFeedback("llms", snippets.llmsTxtUrl, "URL llms.txt copiada al portapapeles")
          }
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)] text-[var(--dm-text-muted)] font-medium transition-colors cursor-pointer"
          title={snippets.llmsTxtUrl}
        >
          {feedback?.key === "llms" ? (
            <>
              <Check className="w-3 h-3 text-[var(--dm-success)]" aria-hidden="true" />
              <span>Copiado</span>
            </>
          ) : (
            <>
              <FileText className="w-3 h-3" aria-hidden="true" />
              <span>llms.txt</span>
            </>
          )}
        </button>

        <Link
          to="/documentacion?tab=ia"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[#bfd1f7] bg-[var(--dm-interactive-soft)] hover:bg-[var(--dm-interactive)] hover:text-white text-[var(--dm-interactive)] font-semibold transition-colors"
        >
          <span>Guía MCP y Python →</span>
        </Link>
      </div>

      {feedback && (
        <p
          className="text-[11px] font-medium text-[var(--dm-success)]"
          role="status"
          aria-live="polite"
        >
          {feedback.message}
        </p>
      )}
    </div>
  );
}
