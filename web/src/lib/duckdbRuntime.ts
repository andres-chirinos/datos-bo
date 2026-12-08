import type { PreviewItem } from "../types/catalog";
import { isAllowedPublicL0Url } from "./viewContract";

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncatedPreview: boolean;
  elapsedMs: number;
}

export interface TableSourceSpec {
  tableName: string;
  remoteUrl?: string;
  preview?: PreviewItem | null;
  catalogAllowedUrls: Set<string>;
}

export type VistaErrorKind = "CORS_OR_NETWORK" | "DUCKDB_SQL_ERROR" | "TIMEOUT" | "SECURITY_BLOCKED";

export class VistaQueryError extends Error {
  readonly kind: VistaErrorKind;
  readonly cliFallback: string;

  constructor(kind: VistaErrorKind, message: string, cliFallback = "") {
    super(message);
    this.kind = kind;
    this.cliFallback = cliFallback;
  }
}

interface DuckInstance {
  db: import("@duckdb/duckdb-wasm").AsyncDuckDB;
  worker: Worker;
}

let cachedDuck: Promise<DuckInstance> | null = null;
let duckQueue: Promise<void> = Promise.resolve();
const activeRegisteredTables = new Set<string>();
const activeRegisteredFiles = new Set<string>();

function withDuckLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = duckQueue;
  let release!: () => void;
  duckQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  return prev.then(fn).finally(() => release());
}

async function resetDuck(): Promise<void> {
  activeRegisteredTables.clear();
  activeRegisteredFiles.clear();
  if (!cachedDuck) return;
  const current = cachedDuck;
  cachedDuck = null;
  try {
    const inst = await current;
    await inst.db.terminate();
    inst.worker.terminate();
  } catch {
    // ignore cleanup errors
  }
}

async function getDuckDb(): Promise<DuckInstance> {
  if (cachedDuck) return cachedDuck;
  const initPromise = (async () => {
    const duckdb = await import("@duckdb/duckdb-wasm");
    // Self-hosted single-threaded EH bundle (no SharedArrayBuffer / COOP / COEP required on GitHub Pages)
    const [{ default: wasmUrl }, { default: workerUrl }] = await Promise.all([
      import("@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url"),
      import("@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url"),
    ]);
    const worker = new Worker(workerUrl);
    const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
    const db = new duckdb.AsyncDuckDB(logger, worker);
    await db.instantiate(wasmUrl);
    return { db, worker };
  })();
  cachedDuck = initPromise.catch((err) => {
    if (cachedDuck === initPromise) {
      cachedDuck = null;
    }
    throw err;
  });
  return cachedDuck;
}

