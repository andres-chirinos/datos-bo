import { cleanGitHubRepoUrl, normalizeDashboardUrl } from "../components/DashboardCard";
import { publicDiscoveryUrl } from "./catalogClient";
import { describeEntityTypePluralEs, scrubLayer1TextEs } from "./humanLabels";
import {
  buildBundlePath,
  buildCanonicalNodePath,
  encodeRouteSegments,
  safeDecodeURIComponent,
} from "./routing";
import { foldSpanish } from "./searchEngine";
import { isSafeHttpsUrl } from "./urlSafety";
import type {
  BundleSummaryRow,
  CatalogNodeRow,
  DistributionEntry,
  FederationStatus,
  WikiSourceRef,
} from "../types/catalog";

export const CANONICAL_ROLE_GROUP_ORDER: readonly string[] = [
  "Dataset",
  "View",
  "Concept",
  "Classification",
  "Crosswalk",
  "Variable",
  "Attested Computation",
  "Metric",
  "Rule",
  "Service",
];

const ROLE_HEADING_MAP_ES: Record<string, string> = {
  Dataset: "Conjuntos de datos",
  Concept: "Conceptos",
  Variable: "Variables",
  Classification: "Clasificaciones",
  Crosswalk: "Pasarelas de equivalencia",
  View: "Gráficas precalculadas",
  "Attested Computation": "Cómputos",
  Rule: "Reglas",
  Metric: "Métricas",
  Service: "Servicios",
};

const FOLDER_TO_ROLE_KEY: Record<string, string> = {
  dataset: "Dataset",
  datasets: "Dataset",
  resources: "Dataset",
  datos: "Dataset",
  tables: "Dataset",
  data: "Dataset",
  concept: "Concept",
  concepts: "Concept",
  sectors: "Concept",
  variable: "Variable",
  variables: "Variable",
  classification: "Classification",
  classifications: "Classification",
  references: "Classification",
  referencias: "Classification",
  crosswalk: "Crosswalk",
  crosswalks: "Crosswalk",
  view: "View",
  views: "View",
  computation: "Attested Computation",
  computations: "Attested Computation",
  pipeline: "Attested Computation",
  pipelines: "Attested Computation",
  rule: "Rule",
  rules: "Rule",
  policy: "Rule",
  policies: "Rule",
  metric: "Metric",
  metrics: "Metric",
  service: "Service",
  services: "Service",
  api: "Service",
};

const NON_MARKDOWN_EXT_RE =
  /\.(?:csv|tsv|parquet|json|ndjson|geojson|topojson|yaml|yml|py|sql|r|sh|txt|html|htm|pdf|zip|gz|png|jpg|jpeg|webp|svg|woff2|wasm)$/i;

const GENERIC_MULTI_H1_SECTION_RE =
  /^(?:Uso\s+Anal[ií]tico|Joins|Conceptos\s+Relacionados(?:\s*\([^)]*\))?|Citations|Referencias|Fuentes|Notas|Descripci[oó]n)\s*$/i;

export function bundleRoleHeadingEs(roleKey: string): string {
  const clean = typeof roleKey === "string" ? roleKey.trim() : "";
  if (clean && Object.hasOwn(ROLE_HEADING_MAP_ES, clean)) {
    return ROLE_HEADING_MAP_ES[clean];
  }
  return describeEntityTypePluralEs(clean || "Concept");
}

export function bundleRoleAnchorId(roleKey: string): string {
  const clean = typeof roleKey === "string" ? roleKey.trim() : "";
  const slug = (clean || "Concept")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `grupo-${slug || "Concept"}`;
}

/**
 * Strips leading YAML frontmatter (`--- ... ---`) without touching horizontal rules in body prose.
 */
export function stripYamlFrontmatter(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = String(raw).replace(/^\uFEFF/, "");
  const match = cleaned.match(/^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!match) return cleaned;
  return cleaned.slice(match[0].length);
}

/**
 * Scrubs Layer-1 technical jargon from inline rendered text nodes while preserving
 * single leading/trailing spaces around inline elements (`<a>`, `<strong>`, `<code>`, `<em>`).
 */
