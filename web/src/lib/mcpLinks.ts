/**
 * Deterministic MCP snippet & HTTPS-validated deep-link helpers for Datos Bolivia.
 */

import { isSafeHttpsUrl } from "./urlSafety";

export interface LocalMcpCommand {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export interface DeepLinkOptions {
  name: string;
  mcpUrl?: string | null;
  localCommand?: LocalMcpCommand;
}

export interface ClientSnippetsInput {
  siteTitle: string;
  catalogUrl: string;
  mcpUrl?: string | null;
  repositoryUrl?: string | null;
}

export interface ClientSnippets {
  hasRemoteMcp: boolean;
  remoteMcpUrl: string | null;
  llmsTxtUrl: string;
  llmsFullTxtUrl: string;
  serverName: string;
  prePypiFallbackCmd: string;
  claudeWebUrl: string | null;
  chatgptWebUrl: string | null;
  geminiWebUrl: string;
  cursorRemoteDeepLink: string | null;
  cursorLocalDeepLink: string | null;
  vscodeRemoteDeepLink: string | null;
  vscodeLocalDeepLink: string | null;
  claudeWebSteps: string | null;
  chatgptWebSteps: string | null;
  geminiWebSteps: string | null;
  geminiWebPrompt: string;
  antigravityJson: string;
  codexToml: string;
  claudeCodeCli: string;
  geminiCliJson: string;
  cursorJson: string;
  vscodeJson: string;
}

const DEFAULT_CATALOG_URL = "https://datos-bolivia.github.io/catalogo-datamesh";
const DEFAULT_REPO_URL = "https://github.com/datos-bolivia/catalogo-datamesh";
const PINNED_ODKN_GIT = "https://github.com/andres-chirinos/odkn.git@03e9f60";

export const CLAUDE_CONNECTORS_URL = "https://claude.ai/settings/connectors";
export const CHATGPT_CONNECTORS_URL = "https://chatgpt.com/#settings/Connectors";
export const GEMINI_CONNECTORS_URL = "https://gemini.google.com/customize/connectors";

function toUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function slugifyServerName(siteTitle: string): string {
  const clean = siteTitle
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean ? `${clean.slice(0, 28)}` : "datos-bolivia";
}

export function buildCursorDeepLink({ name, mcpUrl, localCommand }: DeepLinkOptions): string | null {
  const trimmedUrl = (mcpUrl ?? "").trim();
  if (trimmedUrl) {
    if (!isSafeHttpsUrl(trimmedUrl)) return null;
    const cfg = JSON.stringify({ url: trimmedUrl });
    return `cursor://anysphere.cursor-deeplink/mcp/install?name=${encodeURIComponent(name)}&config=${encodeURIComponent(toUtf8Base64(cfg))}`;
  }
  if (localCommand) {
    const payload: Record<string, unknown> = {
      command: localCommand.command,
      args: localCommand.args,
    };
    if (localCommand.env && Object.keys(localCommand.env).length > 0) {
      payload.env = localCommand.env;
    }
    return `cursor://anysphere.cursor-deeplink/mcp/install?name=${encodeURIComponent(name)}&config=${encodeURIComponent(toUtf8Base64(JSON.stringify(payload)))}`;
  }
  return null;
}

export function buildVsCodeDeepLink({ name, mcpUrl, localCommand }: DeepLinkOptions): string | null {
  const trimmedUrl = (mcpUrl ?? "").trim();
  if (trimmedUrl) {
    if (!isSafeHttpsUrl(trimmedUrl)) return null;
    const payload = { name, type: "http", url: trimmedUrl };
    return `vscode:mcp/install?${encodeURIComponent(JSON.stringify(payload))}`;
  }
  if (localCommand) {
    const payload: Record<string, unknown> = {
      name,
      type: "stdio",
      command: localCommand.command,
      args: localCommand.args,
    };
    if (localCommand.env && Object.keys(localCommand.env).length > 0) {
      payload.env = localCommand.env;
    }
    return `vscode:mcp/install?${encodeURIComponent(JSON.stringify(payload))}`;
  }
  return null;
}

export function buildClientSnippets({
  siteTitle,
  catalogUrl,
  mcpUrl,
  repositoryUrl,
}: ClientSnippetsInput): ClientSnippets {
  const cleanCatalogUrl = (catalogUrl || DEFAULT_CATALOG_URL).trim().replace(/\/+$/, "");
  const cleanRepoUrl = (repositoryUrl || DEFAULT_REPO_URL).trim().replace(/\/+$/, "").replace(/\.git$/, "");
  const trimmedMcp = (mcpUrl ?? "").trim();
  const validMcpUrl = isSafeHttpsUrl(trimmedMcp) ? trimmedMcp : null;
  const serverName = slugifyServerName(siteTitle);
  const isCustomFork = cleanCatalogUrl !== DEFAULT_CATALOG_URL;

  const llmsTxtUrl = `${cleanCatalogUrl}/llms.txt`;
  const llmsFullTxtUrl = `${cleanCatalogUrl}/llms-full.txt`;

  const localArgs = isCustomFork
    ? ["datos-bo", "mcp", "--source", cleanCatalogUrl]
    : ["datos-bo", "mcp"];

  const localCmd: LocalMcpCommand = {
    command: "uvx",
    args: localArgs,
    ...(isCustomFork ? { env: { DATOS_BO_CATALOG_URL: cleanCatalogUrl } } : {}),
  };

  const prePypiFallbackCmd =
    `uvx --with "git+${PINNED_ODKN_GIT}#subdirectory=usecases/odkn/python" ` +
    `--from "git+${cleanRepoUrl}.git#subdirectory=packages/datos-bo" ` +
    `datos-bo mcp${isCustomFork ? ` --source "${cleanCatalogUrl}"` : ""}`;

  const cursorRemoteDeepLink = validMcpUrl
    ? buildCursorDeepLink({ name: serverName, mcpUrl: validMcpUrl })
    : null;
  const cursorLocalDeepLink = buildCursorDeepLink({
    name: `${serverName}-local`,
    localCommand: localCmd,
  });
  const vscodeRemoteDeepLink = validMcpUrl
    ? buildVsCodeDeepLink({ name: serverName, mcpUrl: validMcpUrl })
    : null;
  const vscodeLocalDeepLink = buildVsCodeDeepLink({
    name: `${serverName}-local`,
    localCommand: localCmd,
  });

  const claudeWebSteps = validMcpUrl
    ? `1. Abre Claude Web -> Configuración -> Conectores (Integrations) -> Agregar conector personalizado.\n2. Nombre: ${siteTitle}\n3. URL del servidor MCP remoto:\n   ${validMcpUrl}\n4. Guarda y pregunta: "¿Qué datasets tienen datos por departamento y cómo los cruzo para el Departamento de La Paz?"`
    : null;

  const chatgptWebSteps = validMcpUrl
    ? `1. Abre ChatGPT Web -> Configuración -> Aplicaciones y conectores -> Modo desarrollador -> Crear conector MCP.\n2. Nombre: ${siteTitle}\n3. URL del endpoint MCP (Streamable HTTP):\n   ${validMcpUrl}\n4. Autenticación: Sin autenticación (datos públicos abiertos).`
    : null;

  const geminiWebSteps = validMcpUrl
    ? `1. Abre Gemini -> Personalizar -> Conectores (${GEMINI_CONNECTORS_URL}) -> Agregar conector MCP.\n2. Nombre: ${siteTitle}\n3. URL del servidor MCP remoto:\n   ${validMcpUrl}\n4. Autenticación: Sin autenticación (datos públicos abiertos).`
    : null;

  const geminiWebPrompt = `Usa este portal público de datos abiertos de Bolivia como referencia:\n${llmsTxtUrl}\n\n(Contexto completo: ${llmsFullTxtUrl})\n\nPregunta: ¿Qué conjuntos de datos públicos tienen cobertura departamental y qué variables puedo cruzar por código oficial INE?`;

  const antigravityJson = JSON.stringify(
    {
      mcpServers: {
        [serverName]: {
          command: localCmd.command,
          args: localCmd.args,
          ...(localCmd.env ? { env: localCmd.env } : {}),
        },
      },
    },
    null,
    2
  );

  const codexArgsToml = localCmd.args.map((a) => JSON.stringify(a)).join(", ");
  const codexEnvBlock = localCmd.env
    ? `\n[mcp_servers.${serverName}.env]\nDATOS_BO_CATALOG_URL = ${JSON.stringify(cleanCatalogUrl)}\n`
    : "";
  const codexToml = `[mcp_servers.${serverName}]\ncommand = "uvx"\nargs = [${codexArgsToml}]\n${codexEnvBlock}`.trim();

  const claudeCodeCli = validMcpUrl
    ? `# Opción A — MCP Remoto (solo metadatos y métricas precalculadas):\nclaude mcp add --transport http ${serverName} ${validMcpUrl}\n\n# Opción B — MCP Local (incluye carga y cruces tabulares locales):\nclaude mcp add ${serverName}-local -- uvx ${localCmd.args.join(" ")}`
    : `# MCP Local (metadatos + carga y cruces tabulares locales):\nclaude mcp add ${serverName} -- uvx ${localCmd.args.join(" ")}`;

  const geminiCliJson = JSON.stringify(
    {
      mcpServers: {
        [serverName]: validMcpUrl
          ? { httpUrl: validMcpUrl }
          : {
              command: localCmd.command,
              args: localCmd.args,
              ...(localCmd.env ? { env: localCmd.env } : {}),
            },
      },
    },
    null,
    2
  );

  const cursorJson = JSON.stringify(
    {
      mcpServers: {
        ...(validMcpUrl ? { [serverName]: { url: validMcpUrl } } : {}),
        [`${serverName}-local`]: {
          command: localCmd.command,
          args: localCmd.args,
          ...(localCmd.env ? { env: localCmd.env } : {}),
        },
      },
    },
    null,
    2
  );

  const vscodeJson = JSON.stringify(
    {
      servers: {
        ...(validMcpUrl ? { [serverName]: { type: "http", url: validMcpUrl } } : {}),
        [`${serverName}-local`]: {
          type: "stdio",
          command: localCmd.command,
          args: localCmd.args,
          ...(localCmd.env ? { env: localCmd.env } : {}),
        },
      },
    },
    null,
    2
  );

  return {
    hasRemoteMcp: Boolean(validMcpUrl),
    remoteMcpUrl: validMcpUrl,
    llmsTxtUrl,
    llmsFullTxtUrl,
    serverName,
    prePypiFallbackCmd,
    claudeWebUrl: validMcpUrl ? CLAUDE_CONNECTORS_URL : null,
    chatgptWebUrl: validMcpUrl ? CHATGPT_CONNECTORS_URL : null,
    geminiWebUrl: GEMINI_CONNECTORS_URL,
    cursorRemoteDeepLink,
    cursorLocalDeepLink,
    vscodeRemoteDeepLink,
    vscodeLocalDeepLink,
    claudeWebSteps,
    chatgptWebSteps,
    geminiWebSteps,
    geminiWebPrompt,
    antigravityJson,
    codexToml,
    claudeCodeCli,
    geminiCliJson,
    cursorJson,
    vscodeJson,
  };
}