function escapeCsvCell(val: string): string {
  if (/[",\n\r]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

function previewToCsv(preview: PreviewItem): string {
  const header = preview.columns.map((c) => escapeCsvCell(c.name)).join(",");
  const lines = preview.rows.map((r) => r.map((cell) => escapeCsvCell(cell ?? "")).join(","));
  return [header, ...lines].join("\n") + "\n";
}

function castExprForLogicalType(colName: string, logicalType: string): string {
  const q = `"${colName.replace(/"/g, '""')}"`;
  const t = logicalType.toLowerCase();
  if (t === "integer" || t === "int" || t === "bigint") return `TRY_CAST(${q} AS BIGINT) AS ${q}`;
  if (t === "number" || t === "float" || t === "double" || t === "decimal" || t === "numeric") {
    return `TRY_CAST(${q} AS DOUBLE) AS ${q}`;
  }
  if (t === "boolean" || t === "bool") return `TRY_CAST(${q} AS BOOLEAN) AS ${q}`;
  return `CAST(${q} AS VARCHAR) AS ${q}`;
}

type SqlTokenKind = "ident" | "quoted_ident" | "string" | "semicolon" | "punct" | "other";

interface SqlToken {
  kind: SqlTokenKind;
  value: string;
  lower: string;
  raw: string;
}

const FORBIDDEN_STATEMENTS = new Set([
  "copy",
  "attach",
  "detach",
  "install",
  "load",
  "pragma",
  "call",
  "export",
  "import",
  "create",
  "drop",
  "alter",
  "insert",
  "update",
  "delete",
  "truncate",
  "vacuum",
  "checkpoint",
  "httpfs",
  "table",
  "describe",
  "summarize",
  "pivot",
  "unpivot",
  "show",
  "set",
  "reset",
  "use",
  "explain",
  "prepare",
  "execute",
  "deallocate",
]);

const FROM_EXPR_FUNCS = new Set(["extract", "trim", "substring", "overlay", "position"]);

const MULTI_CHAR_OPS = [
  "->>",
  "!~*",
  "->",
  "**",
  "//",
  "!~",
  "~*",
  "<=",
  ">=",
  "<>",
  "!=",
  "==",
  "||",
  "::",
  ":=",
  "=>",
  "<<",
  ">>",
];

const FORBIDDEN_FUNCTION_RE =
  /^(read_[a-z0-9_]+|.*_scan|parquet_[a-z0-9_]+|csv_[a-z0-9_]+|json_[a-z0-9_]+|ndjson_[a-z0-9_]+|duckdb_[a-z0-9_]+|pragma_[a-z0-9_]+|iceberg_[a-z0-9_]+|delta_[a-z0-9_]+|excel_[a-z0-9_]+|xlsx_[a-z0-9_]+|sqlite_[a-z0-9_]+|postgres_[a-z0-9_]+|mysql_[a-z0-9_]+|st_read[a-z0-9_]*|sniff_csv|glob|list_files|query|query_table|current_setting|getenv|which_secret|httpfs[a-z0-9_]*)$/;

const SAFE_TABLE_FUNCTIONS = new Set(["unnest", "range", "generate_series"]);

const JOIN_MODIFIERS = new Set([
  "inner",
  "left",
  "right",
  "full",
  "outer",
  "cross",
  "natural",
  "semi",
  "anti",
  "asof",
  "lateral",
  "only",
]);

const END_FROM_CLAUSE_KEYWORDS = new Set([
  "where",
  "group",
  "having",
  "order",
  "limit",
  "offset",
  "union",
  "intersect",
  "except",
  "qualify",
  "window",
  "fetch",
  "for",
]);

function tokenizeSql(sql: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  const n = sql.length;
  let i = 0;

  while (i < n) {
    const ch = sql[i];

    // Whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Line comment --
    if (ch === "-" && sql[i + 1] === "-") {
      i += 2;
      while (i < n && sql[i] !== "\n" && sql[i] !== "\r") i++;
      continue;
    }

    // Nested block comment /* ... */
    if (ch === "/" && sql[i + 1] === "*") {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (sql[i] === "/" && sql[i + 1] === "*") {
          depth++;
          i += 2;
        } else if (sql[i] === "*" && sql[i + 1] === "/") {
          depth--;
          i += 2;
        } else {
          i++;
        }
      }
      if (depth > 0) {
        throw new VistaQueryError("DUCKDB_SQL_ERROR", "Comentario de bloque SQL /* sin cerrar.");
      }
      continue;
    }

    // Dollar-quoted strings ($tag$...$tag$ or $$...$$) are forbidden
    if (ch === "$" && (sql[i + 1] === "$" || /^[a-zA-Z_][a-zA-Z0-9_]*\$/.test(sql.slice(i + 1)))) {
      throw new VistaQueryError(
        "SECURITY_BLOCKED",
        "Por seguridad, las cadenas con delimitador $...$ no están permitidas en consultas del navegador."
      );
    }

    // Single-quoted string literal
    if (ch === "'") {
      const start = i;
      i++;
      let val = "";
      let closed = false;
      while (i < n) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            val += "'";
            i += 2;
          } else {
            i++;
            closed = true;
            break;
          }
        } else {
          val += sql[i++];
        }
      }
      if (!closed) {
        throw new VistaQueryError("DUCKDB_SQL_ERROR", "Cadena SQL sin cerrar.");
      }
      tokens.push({ kind: "string", value: val, lower: val.toLowerCase(), raw: sql.slice(start, i) });
      continue;
    }

    // Double-quoted identifier
    if (ch === '"') {
      const start = i;
      i++;
      let val = "";
      let closed = false;
      while (i < n) {
        if (sql[i] === '"') {
          if (sql[i + 1] === '"') {
            val += '"';
            i += 2;
          } else {
            i++;
            closed = true;
            break;
          }
        } else {
          val += sql[i++];
        }
      }
      if (!closed) {
        throw new VistaQueryError("DUCKDB_SQL_ERROR", "Identificador SQL con comillas dobles sin cerrar.");
      }
      tokens.push({
        kind: "quoted_ident",
        value: val,
        lower: val.toLowerCase(),
        raw: sql.slice(start, i),
      });
      continue;
    }

    if (ch === ";") {
      tokens.push({ kind: "semicolon", value: ";", lower: ";", raw: ";" });
      i++;
      continue;
    }

    if (
      ch === "(" ||
      ch === ")" ||
      ch === "[" ||
      ch === "]" ||
      ch === "{" ||
      ch === "}" ||
      ch === "," ||
      ch === "."
    ) {
      tokens.push({ kind: "punct", value: ch, lower: ch, raw: ch });
      i++;
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      i++;
      while (i < n && /[a-zA-Z0-9_$]/.test(sql[i])) i++;
      const raw = sql.slice(start, i);
      tokens.push({ kind: "ident", value: raw, lower: raw.toLowerCase(), raw });
      continue;
    }

    // Numeric literals (including decimal and scientific notation like 1e-5, 2.5E+3)
    if (/[0-9]/.test(ch)) {
      const rest = sql.slice(i);
      const numMatch = rest.match(/^[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/);
      const raw = numMatch ? numMatch[0] : ch;
      i += raw.length;
      tokens.push({ kind: "other", value: raw, lower: raw.toLowerCase(), raw });
      continue;
    }

    // Multi-character operators (->>, ->, **, //, ::, :=, =>, !=, <=, >=, etc.)
    const multiOp = MULTI_CHAR_OPS.find((op) => sql.startsWith(op, i));
    if (multiOp) {
      i += multiOp.length;
      tokens.push({ kind: "other", value: multiOp, lower: multiOp, raw: multiOp });
      continue;
    }

    i++;
    tokens.push({ kind: "other", value: ch, lower: ch.toLowerCase(), raw: ch });
  }

  return tokens;
}