export function scrubLayer1PreservingEdgesEs(text: string | null | undefined): string {
  if (text === null || text === undefined) return "";
  const raw = String(text);
  if (!raw) return "";
  if (raw.trim() === "") {
    return raw.includes("\n") ? "\n" : " ";
  }
  const hasLeadingSpace = /^\s/.test(raw);
  const hasTrailingSpace = /\s$/.test(raw);

  // Pre-scrub multi-segment x-odkn keys and unbracketed raw Bolivia bbox coordinates
  const preCleaned = raw
    .replace(/\bx-odkn(?:\.[a-z0-9_.-]+)*\b/gi, "metadatos editoriales")
    .replace(
      /\[\s*-6[0-9]\.\d+\s*,\s*-(?:9|1[0-9]|2[0-3])\.\d+(?:\s*,\s*-\d{1,2}\.\d+\s*,\s*-\d{1,2}\.\d+)?\s*\]/g,
      "cobertura territorial de Bolivia"
    )
    .replace(
      /-6[0-9]\.\d+\s*,\s*-(?:9|1[0-9]|2[0-3])\.\d+(?:\s*,\s*-5[0-9]\.\d+\s*,\s*-(?:9|1[0-9]|2[0-3])\.\d+)?/g,
      "cobertura territorial de Bolivia"
    )
    .replace(/\bL[0-3]\s*[–-]\s*L[0-3]\b/g, "niveles de acceso");

  const scrubbed = scrubLayer1TextEs(preCleaned);
  if (!scrubbed) return hasLeadingSpace || hasTrailingSpace ? " " : "";
  return `${hasLeadingSpace ? " " : ""}${scrubbed}${hasTrailingSpace ? " " : ""}`;
}

export function stripMarkdownInlineSyntax(raw: string): string {
  return raw
    .replace(/\[\^([^\]]+)\]/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/<[^>]+>/g, "")
    .trim();
}

export function slugifyArticleHeadingId(
  text: string,
  seen?: Map<string, number>
): string {
  const folded = foldSpanish(stripMarkdownInlineSyntax(text))
    .replace(/[^a-z0-9\s-]/g, " ")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = folded || "seccion";
  if (!seen) return base;
  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return count === 0 ? base : `${base}-${count + 1}`;
}

export interface ArticleLinkRewriteContext {
  currentBundleSlug: string;
  currentRelativePath?: string | null;
  nodesByKey?: ReadonlyMap<string, CatalogNodeRow>;
  bundleNodes?: readonly CatalogNodeRow[];
  currentBundle?: BundleSummaryRow | null;
  distributions?: readonly DistributionEntry[];
  federation?: FederationStatus | null;
  knownHeadingIds?: ReadonlySet<string>;
}

export interface RewrittenArticleLink {
  href: string;
  isExternal: boolean;
  isAnchor: boolean;
}

export function normalizeExternalHref(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() === "andreschirinos.com") {
      parsed.hostname = "www.andreschirinos.com";
      if (parsed.protocol.toLowerCase() === "http:") {
        parsed.protocol = "https:";
      }
      return parsed.toString();
    }
    return trimmed;
  } catch {
    return raw;
  }
}

export function normalizeUrlDisplayText(raw: string): string {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return normalizeExternalHref(trimmed);
  }
  return trimmed;
}

function resolvePosixRelativePath(baseFileRelPath: string, targetPath: string): string {
  const cleanTarget = targetPath.trim();
  const isFromBundleRoot = cleanTarget.startsWith("/");
  const cleanBase = (baseFileRelPath || "index.md").replace(/^\/+/, "");
  const lastSlash = cleanBase.lastIndexOf("/");
  const baseDir =
    isFromBundleRoot || lastSlash < 0 ? "" : cleanBase.slice(0, lastSlash);

  const combined = baseDir
    ? `${baseDir}/${cleanTarget.replace(/^\/+/, "")}`
    : cleanTarget.replace(/^\/+/, "");

  const stack: string[] = [];
  for (const rawSeg of combined.split("/")) {
    const seg = safeDecodeURIComponent(rawSeg.trim());
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length > 0) stack.pop();
      continue;
    }
    stack.push(seg);
  }
  return stack.join("/");
}

