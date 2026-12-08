import type { CodeBlockItem, DocItem } from "../types/catalog";

export interface ParsedViewSpec {
  title: string;
  description: string;
  sourceNodeKey: string;
  joinNodeKey?: string;
  joinOn?: string;
  sql: string;
  vegaLite: string;
  geojson: string;
  sourceUrl: string;
}

const MAX_INLINE_GEOJSON_BYTES = 25 * 1024;
const BLOCKED_HOST_RE = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i;

export function isAllowedPublicL0Url(rawUrl: string, catalogAllowedUrls: Set<string>): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return false;
    if (BLOCKED_HOST_RE.test(u.hostname)) return false;
    return catalogAllowedUrls.has(rawUrl);
  } catch {
    return false;
  }
}

export function isLikelyCorsFriendlyUrl(rawUrl: string): { ok: boolean; reason?: string } {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return { ok: false, reason: "Requiere HTTPS" };
    if (u.hostname.includes("kaggle.com")) {
      return { ok: false, reason: "Kaggle requiere sesión/descarga manual (bloquea CORS)" };
    }
    if (u.pathname.toLowerCase().endsWith(".zip")) {
      return { ok: false, reason: "Archivo ZIP remoto: descargar o consultar con DuckDB CLI" };
    }
    if (u.hostname === "raw.githubusercontent.com") {
      return { ok: true };
    }
    if (u.hostname.endsWith(".github.io") || u.hostname.includes("jsdelivr.net")) {
      return { ok: true };
    }
    return { ok: true, reason: "Host institucional externo: depende de cabeceras CORS del servidor" };
  } catch {
    return { ok: false, reason: "URL inválida" };
  }
}