function collectCteNames(tokens: SqlToken[]): Set<string> {
  const ctes = new Set<string>();

  for (let start = 0; start < tokens.length; start++) {
    if (tokens[start].kind !== "ident" || tokens[start].lower !== "with") continue;
    const prev = tokens[start - 1];
    if (prev?.kind === "punct" && prev.value === ".") continue;

    let i = start + 1;
    if (tokens[i]?.kind === "ident" && tokens[i].lower === "recursive") i++;

    while (i < tokens.length) {
      const nameTok = tokens[i];
      if (!nameTok || (nameTok.kind !== "ident" && nameTok.kind !== "quoted_ident")) break;
      const candidate = nameTok.lower;
      i++;
      // Optional CTE column list: cte(a, b)
      if (tokens[i]?.kind === "punct" && tokens[i].value === "(") {
        let depth = 1;
        i++;
        while (i < tokens.length && depth > 0) {
          if (tokens[i].kind === "punct" && tokens[i].value === "(") depth++;
          else if (tokens[i].kind === "punct" && tokens[i].value === ")") depth--;
          i++;
        }
      }
      if (tokens[i]?.kind !== "ident" || tokens[i].lower !== "as") break;
      i++;
      if (
        tokens[i]?.kind === "ident" &&
        (tokens[i].lower === "materialized" || tokens[i].lower === "not")
      ) {
        i++;
        if (tokens[i]?.kind === "ident" && tokens[i].lower === "materialized") i++;
      }
      if (tokens[i]?.kind === "punct" && tokens[i].value === "(") {
        ctes.add(candidate);
        let depth = 1;
        i++;
        while (i < tokens.length && depth > 0) {
          if (tokens[i].kind === "punct" && tokens[i].value === "(") depth++;
          else if (tokens[i].kind === "punct" && tokens[i].value === ")") depth--;
          i++;
        }
      } else {
        break;
      }
      if (tokens[i]?.kind === "punct" && tokens[i].value === ",") {
        i++;
        continue;
      }
      break;
    }
  }
  return ctes;
}