function normalizeAnchorFragment(
  rawHash: string,
  knownHeadingIds?: ReadonlySet<string>
): string {
  if (!rawHash || !rawHash.startsWith("#")) return "";
  if (rawHash.startsWith("#__wiki-fn-")) return rawHash;
  const rawId = safeDecodeURIComponent(rawHash.slice(1)).trim();
  if (!rawId) return "";
  if (knownHeadingIds?.has(rawId)) return `#${rawId}`;
  const slugged = slugifyArticleHeadingId(rawId);
  if (knownHeadingIds?.has(slugged)) return `#${slugged}`;
  const scrubbedSlug = slugifyArticleHeadingId(scrubLayer1TextEs(rawId));
  if (knownHeadingIds?.has(scrubbedSlug)) return `#${scrubbedSlug}`;
  return `#${slugged || rawId}`;
}

/**
 * Deterministically rewrites relative Markdown links (`concepts/foo.md`, `../datasets/bar.md#sec`,
 * `./baz.md`, `../index.md`, `datasets/index.md`, and relative repo assets like `../data/foo.csv`)
 * to canonical internal `/paquetes/<bundle>/...` router paths or verified external GitHub URLs.
 */
export function rewriteArticleMarkdownHref(
  rawHref: string | null | undefined,
  ctx: ArticleLinkRewriteContext
): RewrittenArticleLink {
  const trimmed = (rawHref || "").trim();
  if (!trimmed) {
    return { href: "#", isExternal: false, isAnchor: true };
  }

  // 1. Pure in-page #anchor links (including internal footnote tokens)
  if (trimmed.startsWith("#")) {
    return {
      href: normalizeAnchorFragment(trimmed, ctx.knownHeadingIds) || "#",
      isExternal: false,
      isAnchor: true,
    };
  }

  // 2. External HTTP(S) / mailto / tel links
  if (/^(?:https?:\/\/|mailto:|tel:)/i.test(trimmed)) {
    const normalized = /^https?:\/\//i.test(trimmed)
      ? normalizeExternalHref(trimmed)
      : trimmed;
    return { href: normalized, isExternal: true, isAnchor: false };
  }

  // 3. Reject dangerous URI schemes
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return { href: "#", isExternal: false, isAnchor: true };
  }

  // 4. Already-canonical internal SPA routes (without .md extension)
  if (
    /^\/(?:paquetes|catalogo|graficas|tableros|laboratorio|documentacion|acerca)(?:\/|\?|#|$)/.test(
      trimmed
    ) &&
    !/\.mdx?(?:$|[?#])/i.test(trimmed)
  ) {
    return { href: trimmed, isExternal: false, isAnchor: false };
  }

  // 5. Split path, ?query, and #hash
  let pathPart = trimmed;
  let hashPart = "";
  let queryPart = "";

  const hashIdx = pathPart.indexOf("#");
  if (hashIdx >= 0) {
    hashPart = pathPart.slice(hashIdx);
    pathPart = pathPart.slice(0, hashIdx);
  }
  const queryIdx = pathPart.indexOf("?");
  if (queryIdx >= 0) {
    queryPart = pathPart.slice(queryIdx);
    pathPart = pathPart.slice(0, queryIdx);
  }

  const normalizedHash = hashPart
    ? `#${safeDecodeURIComponent(hashPart.slice(1))}`
    : "";

  const bundleSlug = ctx.currentBundleSlug;
  if (!bundleSlug) {
    return { href: "/catalogo", isExternal: false, isAnchor: false };
  }

  const resolvedPosix = resolvePosixRelativePath(
    ctx.currentRelativePath || "index.md",
    pathPart
  );
  const lowerResolved = resolvedPosix.toLowerCase();

  // 6. Special root discovery / dashboard files
  if (lowerResolved === "llms.txt" || lowerResolved === "llms-full.txt") {
    return {
      href: publicDiscoveryUrl(lowerResolved),
      isExternal: true,
      isAnchor: false,
    };
  }
  if (lowerResolved === "viz.html" || lowerResolved === "dashboard/index.html") {
    const dashUrl = normalizeDashboardUrl(ctx.currentBundle?.dashboard_url);
    if (dashUrl) {
      return { href: dashUrl, isExternal: true, isAnchor: false };
    }
    return {
      href: buildBundlePath(bundleSlug),
      isExternal: false,
      isAnchor: false,
    };
  }

  // 7. Non-Markdown repository asset files (.csv, .json, .py, .yaml, etc.)
  if (NON_MARKDOWN_EXT_RE.test(resolvedPosix)) {
    const fileName = resolvedPosix.split("/").pop()?.toLowerCase() || "";
    const matchedDist = (ctx.distributions || []).find((d) => {
      if (!d.ref || !isSafeHttpsUrl(d.ref)) return false;
      const refClean = d.ref.split(/[?#]/)[0].toLowerCase();
      return (
        refClean.endsWith(`/${lowerResolved}`) ||
        (fileName.length > 0 && refClean.endsWith(`/${fileName}`))
      );
    });
    if (matchedDist?.ref) {
      return {
        href: normalizeExternalHref(matchedDist.ref) + normalizedHash,
        isExternal: true,
        isAnchor: false,
      };
    }

    const cleanRepo = cleanGitHubRepoUrl(ctx.currentBundle?.repo_url);
    if (cleanRepo) {
      const sha = ctx.currentBundle?.commit_sha || "main";
      let blobUrl: string;
      if (/\/tree\/[^/]+\//i.test(cleanRepo)) {
        blobUrl = `${cleanRepo.replace(/\/tree\/[^/]+\//i, `/blob/${sha}/`)}/${encodeRouteSegments(resolvedPosix)}`;
      } else {
        const extMeta = ctx.federation?.active_external?.find(
          (e) => e.id === bundleSlug
        );
        const subpath = extMeta?.subpath
          ? extMeta.subpath.replace(/^\/+|\/+$/g, "")
          : "";
        const fullRepoRel = subpath ? `${subpath}/${resolvedPosix}` : resolvedPosix;
        blobUrl = `${cleanRepo}/blob/${sha}/${encodeRouteSegments(fullRepoRel)}`;
      }
      return {
        href: blobUrl + normalizedHash,
        isExternal: true,
        isAnchor: false,
      };
    }

    return {
      href: buildBundlePath(bundleSlug),
      isExternal: false,
      isAnchor: false,
    };
  }

  // 8. Markdown / semantic node path resolution
  const noMd = resolvedPosix.replace(/\.mdx?$/i, "").replace(/\/+$/, "");
  const lowerNoMd = noMd.toLowerCase();

  // 8a. Try exact or case-insensitive match against CatalogNodeRow first
  const findMatchingNode = (): CatalogNodeRow | null => {
    if (!noMd) return null;
    const directKey = `${bundleSlug}:${noMd}`;
    const direct = ctx.nodesByKey?.get(directKey);
    if (direct) return direct;

    const candidates =
      ctx.bundleNodes ??
      (ctx.nodesByKey
        ? Array.from(ctx.nodesByKey.values()).filter(
            (n) => n.bundle_slug === bundleSlug
          )
        : []);

    for (const n of candidates) {
      const relNoMd = (n.rel_path || "").replace(/\.mdx?$/i, "").replace(/^\/+|\/+$/g, "");
      const cidNoMd = (n.concept_id || "").replace(/\.mdx?$/i, "").replace(/^\/+|\/+$/g, "");
      if (
        relNoMd.toLowerCase() === lowerNoMd ||
        cidNoMd.toLowerCase() === lowerNoMd
      ) {
        return n;
      }
    }
    return null;
  };

  const matchedNode = findMatchingNode();
  if (matchedNode) {
    return {
      href: buildCanonicalNodePath(matchedNode) + queryPart + normalizedHash,
      isExternal: false,
      isAnchor: false,
    };
  }

  // 8b. Bundle root index / readme / changelog
  if (
    !noMd ||
    lowerNoMd === "index" ||
    lowerNoMd === "readme" ||
    lowerNoMd === "log" ||
    lowerNoMd === "changelog"
  ) {
    return {
      href: buildBundlePath(bundleSlug) + queryPart + normalizedHash,
      isExternal: false,
      isAnchor: false,
    };
  }

  // 8c. Subdirectory role index (e.g. datasets/index.md, classifications/index.md)
  const dirIndexMatch = lowerNoMd.match(/^([^/]+)\/(?:index|readme)$/);
  if (dirIndexMatch) {
    const dirSlug = dirIndexMatch[1];
    const mappedRole = Object.hasOwn(FOLDER_TO_ROLE_KEY, dirSlug)
      ? FOLDER_TO_ROLE_KEY[dirSlug]
      : undefined;
    const fallbackAnchor = mappedRole ? `#${bundleRoleAnchorId(mappedRole)}` : "";
    return {
      href: `${buildBundlePath(bundleSlug)}${queryPart}${normalizedHash || fallbackAnchor}`,
      isExternal: false,
      isAnchor: false,
    };
  }

  // 8d. If we have a populated nodes index for this bundle and the target .md isn't an exported node,
  // check if it maps to a known folder role on the bundle page before risking a 404;
  // when nodesByKey/bundleNodes are NOT supplied (pure path rewriting), construct the canonical hierarchical route.
  const hasKnownBundleCatalog =
    (ctx.bundleNodes && ctx.bundleNodes.length > 0) ||
    Boolean(
      ctx.nodesByKey &&
        ctx.nodesByKey.size > 0 &&
        Array.from(ctx.nodesByKey.values()).some((n) => n.bundle_slug === bundleSlug)
    );

  if (hasKnownBundleCatalog) {
    const firstDir = lowerNoMd.split("/")[0] || "";
    const mappedRole = Object.hasOwn(FOLDER_TO_ROLE_KEY, firstDir)
      ? FOLDER_TO_ROLE_KEY[firstDir]
      : undefined;
    const roleAnchor = mappedRole ? `#${bundleRoleAnchorId(mappedRole)}` : "";
    return {
      href: `${buildBundlePath(bundleSlug)}${queryPart}${normalizedHash || roleAnchor}`,
      isExternal: false,
      isAnchor: false,
    };
  }

  return {
    href: `/paquetes/${encodeURIComponent(bundleSlug)}/${encodeRouteSegments(noMd)}${queryPart}${normalizedHash}`,
    isExternal: false,
    isAnchor: false,
  };
}

export interface ArticleTocItem {
  id: string;
  text: string;
  level: 2 | 3;
}

export interface ArticleFootnoteOccurrence {
  tokenHref: string;
  popoverDomIdSuffix: string;
  id: string;
  number: number;
  occurrenceIndex: number;
  title: string;
  description: string;
  resourceLabel?: string;
  resourceHref?: string;
  isResourceExternal?: boolean;
  externalUrl?: string;
  doi?: string;
  doiUrl?: string;
}

export interface ArticleBibliographyItem {
  id: string;
  number: number;
  citedInline: boolean;
  title: string;
  description: string;
  resourceLabel?: string;
  resourceHref?: string;
  isResourceExternal?: boolean;
  externalUrl?: string;
  doi?: string;
  doiUrl?: string;
}

export interface PrepareArticleMarkdownOptions {
  wikiSources?: readonly WikiSourceRef[];
  linkContext?: ArticleLinkRewriteContext;
}

export interface PreparedArticleMarkdown {
  markdown: string;
  toc: ArticleTocItem[];
  headingIdsInOrder: string[];
  knownHeadingIds: Set<string>;
  footnotesByToken: Map<string, ArticleFootnoteOccurrence>;
  footnotes: ArticleFootnoteOccurrence[];
  bibliography: ArticleBibliographyItem[];
}

function resolveSourceLinks(
  source: WikiSourceRef | undefined,
  inlineDef: string | undefined,
  linkContext?: ArticleLinkRewriteContext
): Omit<
  ArticleBibliographyItem,
  "id" | "number" | "citedInline"
> {
  const rawTitle = source?.title?.trim() || "";
  const rawDef = (inlineDef || "").trim();

  // Extract inline URL from definition text if source.url is absent
  const urlInDefMatch = rawDef.match(/https?:\/\/[^\s)>\]]+/i);
  const rawExternalUrl =
    source?.url && isSafeHttpsUrl(source.url)
      ? normalizeExternalHref(source.url)
      : urlInDefMatch && isSafeHttpsUrl(urlInDefMatch[0])
        ? normalizeExternalHref(urlInDefMatch[0])
        : undefined;

  let resourceLabel: string | undefined;
  let resourceHref: string | undefined;
  let isResourceExternal: boolean | undefined;

  if (source?.resource && source.resource.trim()) {
    const rawRes = source.resource.trim();
    if (/^https?:\/\//i.test(rawRes) && isSafeHttpsUrl(rawRes)) {
      const norm = normalizeExternalHref(rawRes);
      if (norm !== rawExternalUrl) {
        resourceLabel = norm.replace(/^https?:\/\//i, "");
        resourceHref = norm;
        isResourceExternal = true;
      }
    } else if (linkContext) {
      const rewritten = rewriteArticleMarkdownHref(rawRes, linkContext);
      if (rewritten.href && rewritten.href !== "#") {
        resourceLabel = scrubLayer1TextEs(
          rawRes.replace(/^\/+/, "").replace(/\.mdx?$/i, "")
        );
        resourceHref = rewritten.href;
        isResourceExternal = rewritten.isExternal;
      }
    } else {
      resourceLabel = scrubLayer1TextEs(rawRes);
    }
  }

  const rawDoi = source?.doi?.trim();
  const cleanDoi = rawDoi
    ? rawDoi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").trim()
    : undefined;
  const doiUrl = cleanDoi ? `https://doi.org/${cleanDoi}` : undefined;

  const cleanTitle =
    scrubLayer1TextEs(rawTitle) ||
    scrubLayer1TextEs(stripMarkdownInlineSyntax(rawDef)) ||
    "Fuente documental registrada";

  const cleanDef = scrubLayer1TextEs(stripMarkdownInlineSyntax(rawDef));
  const description =
    cleanDef && cleanDef.toLowerCase() !== cleanTitle.toLowerCase()
      ? cleanDef
      : "";

  return {
    title: cleanTitle,
    description,
    resourceLabel,
    resourceHref,
    isResourceExternal,
    externalUrl: rawExternalUrl,
    doi: cleanDoi,
    doiUrl,
  };
}

function replaceInlineFootnotesInLine(
  line: string,
  onFootnoteRef: (fnId: string) => string
): string {
  if (!line.includes("[^")) return line;
  if (/^\s*\[\^([^\]]+)\]:/.test(line)) return line;

  // Preserve inline backtick code spans untouched
  const segments = line.split(/(`+[^`]*`+)/g);
  return segments
    .map((seg) => {
      if (seg.startsWith("`") && seg.endsWith("`")) {
        return seg;
      }
      return seg.replace(/\[\^([^\]\s]+)\]/g, (_full, rawId: string) => {
        const fnId = rawId.trim();
        if (!fnId) return _full;
        return onFootnoteRef(fnId);
      });
    })
    .join("");
}

/**
 * Prepares raw bundle `overview_markdown` or concept `doc.markdown_body` for Wikipedia rendering:
 * 1. Strips YAML frontmatter (`--- ... ---`).
 * 2. Extracts `[^id]: ...` footnote definitions and merges with `doc.wiki_meta.sources`.
 * 3. Strips the leading `# Heading` (preserving the single page `<h1>` invariant even when `# Heading`
 *    differs from `title`) and demotes any subsequent `# Heading` outside code fences to `## Heading`.
 * 4. Extracts `h2` / `h3` Table of Contents items with deterministic Layer-1-scrubbed heading IDs.
 * 5. Tokenizes inline `[^id]` markers (including frontmatter-only `wiki_meta.sources` footnotes)
 *    into `[n](#__wiki-fn-n-occ)` links for native `[popover]` rendering with `0px` scroll jump.
 */
export function prepareArticleMarkdown(
  rawMarkdown: string | null | undefined,
  options: PrepareArticleMarkdownOptions = {}
): PreparedArticleMarkdown {
  const withoutFm = stripYamlFrontmatter(rawMarkdown);
  const rawLines = withoutFm.split(/\r?\n/);

  // Pass 1: Extract `[^id]: ...` footnote definition blocks outside fenced code blocks
  const inlineDefs = new Map<string, string>();
  const linesAfterDefs: string[] = [];
  let inFence = false;
  let fenceMarker = "";

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceMarker = marker;
      } else if (marker === fenceMarker) {
        inFence = false;
        fenceMarker = "";
      }
      linesAfterDefs.push(line);
      continue;
    }

    if (!inFence) {
      const defMatch = line.match(/^\s*\[\^([^\]]+)\]:\s*(.*)$/);
      if (defMatch) {
        const fnId = defMatch[1].trim();
        const parts = [defMatch[2].trim()];
        while (i + 1 < rawLines.length) {
          const nextLine = rawLines[i + 1];
          if (
            /^(?: {2,}|\t)+\S/.test(nextLine) &&
            !/^\s*\[\^([^\]]+)\]:/.test(nextLine)
          ) {
            parts.push(nextLine.trim());
            i += 1;
          } else {
            break;
          }
        }
        inlineDefs.set(fnId, parts.filter(Boolean).join(" "));
        continue;
      }
    }

    linesAfterDefs.push(line);
  }

  // Pass 2: Count top-level `# ` headings outside fences to handle single-H1 deduplication cleanly
  let h1Count = 0;
  inFence = false;
  fenceMarker = "";
  for (let i = 0; i < linesAfterDefs.length; i += 1) {
    const line = linesAfterDefs[i];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceMarker = marker;
      } else if (marker === fenceMarker) {
        inFence = false;
        fenceMarker = "";
      }
      continue;
    }
    if (!inFence && /^#\s+\S/.test(line)) {
      h1Count += 1;
    }
  }

  // Pass 3: Strip leading `# Title` (or Setext `===` H1), demote remaining `#` to `##`,
  // extract `h2`/`h3` ToC items, and tokenize inline `[^id]` footnotes.
  const sourcesById = new Map<string, WikiSourceRef>();
  for (const s of options.wikiSources || []) {
    if (s?.id) {
      sourcesById.set(s.id.trim(), s);
    }
  }

  const numberById = new Map<string, number>();
  const orderedInlineIds: string[] = [];
  const footnotes: ArticleFootnoteOccurrence[] = [];
  const footnotesByToken = new Map<string, ArticleFootnoteOccurrence>();
  let occurrenceCounter = 0;

  const registerInlineFootnote = (fnId: string): string => {
    let num = numberById.get(fnId);
    if (num === undefined) {
      num = numberById.size + 1;
      numberById.set(fnId, num);
      orderedInlineIds.push(fnId);
    }
    const occIdx = occurrenceCounter;
    occurrenceCounter += 1;
    const tokenHref = `#__wiki-fn-${num}-${occIdx}`;
    const resolvedMeta = resolveSourceLinks(
      sourcesById.get(fnId),
      inlineDefs.get(fnId),
      options.linkContext
    );
    const entry: ArticleFootnoteOccurrence = {
      tokenHref,
      popoverDomIdSuffix: `fn-${num}-${occIdx}`,
      id: fnId,
      number: num,
      occurrenceIndex: occIdx,
      ...resolvedMeta,
    };
    footnotes.push(entry);
    footnotesByToken.set(tokenHref, entry);
    return `[${num}](${tokenHref})`;
  };

  const toc: ArticleTocItem[] = [];
  const headingIdsInOrder: string[] = [];
  const seenSlugs = new Map<string, number>();
  const outputLines: string[] = [];

  let sawFirstContentLine = false;
  inFence = false;
  fenceMarker = "";

  for (let i = 0; i < linesAfterDefs.length; i += 1) {
    const line = linesAfterDefs[i];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceMarker = marker;
      } else if (marker === fenceMarker) {
        inFence = false;
        fenceMarker = "";
      }
      sawFirstContentLine = true;
      outputLines.push(line);
      continue;
    }

    if (inFence) {
      outputLines.push(line);
      continue;
    }

    if (!sawFirstContentLine) {
      if (line.trim() === "") {
        continue;
      }
      sawFirstContentLine = true;

      // Leading Setext H1 (`Title\n=====`)
      if (i + 1 < linesAfterDefs.length && /^={3,}\s*$/.test(linesAfterDefs[i + 1])) {
        i += 1;
        continue;
      }

      // Leading ATX H1 (`# Heading`)
      const leadingH1Match = line.match(/^#\s+(.+?)\s*#*$/);
      if (leadingH1Match) {
        const rawH1Text = leadingH1Match[1].trim();
        const isGenericMultiSection =
          h1Count >= 2 && GENERIC_MULTI_H1_SECTION_RE.test(rawH1Text);
        if (!isGenericMultiSection) {
          // Strip leading document H1 so page has strictly ONE <h1>
          continue;
        }
        // Demote generic section H1 (e.g. `# Uso Analítico` on air-quality:dataset) to `##`
        const cleanHeading =
          scrubLayer1TextEs(stripMarkdownInlineSyntax(rawH1Text)) || "Sección";
        const id = slugifyArticleHeadingId(cleanHeading, seenSlugs);
        toc.push({ id, text: cleanHeading, level: 2 });
        headingIdsInOrder.push(id);
        outputLines.push(
          replaceInlineFootnotesInLine(`## ${rawH1Text}`, registerInlineFootnote)
        );
        continue;
      }
    }

    // Subsequent Setext H1 -> demote to `##`
    if (
      line.trim() !== "" &&
      i + 1 < linesAfterDefs.length &&
      /^={3,}\s*$/.test(linesAfterDefs[i + 1])
    ) {
      const rawText = line.trim();
      const cleanHeading =
        scrubLayer1TextEs(stripMarkdownInlineSyntax(rawText)) || "Sección";
      const id = slugifyArticleHeadingId(cleanHeading, seenSlugs);
      toc.push({ id, text: cleanHeading, level: 2 });
      headingIdsInOrder.push(id);
      outputLines.push(
        replaceInlineFootnotesInLine(`## ${rawText}`, registerInlineFootnote)
      );
      i += 1;
      continue;
    }

    // Subsequent ATX headings (`#`, `##`, `###`)
    const atxMatch = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (atxMatch) {
      const hashes = atxMatch[1];
      const rawHeadingText = atxMatch[2].trim();
      const effectiveLevel = hashes.length === 1 ? 2 : hashes.length;
      const normalizedPrefix = "#".repeat(effectiveLevel);

      if (effectiveLevel === 2 || effectiveLevel === 3) {
        const cleanHeading =
          scrubLayer1TextEs(stripMarkdownInlineSyntax(rawHeadingText)) || "Sección";
        const id = slugifyArticleHeadingId(cleanHeading, seenSlugs);
        toc.push({ id, text: cleanHeading, level: effectiveLevel });
        headingIdsInOrder.push(id);
      }

      outputLines.push(
        replaceInlineFootnotesInLine(
          `${normalizedPrefix} ${rawHeadingText}`,
          registerInlineFootnote
        )
      );
      continue;
    }

    outputLines.push(replaceInlineFootnotesInLine(line, registerInlineFootnote));
  }

  // Build unified bottom bibliography: inline-cited sources first (1..k), then remaining wiki_meta.sources + inlineDefs
  const bibliography: ArticleBibliographyItem[] = [];
  const includedIds = new Set<string>();

  for (const fnId of orderedInlineIds) {
    includedIds.add(fnId);
    const num = numberById.get(fnId)!;
    const meta = resolveSourceLinks(
      sourcesById.get(fnId),
      inlineDefs.get(fnId),
      options.linkContext
    );
    bibliography.push({
      id: fnId,
      number: num,
      citedInline: true,
      ...meta,
    });
  }

  for (const s of options.wikiSources || []) {
    const fnId = s?.id?.trim();
    if (!fnId || includedIds.has(fnId)) continue;
    includedIds.add(fnId);
    const meta = resolveSourceLinks(s, inlineDefs.get(fnId), options.linkContext);
    bibliography.push({
      id: fnId,
      number: bibliography.length + 1,
      citedInline: false,
      ...meta,
    });
  }

  for (const [fnId, defText] of inlineDefs.entries()) {
    if (includedIds.has(fnId)) continue;
    includedIds.add(fnId);
    const meta = resolveSourceLinks(undefined, defText, options.linkContext);
    bibliography.push({
      id: fnId,
      number: bibliography.length + 1,
      citedInline: false,
      ...meta,
    });
  }

  return {
    markdown: outputLines.join("\n").trim(),
    toc,
    headingIdsInOrder,
    knownHeadingIds: new Set(headingIdsInOrder),
    footnotesByToken,
    footnotes,
    bibliography,
  };
}
