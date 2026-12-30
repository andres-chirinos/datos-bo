import type { DistributionEntry } from "../types/catalog";
import { describeEntityTypeEs, scrubLayer1TextEs } from "./humanLabels";

export type CitationResourceKind = "bundle" | "view" | "concept";

export interface CitationInput {
  kind: CitationResourceKind;
  title: string;
  canonicalPath: string;
  bundleSlug: string;
  bundleTitle: string;
  nodeKey?: string;
  okfType?: string;
  authors?: string[];
  year?: number | string;
  catalogUrl?: string;
  doiUrl?: string;
  sourceDoi?: string | null;
  commitSha?: string | null;
  sha256?: string | null;
  license?: string | null;
  docPackPath?: string | null;
  distributions?: DistributionEntry[];
  isRestricted?: boolean;
  primaryDatasetNodeKey?: string | null;
}

export interface GeneratedCitations {
  canonicalUrl: string;
  doi: string;
  doiUrl: string;
  commitSha: string | null;
  sha256: string | null;
  fixityLabel: string;
  apaEs: string;
  bibtex: string;
  cslJson: string;
  pythonSnippet: string;
  rSnippet: string;
}

const DEFAULT_CANONICAL_CATALOG_URL = "https://www.andreschirinos.com/datos-bo";
const DEFAULT_ZENODO_DOI = "10.5281/zenodo.22986311";

export function normalizeCanonicalCatalogUrl(rawUrl?: string | null): string {
  const base = (rawUrl || DEFAULT_CANONICAL_CATALOG_URL)
    .replace(/[\r\n\t]+/g, "")
    .trim();
  return base
    .replace(/^https?:\/\/andreschirinos\.com(?=\/|$)/i, "https://www.andreschirinos.com")
    .replace(/\/+$/, "");
}

function extractBareDoi(rawDoi?: string | null): string {
  const text = (rawDoi || "").trim();
  const m = text.match(/10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i);
  return m ? m[0].replace(/[.,;]+$/, "") : DEFAULT_ZENODO_DOI;
}

/**
 * Sanitizes text for BibTeX field values so that `{` and `}` inside raw strings
 * are converted to `(` and `)`, guaranteeing `braceDepth === 0` across both
 * LaTeX-aware and character-by-character BibTeX brace validators.
 */