function isUnsafeTableIdentifier(name: string): boolean {
  return name.includes("://") || name.includes("/") || name.includes("\\") || name.includes(".");
}

export function validateSafeSql(sql: string, allowedTables?: Iterable<string>): string {
  const tokens = tokenizeSql(sql);
  if (tokens.length === 0) {
    throw new VistaQueryError("DUCKDB_SQL_ERROR", "La consulta SQL está vacía.");
  }

  // Allow at most one trailing semicolon; reject any embedded semicolon
  if (tokens[tokens.length - 1].kind === "semicolon") {
    tokens.pop();
  }
  if (tokens.length === 0) {
    throw new VistaQueryError("DUCKDB_SQL_ERROR", "La consulta SQL está vacía.");
  }
  if (tokens.some((t) => t.kind === "semicolon")) {
    throw new VistaQueryError(
      "SECURITY_BLOCKED",
      "Por seguridad, solo se permite una única consulta SELECT/WITH sin puntos y coma internos."
    );
  }

  if (tokens[0].kind !== "ident" || (tokens[0].lower !== "select" && tokens[0].lower !== "with")) {
    throw new VistaQueryError(
      "SECURITY_BLOCKED",
      "Por seguridad, solo se permiten consultas de lectura que comiencen con SELECT o WITH."
    );
  }

  // Verify balanced (), [], {} delimiters
  const delimStack: string[] = [];
  const matchingClose: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
  for (const t of tokens) {
    if (t.kind === "punct" && (t.value === "(" || t.value === "[" || t.value === "{")) {
      delimStack.push(matchingClose[t.value]);
    } else if (t.kind === "punct" && (t.value === ")" || t.value === "]" || t.value === "}")) {
      const expected = delimStack.pop();
      if (expected !== t.value) {
        throw new VistaQueryError("DUCKDB_SQL_ERROR", "Delimitadores desbalanceados en la consulta SQL.");
      }
    }
  }
  if (delimStack.length !== 0) {
    throw new VistaQueryError("DUCKDB_SQL_ERROR", "Delimitadores desbalanceados en la consulta SQL.");
  }

  const cteNames = collectCteNames(tokens);
  const allowedSet = allowedTables
    ? new Set(Array.from(allowedTables, (s) => s.toLowerCase()))
    : null;

  // Validate statements, function calls, and FROM/JOIN/comma-join table references
  const fromClauseStack: boolean[] = [false];
  const parenKindStack: Array<"normal" | "from_expr_func"> = ["normal"];
  let expectTableSource = false;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const prev = tokens[i - 1];
    const next = tokens[i + 1];
    const isMemberAccess = prev?.kind === "punct" && prev.value === ".";

    if (tok.kind === "punct" && (tok.value === "(" || tok.value === "[" || tok.value === "{")) {
      fromClauseStack.push(false);
      const isFromExprFunc =
        tok.value === "(" && prev?.kind === "ident" && FROM_EXPR_FUNCS.has(prev.lower);
      parenKindStack.push(isFromExprFunc ? "from_expr_func" : "normal");
      expectTableSource = false;
      continue;
    }
    if (tok.kind === "punct" && (tok.value === ")" || tok.value === "]" || tok.value === "}")) {
      fromClauseStack.pop();
      parenKindStack.pop();
      expectTableSource = false;
      continue;
    }

    // Block forbidden DDL/DML/system statements (unless accessed as a struct/column member after '.')
    if (tok.kind === "ident" && !isMemberAccess && FORBIDDEN_STATEMENTS.has(tok.lower)) {
      throw new VistaQueryError(
        "SECURITY_BLOCKED",
        `Por seguridad, la instrucción '${tok.raw}' no está permitida en el navegador.`
      );
    }

    // Block forbidden DuckDB file/metadata/exec functions (e.g. parquet_scan, read_*, query, duckdb_*)
    if (
      (tok.kind === "ident" || tok.kind === "quoted_ident") &&
      next?.kind === "punct" &&
      next.value === "(" &&
      FORBIDDEN_FUNCTION_RE.test(tok.lower)
    ) {
      throw new VistaQueryError(
        "SECURITY_BLOCKED",
        `Por seguridad, la función '${tok.raw}()' está bloqueada en el sandbox del navegador.`
      );
    }

    const inFrom = fromClauseStack[fromClauseStack.length - 1] === true;
    const inFromExprFunc = parenKindStack[parenKindStack.length - 1] === "from_expr_func";

    if (expectTableSource) {
      if (tok.kind === "ident" && JOIN_MODIFIERS.has(tok.lower)) {
        continue;
      }
      if (tok.kind === "string") {
        throw new VistaQueryError(
          "SECURITY_BLOCKED",
          "Por seguridad, no se permiten replacement scans con rutas o URLs entre comillas en FROM/JOIN."
        );
      }
      if (tok.kind === "ident" || tok.kind === "quoted_ident") {
        if (next?.kind === "punct" && next.value === "(") {
          if (!SAFE_TABLE_FUNCTIONS.has(tok.lower)) {
            throw new VistaQueryError(
              "SECURITY_BLOCKED",
              `Por seguridad, la función de tabla '${tok.raw}()' no está permitida en FROM/JOIN.`
            );
          }
          expectTableSource = false;
          continue;
        }
        if (isUnsafeTableIdentifier(tok.value)) {
          throw new VistaQueryError(
            "SECURITY_BLOCKED",
            `Por seguridad, no se permiten rutas o URLs como identificador de tabla (${tok.raw}).`
          );
        }
        if (allowedSet && !allowedSet.has(tok.lower) && !cteNames.has(tok.lower)) {
          throw new VistaQueryError(
            "SECURITY_BLOCKED",
            `Tabla no registrada en el catálogo de esta vista: '${tok.value}'.`
          );
        }
        expectTableSource = false;
        continue;
      }
      expectTableSource = false;
    }

    if (tok.kind === "ident" && !isMemberAccess) {
      if (tok.lower === "from") {
        if (!inFromExprFunc) {
          fromClauseStack[fromClauseStack.length - 1] = true;
          expectTableSource = true;
        }
      } else if (tok.lower === "join") {
        expectTableSource = true;
      } else if (inFrom && END_FROM_CLAUSE_KEYWORDS.has(tok.lower)) {
        fromClauseStack[fromClauseStack.length - 1] = false;
      }
    } else if (tok.kind === "punct" && tok.value === "," && inFrom) {
      // Comma-join inside FROM clause: FROM a, b (blocks FROM a, 'https://...')
      expectTableSource = true;
    }
  }

  // Reconstruct clean comment-free SQL while preserving exact string literals
  return tokens.map((t) => t.raw).join(" ");
}