export function extractViewSpecFromDoc(doc: DocItem, fallbackTitle = "Vista"): ParsedViewSpec {
  const blocks: CodeBlockItem[] = doc.code_blocks || [];
  const sql = blocks.find((b) => b.lang === "sql")?.code || "";
  const vegaLite = blocks.find((b) => b.lang === "vega-lite")?.code || "";
  const geojson = blocks.find((b) => b.lang === "geojson")?.code || "";

  let sourceNodeKey = "";
  const srcMatch = sql.match(/^--\s*(?:source|left):\s*([^\s(]+)/im);
  if (srcMatch) {
    sourceNodeKey = srcMatch[1].trim();
  }
  let joinNodeKey: string | undefined;
  const rightMatch = sql.match(/^--\s*right:\s*([^\s(]+)/im);
  if (rightMatch) {
    joinNodeKey = rightMatch[1].trim();
  }
  let joinOn: string | undefined;
  const clsMatch = sql.match(/^--\s*classification:\s*([^\s(]+)/im);
  if (clsMatch) {
    joinOn = clsMatch[1].trim();
  }

  return {
    title: doc.title || fallbackTitle,
    description: "",
    sourceNodeKey,
    joinNodeKey,
    joinOn,
    sql,
    vegaLite,
    geojson,
    sourceUrl: "",
  };
}

export function serializeViewToOdknMarkdown(spec: ParsedViewSpec, siteTitle = "Datos Bolivia"): string {
  const slugTitle = spec.title.trim() || "Vista personalizada";
  const desc = spec.description.trim() || `Vista analítica creada en el catálogo ${siteTitle}.`;
  const parts: string[] = [
    "---",
    "type: View",
    `title: ${JSON.stringify(slugTitle)}`,
    `description: ${JSON.stringify(desc)}`,
    "status: active",
    "tags:",
    "  - TLP:CLEAR",
    "  - vista",
    "x-odkn:",
    "  class: computation",
    "---",
    "",
    `# ${slugTitle}`,
    "",
    desc,
  ];

  if (spec.sql.trim()) {
    const headers: string[] = [];
    if (spec.sourceNodeKey && !spec.sql.includes("-- source:")) {
      headers.push(`-- source: ${spec.sourceNodeKey}`);
    }
    if (spec.joinNodeKey && !spec.sql.includes("-- right:")) {
      headers.push(`-- right: ${spec.joinNodeKey}`);
    }
    if (spec.joinOn && !spec.sql.includes("-- classification:")) {
      headers.push(`-- classification: ${spec.joinOn}`);
    }
    const headerBlock = headers.length > 0 ? `${headers.join("\n")}\n` : "";
    parts.push("", "```sql", `${headerBlock}${spec.sql.trim()}`, "```");
  }
  if (spec.vegaLite.trim()) {
    parts.push("", "```vega-lite", spec.vegaLite.trim(), "```");
  }
  if (spec.geojson.trim()) {
    const geoBytes = new TextEncoder().encode(spec.geojson).length;
    if (geoBytes <= MAX_INLINE_GEOJSON_BYTES) {
      parts.push("", "```geojson", spec.geojson.trim(), "```");
    }
  }
  return parts.join("\n") + "\n";
}

export function sanitizeVegaLiteSpec(rawJson: string): {
  spec: Record<string, unknown> | null;
  error: string | null;
} {
  if (!rawJson.trim()) return { spec: null, error: null };
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { spec: null, error: "La especificación Vega-Lite debe ser un objeto JSON." };
    }
    const clean = structuredClone(parsed);
    // Security: recursively strip ALL external url, datasets, and href channels and block mark: "image"
    let hasBlockedImageMark = false;
    const sanitizeNode = (obj: unknown): void => {
      if (!obj || typeof obj !== "object") return;
      if (Array.isArray(obj)) {
        obj.forEach(sanitizeNode);
        return;
      }
      const rec = obj as Record<string, unknown>;
      if (rec.mark === "image") {
        hasBlockedImageMark = true;
      } else if (
        rec.mark &&
        typeof rec.mark === "object" &&
        !Array.isArray(rec.mark) &&
        (rec.mark as Record<string, unknown>).type === "image"
      ) {
        hasBlockedImageMark = true;
      }
      if ("url" in rec) {
        delete rec.url;
      }
      if ("href" in rec) {
        delete rec.href;
      }
      if ("datasets" in rec) {
        delete rec.datasets;
      }
      for (const val of Object.values(rec)) {
        sanitizeNode(val);
      }
    };
    sanitizeNode(clean);
    if (hasBlockedImageMark) {
      return {
        spec: null,
        error: 'Por seguridad, la marca Vega-Lite "image" no está permitida en el navegador.',
      };
    }
    clean.data = { name: "table" };
    return { spec: clean, error: null };
  } catch (err) {
    return { spec: null, error: `JSON Vega-Lite inválido: ${(err as Error).message}` };
  }
}

export async function encodeShareState(spec: ParsedViewSpec, maxBytes = 4096): Promise<string> {
  // Never pack large raw GeoJSON into share URLs
  const payloadObj = {
    t: spec.title,
    d: spec.description,
    k: spec.sourceNodeKey,
    j: spec.joinNodeKey || "",
    o: spec.joinOn || "",
    q: spec.sql,
    v: spec.vegaLite,
    u: spec.sourceUrl,
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
  let outBytes = jsonBytes;
  if (typeof CompressionStream !== "undefined") {
    const cs = new CompressionStream("deflate-raw");
    const writer = cs.writable.getWriter();
    writer.write(jsonBytes);
    writer.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    outBytes = new Uint8Array(buf);
  }
  let bin = "";
  for (const b of outBytes) bin += String.fromCharCode(b);
  const b64url = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (b64url.length > maxBytes) {
    throw new Error(
      `El estado comprimido supera el límite de ${maxBytes} bytes. Exporta la vista como Markdown ODKN.`
    );
  }
  return b64url;
}

const MAX_DECOMPRESSED_SHARE_BYTES = 64 * 1024;

async function readStreamWithLimit(
  readable: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<Uint8Array> {
  const reader = readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`El enlace compartido descomprimido excede el límite seguro de ${maxBytes} bytes.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export async function decodeShareState(encoded: string): Promise<ParsedViewSpec> {
  const b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  if (bin.length > MAX_DECOMPRESSED_SHARE_BYTES) {
    throw new Error("El enlace compartido excede el tamaño máximo permitido.");
  }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  let rawBytes: Uint8Array = bytes;
  if (typeof DecompressionStream !== "undefined") {
    try {
      const ds = new DecompressionStream("deflate-raw");
      const writer = ds.writable.getWriter();
      const writeDone = writer
        .write(bytes)
        .then(() => writer.close())
        .catch(() => {});
      rawBytes = await readStreamWithLimit(ds.readable, MAX_DECOMPRESSED_SHARE_BYTES);
      await writeDone;
    } catch (err) {
      if ((err as Error).message.includes("excede el límite seguro")) {
        throw err;
      }
      rawBytes = bytes;
    }
  }
  const parsed = JSON.parse(new TextDecoder().decode(rawBytes)) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Estructura de enlace compartido inválida.");
  }
  const obj = parsed as Record<string, unknown>;
  const asStr = (val: unknown, fallback = ""): string => (typeof val === "string" ? val : fallback);
  const joinNodeKey = asStr(obj.j);
  const joinOn = asStr(obj.o);
  return {
    title: asStr(obj.t, "Vista compartida") || "Vista compartida",
    description: asStr(obj.d),
    sourceNodeKey: asStr(obj.k),
    joinNodeKey: joinNodeKey || undefined,
    joinOn: joinOn || undefined,
    sql: asStr(obj.q),
    vegaLite: asStr(obj.v),
    geojson: "",
    sourceUrl: asStr(obj.u),
  };
}