function sanitizeBibtexText(raw: string): string {
  return String(raw || "")
    .replace(/\\/g, "/")
    .replace(/\{/g, "(")
    .replace(/\}/g, ")")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeCodeStringLiteral(raw: string): string {
  return String(raw || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .trim();
}

function isHexFixity(raw: string | null | undefined, minLen = 7): string | null {
  const clean = (raw || "").trim().toLowerCase();
  if (new RegExp(`^[0-9a-f]{${minLen},64}$`).test(clean)) {
    return clean;
  }
  return null;
}

export function buildCitations(input: CitationInput): GeneratedCitations {
  const catalogBase = normalizeCanonicalCatalogUrl(input.catalogUrl);
  const relPath = (input.canonicalPath || "/")
    .trim()
    .replace(/^#/, "")
    .replace(/\.md$/i, "");
  const normalizedPath = relPath.startsWith("/") ? relPath : `/${relPath}`;
  const canonicalUrl = `${catalogBase}${normalizedPath === "/" ? "" : normalizedPath}`;

  const doi = extractBareDoi(input.sourceDoi || input.doiUrl);
  const doiUrl = `https://doi.org/${doi}`;

  const parsedYear = Number(String(input.year || "").slice(0, 4));
  const year =
    Number.isFinite(parsedYear) && parsedYear >= 1900 && parsedYear <= 2200
      ? parsedYear
      : 2026;

  const cleanBundleTitle =
    scrubLayer1TextEs(input.bundleTitle) ||
    scrubLayer1TextEs(input.bundleSlug) ||
    input.bundleSlug;
  const cleanTitle =
    scrubLayer1TextEs(input.title) || cleanBundleTitle || input.bundleSlug;

  const rawAuthors = (input.authors || [])
    .map((a) => scrubLayer1TextEs(a).trim())
    .filter(Boolean);
  const authorList =
    rawAuthors.length > 0
      ? Array.from(new Set(rawAuthors))
      : ["Datos Bolivia"];

  const commitSha = isHexFixity(input.commitSha, 7);
  const distSha256 =
    isHexFixity(input.sha256, 12) ||
    isHexFixity(input.distributions?.find((d) => isHexFixity(d.sha256, 12))?.sha256, 12);

  const fixityParts: string[] = [];
  if (commitSha) fixityParts.push(`commit ${commitSha.slice(0, 12)}`);
  if (distSha256) fixityParts.push(`SHA-256 ${distSha256.slice(0, 16)}`);
  const fixityLabel =
    fixityParts.length > 0
      ? fixityParts.join(" · ")
      : "Compilación estática verificada";

  const resourceTypeEs =
    input.kind === "bundle"
      ? "Paquete de datos abiertos"
      : input.kind === "view"
        ? "Gráfica y serie precalculada"
        : describeEntityTypeEs(input.okfType || "Concept");

  const bracketDescriptor =
    fixityParts.length > 0
      ? `[${resourceTypeEs}; ${fixityParts.join(", ")}]`
      : `[${resourceTypeEs}]`;

  const authorsApa = authorList.join(", ");
  const containerApa =
    input.kind === "bundle" ? "" : `En ${cleanBundleTitle}. `;
  const apaEs = `${authorsApa}. (${year}). ${cleanTitle} ${bracketDescriptor}. ${containerApa}Datos Bolivia. ${doiUrl}. Recuperado de ${canonicalUrl}`;

  const keySeed = (input.nodeKey || input.bundleSlug || "recurso")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
  const citationKey = `datos_bo_${keySeed || "recurso"}_${year}`;

  const bibType =
    input.kind === "bundle" || input.okfType === "Dataset" ? "dataset" : "misc";
  const bibAuthors = authorList.map(sanitizeBibtexText).join(" and ");
  const bibNoteParts = [
    `Paquete: ${sanitizeBibtexText(input.bundleSlug)}`,
    input.nodeKey ? `Recurso: ${sanitizeBibtexText(input.nodeKey)}` : null,
    commitSha ? `Commit SHA: ${commitSha}` : null,
    distSha256 ? `SHA-256: ${distSha256}` : null,
    input.license ? `Licencia: ${sanitizeBibtexText(input.license)}` : null,
  ].filter(Boolean);

  const bibtex = [
    `@${bibType}{${citationKey},`,
    `  author = {${bibAuthors}},`,
    `  title = {{${sanitizeBibtexText(cleanTitle)}}},`,
    `  year = {${year}},`,
    `  publisher = {Datos Bolivia},`,
    `  doi = {${sanitizeBibtexText(doi)}},`,
    `  url = {${sanitizeBibtexText(canonicalUrl)}},`,
    `  note = {${bibNoteParts.join("; ")}}`,
    `}`,
  ].join("\n");

  const cslObject: Record<string, unknown> = {
    id: citationKey,
    type: input.kind === "bundle" || input.okfType === "Dataset" ? "dataset" : "webpage",
    title: cleanTitle,
    "container-title":
      input.kind === "bundle"
        ? "Datos Bolivia"
        : `${cleanBundleTitle} — Datos Bolivia`,
    publisher: "Datos Bolivia",
    language: "es",
    author: authorList.map((literal) => ({ literal })),
    issued: { "date-parts": [[year]] },
    DOI: doi,
    URL: canonicalUrl,
    ...(commitSha ? { version: commitSha } : {}),
    ...(input.license ? { rights: input.license } : {}),
    note: [
      `Paquete: ${input.bundleSlug}`,
      input.nodeKey ? `Identificador: ${input.nodeKey}` : null,
      commitSha ? `Commit SHA: ${commitSha}` : null,
      distSha256 ? `SHA-256: ${distSha256}` : null,
    ]
      .filter(Boolean)
      .join(" | "),
  };
  const cslJson = JSON.stringify(cslObject, null, 2);

  const safeCatalogBase = sanitizeCodeStringLiteral(catalogBase);
  const safeBundle = sanitizeCodeStringLiteral(input.bundleSlug);
  const safeNodeKey = sanitizeCodeStringLiteral(
    input.nodeKey || `${input.bundleSlug}:dataset`
  );

  let pythonSnippet: string;
  let rSnippet: string;

  if (input.kind === "bundle") {
    const primaryDs = input.primaryDatasetNodeKey
      ? sanitizeCodeStringLiteral(input.primaryDatasetNodeKey)
      : `${safeBundle}:dataset`;
    pythonSnippet = [
      `import datos_bo as db`,
      ``,
      `# Listar recursos verificados del paquete "${safeBundle}"`,
      `nodos = db.nodes(bundle_slug="${safeBundle}")`,
      `print(f"{len(nodos)} recursos en", "${safeBundle}")`,
      `# Cargar conjunto de datos del paquete como DataFrame:`,
      `df = db.load("${primaryDs}", as_df=True)`,
      `print(df.head())`,
    ].join("\n");

    rSnippet = [
      `library(jsonlite)`,
      ``,
      `# Consultar recursos compilados del paquete "${safeBundle}"`,
      `nodos <- stream_in(url("${safeCatalogBase}/tables/catalog_nodes.ndjson"), verbose = FALSE)`,
      `paquete <- subset(nodos, bundle_slug == "${safeBundle}")`,
      `head(paquete[, c("node_key", "title", "okf_type")])`,
    ].join("\n");
  } else if (input.kind === "view") {
    pythonSnippet = [
      `import json`,
      `import urllib.request`,
      `import pandas as pd`,
      `import datos_bo as db`,
      ``,
      `# Cargar metadatos y serie precalculada completa de "${safeNodeKey}"`,
      `ficha = db.get("${safeNodeKey}")`,
      `pack_url = "${safeCatalogBase}/packs/views-${safeBundle}.json"`,
      `with urllib.request.urlopen(pack_url) as resp:`,
      `    pack = json.loads(resp.read().decode("utf-8"))`,
      `df = pd.DataFrame(pack["${safeNodeKey}"]["rows"])`,
      `print(ficha["title"], len(df))`,
    ].join("\n");

    rSnippet = [
      `library(jsonlite)`,
      ``,
      `# Cargar serie precalculada completa de "${safeNodeKey}"`,
      `pack <- fromJSON("${safeCatalogBase}/packs/views-${safeBundle}.json", simplifyVector = TRUE)`,
      `df <- as.data.frame(pack[["${safeNodeKey}"]]$rows)`,
      `head(df)`,
    ].join("\n");
  } else {
    const directCsvDist = (input.distributions || []).find(
      (d) =>
        typeof d.ref === "string" &&
        d.ref.startsWith("https://") &&
        (d.ref.toLowerCase().endsWith(".csv") ||
          (d.media_type || "").toLowerCase().includes("csv"))
    );
    const isTabularLoadable =
      !input.isRestricted &&
      (input.okfType === "Dataset" ||
        input.okfType === "Classification" ||
        Boolean(directCsvDist));

    if (isTabularLoadable) {
      pythonSnippet = [
        `import datos_bo as db`,
        ``,
        `# Cargar datos verificados de "${safeNodeKey}"`,
        `df = db.load("${safeNodeKey}", as_df=True)`,
        `print(df.head())`,
      ].join("\n");
    } else {
      pythonSnippet = [
        `import datos_bo as db`,
        ``,
        `# Consultar ficha verificada de "${safeNodeKey}"`,
        `ficha = db.get("${safeNodeKey}")`,
        `print(ficha["title"], ficha.get("distributions", []))`,
      ].join("\n");
    }

    if (directCsvDist?.ref && !input.isRestricted) {
      const safeCsvUrl = sanitizeCodeStringLiteral(directCsvDist.ref);
      rSnippet = [
        `# Cargar distribución CSV de "${safeNodeKey}" (paquete "${safeBundle}")`,
        `df <- read.csv("${safeCsvUrl}", encoding = "UTF-8")`,
        `head(df)`,
      ].join("\n");
    } else {
      const packPath = sanitizeCodeStringLiteral(
        (input.docPackPath || `packs/docs-${input.bundleSlug}-000.json`).replace(
          /^\/+/,
          ""
        )
      );
      rSnippet = [
        `library(jsonlite)`,
        ``,
        `# Consultar ficha compilada de "${safeNodeKey}"`,
        `pack <- fromJSON("${safeCatalogBase}/${packPath}")`,
        `ficha <- pack$items[["${safeNodeKey}"]]`,
        `str(ficha$wiki_meta)`,
      ].join("\n");
    }
  }

  return {
    canonicalUrl,
    doi,
    doiUrl,
    commitSha,
    sha256: distSha256,
    fixityLabel,
    apaEs,
    bibtex,
    cslJson,
    pythonSnippet,
    rSnippet,
  };
}