function cliFallbackForUrl(remoteUrl?: string): string {
  if (!remoteUrl) return "";
  try {
    const pathname = new URL(remoteUrl).pathname.toLowerCase();
    if (pathname.endsWith(".parquet")) {
      return `duckdb -c "SELECT * FROM read_parquet('${remoteUrl}') LIMIT 25;"`;
    }
  } catch {
    // fall through to csv fallback
  }
  return `duckdb -c "SELECT * FROM read_csv_auto('${remoteUrl}') LIMIT 25;"`;
}

interface ResolvedTable {
  safeTable: string;
  format: "csv" | "parquet";
  csvText?: string;
  parquetBytes?: Uint8Array;
  usedPreview: boolean;
  truncatedPreview: boolean;
  preview?: PreviewItem | null;
}

async function resolveTableData(
  spec: TableSourceSpec,
  maxRemoteBytes: number
): Promise<ResolvedTable> {
  const safeTable = spec.tableName.replace(/[^a-zA-Z0-9_]/g, "_") || "dataset";
  const cliFallback = cliFallbackForUrl(spec.remoteUrl);

  if (spec.remoteUrl) {
    if (!isAllowedPublicL0Url(spec.remoteUrl, spec.catalogAllowedUrls)) {
      throw new VistaQueryError(
        "SECURITY_BLOCKED",
        `URL bloqueada por política de sandbox: solo se permiten distribuciones L0 HTTPS declaradas en el catálogo (${spec.remoteUrl}).`,
        cliFallback
      );
    }
    const pathname = new URL(spec.remoteUrl).pathname.toLowerCase();
    if (pathname.endsWith(".zip")) {
      if (spec.preview) {
        return {
          safeTable,
          format: "csv",
          csvText: previewToCsv(spec.preview),
          usedPreview: true,
          truncatedPreview: spec.preview.truncated,
          preview: spec.preview,
        };
      }
      throw new VistaQueryError(
        "CORS_OR_NETWORK",
        `Archivo .zip remoto no soportado directamente en navegador para '${safeTable}'.`,
        cliFallback
      );
    }

    try {
      const resp = await fetch(spec.remoteUrl, { credentials: "omit", mode: "cors" });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
      }
      const cl = Number(resp.headers.get("content-length") || "0");
      if (cl > maxRemoteBytes) {
        throw new Error(
          `El archivo remoto (${Math.round(cl / 1048576)} MB) excede el límite seguro del navegador (${Math.round(maxRemoteBytes / 1048576)} MB).`
        );
      }
      const buf = await resp.arrayBuffer();
      if (buf.byteLength > maxRemoteBytes) {
        throw new Error(
          `El archivo remoto supera el límite de ${Math.round(maxRemoteBytes / 1048576)} MB en navegador.`
        );
      }

      const bytes = new Uint8Array(buf);
      const ctype = (resp.headers.get("content-type") || "").toLowerCase();
      const isZipMagic =
        bytes.length >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        bytes[2] === 0x03 &&
        bytes[3] === 0x04;
      if (ctype.includes("zip") || isZipMagic) {
        throw new Error("El origen devolvió un archivo ZIP en lugar de datos tabulares.");
      }

      const isParquetMagic =
        bytes.length >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x41 &&
        bytes[2] === 0x52 &&
        bytes[3] === 0x31;
      if (pathname.endsWith(".parquet") || ctype.includes("parquet") || isParquetMagic) {
        return {
          safeTable,
          format: "parquet",
          parquetBytes: bytes,
          usedPreview: false,
          truncatedPreview: false,
          preview: spec.preview,
        };
      }

      const head = new TextDecoder("utf-8").decode(bytes.slice(0, 512)).trimStart().toLowerCase();
      if (ctype.includes("text/html") || head.startsWith("<!doctype html") || head.startsWith("<html")) {
        throw new Error("El origen devolvió HTML en lugar de CSV tabular.");
      }
      return {
        safeTable,
        format: "csv",
        csvText: new TextDecoder("utf-8").decode(bytes),
        usedPreview: false,
        truncatedPreview: false,
        preview: spec.preview,
      };
    } catch (err) {
      if (spec.preview) {
        return {
          safeTable,
          format: "csv",
          csvText: previewToCsv(spec.preview),
          usedPreview: true,
          truncatedPreview: spec.preview.truncated,
          preview: spec.preview,
        };
      }
      throw new VistaQueryError(
        "CORS_OR_NETWORK",
        `No se pudo descargar el recurso remoto para '${safeTable}' (${(err as Error).message}). Es probable que el servidor no habilite CORS.`,
        cliFallback
      );
    }
  }

  if (spec.preview) {
    return {
      safeTable,
      format: "csv",
      csvText: previewToCsv(spec.preview),
      usedPreview: true,
      truncatedPreview: spec.preview.truncated,
      preview: spec.preview,
    };
  }

  throw new VistaQueryError(
    "DUCKDB_SQL_ERROR",
    `No hay una distribución CSV/Parquet L0 ni muestra local disponible para '${safeTable}'.`
  );
}

