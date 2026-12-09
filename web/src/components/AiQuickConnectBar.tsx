import { useState } from "react";
import { Link } from "react-router-dom";
import { Bot, Check, Copy, ExternalLink, FileText } from "lucide-react";
import type { CoreCatalogData } from "../lib/catalogClient";
import { buildClientSnippets } from "../lib/mcpLinks";

const DEFAULT_CATALOG_URL = "https://datos-bolivia.github.io/catalogo-datamesh";

interface Props {
  catalog: CoreCatalogData;
}

type FeedbackState = { key: string; message: string } | null;

export function AiQuickConnectBar({ catalog }: Props) {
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
      className="mt-3 pt-2.5 border-t border-[var(--dm-border-subtle)] space-y-1.5"
      aria-label="Conexión rápida con agentes de IA"
    >
      <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--dm-text-muted)] mr-0.5">
          <Bot className="w-3.5 h-3.5 text-[var(--dm-interactive)]" />
          Conectar IA:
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
                "MCP URL copiada — pégala en Claude -> Conectores ✓"
              )
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)] text-[var(--dm-primary)] font-semibold transition"
            title="Copia la URL del servidor MCP y abre Conectores de Claude"
          >
            <span>Claude</span>
            <ExternalLink className="w-3 h-3 opacity-70" />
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
                "MCP URL copiada — pégala en ChatGPT -> Conectores ✓"
              )
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)] text-[var(--dm-primary)] font-semibold transition"
            title="Copia la URL del servidor MCP y abre Conectores de ChatGPT"
          >
            <span>ChatGPT</span>
            <ExternalLink className="w-3 h-3 opacity-70" />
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
                "MCP URL copiada — pégala en Gemini -> Conectores ✓"
              )
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)] text-[var(--dm-primary)] font-semibold transition"
            title="Copia la URL del servidor MCP y abre Conectores de Gemini"
          >
            <span>Gemini</span>
            <ExternalLink className="w-3 h-3 opacity-70" />
          </a>
        )}

        {snippets.hasRemoteMcp && snippets.remoteMcpUrl && (
          <button
            type="button"
            onClick={() =>
              copyWithFeedback("mcp", snippets.remoteMcpUrl!, "MCP URL copiada al portapapeles ✓")
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)] text-[var(--dm-text-muted)] font-medium transition cursor-pointer"
            title={snippets.remoteMcpUrl}
          >
            {feedback?.key === "mcp" ? (
              <>
                <Check className="w-3 h-3 text-emerald-600" />
                <span>Copiado ✓</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copiar MCP</span>
              </>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            copyWithFeedback("llms", snippets.llmsTxtUrl, "URL llms.txt copiada al portapapeles ✓")
          }
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] hover:text-[var(--dm-interactive)] text-[var(--dm-text-muted)] font-medium transition cursor-pointer"
          title={snippets.llmsTxtUrl}
        >
          {feedback?.key === "llms" ? (
            <>
              <Check className="w-3 h-3 text-emerald-600" />
              <span>Copiado ✓</span>
            </>
          ) : (
            <>
              <FileText className="w-3 h-3" />
              <span>llms.txt</span>
            </>
          )}
        </button>

        <Link
          to="/documentacion?tab=ia"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--dm-interactive)]/30 bg-[var(--dm-interactive)]/5 hover:bg-[var(--dm-interactive)] hover:text-white text-[var(--dm-interactive)] font-semibold transition"
        >
          <span>Cursor, VS Code, Antigravity →</span>
        </Link>
      </div>

      {feedback && (
        <p className="text-[11px] font-medium text-emerald-700" role="status" aria-live="polite">
          {feedback.message}
        </p>
      )}
    </div>
  );
}