async function cleanupDuckArtifacts(
  db: import("@duckdb/duckdb-wasm").AsyncDuckDB,
  conn: import("@duckdb/duckdb-wasm").AsyncDuckDBConnection,
  tables: Iterable<string>,
  files: Iterable<string>
): Promise<void> {
  await conn.query('DROP VIEW IF EXISTS "dataset";').catch(() => {});
  for (const tbl of tables) {
    await conn.query(`DROP TABLE IF EXISTS "${tbl}";`).catch(() => {});
  }
  for (const f of files) {
    await db.dropFile(f).catch(() => {});
  }
}

export async function runSandboxedQuery(opts: {
  sql: string;
  tableName?: string;
  remoteUrl?: string;
  preview?: PreviewItem | null;
  catalogAllowedUrls?: Set<string>;
  tables?: TableSourceSpec[];
  maxRemoteBytes: number;
  timeoutMs: number;
  maxRows: number;
}): Promise<QueryResult> {
  const started = performance.now();
  const tableSpecs: TableSourceSpec[] =
    opts.tables && opts.tables.length > 0
      ? opts.tables
      : [
          {
            tableName: opts.tableName || "dataset",
            remoteUrl: opts.remoteUrl,
            preview: opts.preview,
            catalogAllowedUrls: opts.catalogAllowedUrls || new Set<string>(),
          },
        ];

  const expectedTableNames = new Set<string>(["dataset"]);
  for (const s of tableSpecs) {
    expectedTableNames.add(s.tableName.replace(/[^a-zA-Z0-9_]/g, "_") || "dataset");
  }

  // Validate SQL against registered table allowlist before fetching or executing
  const cleanSql = validateSafeSql(opts.sql, expectedTableNames);

  const firstRemote = tableSpecs.find((t) => t.remoteUrl)?.remoteUrl;
  const cliFallback = cliFallbackForUrl(firstRemote);

  const resolvedTables = await Promise.all(
    tableSpecs.map((spec) => resolveTableData(spec, opts.maxRemoteBytes))
  );

  // Guard against colliding sanitized table names in multi-table queries
  const seenTableNames = new Set<string>();
  for (const tbl of resolvedTables) {
    if (seenTableNames.has(tbl.safeTable)) {
      throw new VistaQueryError(
        "DUCKDB_SQL_ERROR",
        `Nombre de tabla duplicado en la consulta multi-tabla: '${tbl.safeTable}'.`
      );
    }
    seenTableNames.add(tbl.safeTable);
  }

  const anyTruncatedPreview = resolvedTables.some((t) => t.truncatedPreview);

  return withDuckLock(async () => {
    const { db } = await getDuckDb();
    const conn = await db.connect();

    const currentTables: string[] = [];
    const currentFiles: string[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      await cleanupDuckArtifacts(db, conn, activeRegisteredTables, activeRegisteredFiles);
      activeRegisteredTables.clear();
      activeRegisteredFiles.clear();

      for (const tbl of resolvedTables) {
        if (tbl.format === "parquet" && tbl.parquetBytes) {
          const fileName = `${tbl.safeTable}.parquet`;
          await db.registerFileBuffer(fileName, tbl.parquetBytes);
          currentFiles.push(fileName);
          activeRegisteredFiles.add(fileName);
        } else {
          const fileName = `${tbl.safeTable}.csv`;
          await db.registerFileText(fileName, tbl.csvText || "");
          currentFiles.push(fileName);
          activeRegisteredFiles.add(fileName);
        }
      }

      const execPromise = (async () => {
        for (const tbl of resolvedTables) {
          currentTables.push(tbl.safeTable);
          activeRegisteredTables.add(tbl.safeTable);

          if (tbl.format === "parquet") {
            const fileName = `${tbl.safeTable}.parquet`;
            await conn.query(
              `CREATE OR REPLACE TABLE "${tbl.safeTable}" AS SELECT * FROM read_parquet('${fileName}');`
            );
          } else {
            const fileName = `${tbl.safeTable}.csv`;
            if (tbl.preview && tbl.usedPreview) {
              const casts = tbl.preview.columns
                .map((c) => castExprForLogicalType(c.name, c.logical_type))
                .join(", ");
              await conn.query(
                `CREATE OR REPLACE TABLE "${tbl.safeTable}" AS SELECT ${casts} FROM read_csv_auto('${fileName}', header=true);`
              );
            } else {
              await conn.query(
                `CREATE OR REPLACE TABLE "${tbl.safeTable}" AS SELECT * FROM read_csv_auto('${fileName}', header=true);`
              );
            }
          }
        }

        // Drop virtual files BEFORE running user SQL so no virtual file remains accessible
        for (const f of currentFiles) {
          await db.dropFile(f).catch(() => {});
          activeRegisteredFiles.delete(f);
        }
        currentFiles.length = 0;

        // Register friendly alias "dataset" pointing to primary (first) table when it differs
        const primaryTable = resolvedTables[0]?.safeTable;
        if (primaryTable && primaryTable !== "dataset" && !seenTableNames.has("dataset")) {
          await conn.query(`CREATE OR REPLACE VIEW "dataset" AS SELECT * FROM "${primaryTable}";`);
        }

        const wrapped = `SELECT * FROM (${cleanSql}) AS _vista_res LIMIT ${opts.maxRows};`;
        const arrow = await conn.query(wrapped);

        // Disambiguate duplicate column names (common in JOIN SELECT a.*, b.*)
        const seenCounts = new Map<string, number>();
        const columns = arrow.schema.fields.map((f) => {
          const count = (seenCounts.get(f.name) || 0) + 1;
          seenCounts.set(f.name, count);
          return count === 1 ? f.name : `${f.name}_${count}`;
        });

        const numRows = arrow.numRows;
        const colVectors = columns.map((_c, idx) => arrow.getChildAt(idx));
        const rows: Record<string, unknown>[] = [];
        for (let r = 0; r < numRows; r++) {
          const obj: Record<string, unknown> = {};
          for (let c = 0; c < columns.length; c++) {
            const v = colVectors[c]?.get(r);
            obj[columns[c]] = typeof v === "bigint" ? Number(v) : v;
          }
          rows.push(obj);
        }

        return {
          columns,
          rows,
          rowCount: rows.length,
          truncatedPreview: anyTruncatedPreview,
          elapsedMs: Math.round(performance.now() - started),
        };
      })();

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          void resetDuck();
          reject(
            new VistaQueryError(
              "TIMEOUT",
              `La consulta excedió el límite de ${Math.round(opts.timeoutMs / 1000)}s y fue cancelada para proteger el navegador.`,
              cliFallback
            )
          );
        }, opts.timeoutMs);
      });

      return await Promise.race([execPromise, timeoutPromise]);
    } catch (err) {
      if (err instanceof VistaQueryError) throw err;
      throw new VistaQueryError("DUCKDB_SQL_ERROR", (err as Error).message, cliFallback);
    } finally {
      if (timer) clearTimeout(timer);
      await cleanupDuckArtifacts(db, conn, currentTables, currentFiles).catch(() => {});
      for (const t of currentTables) activeRegisteredTables.delete(t);
      for (const f of currentFiles) activeRegisteredFiles.delete(f);
      await conn.close().catch(() => {});
    }
  });
}
