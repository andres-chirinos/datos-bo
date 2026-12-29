import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useId,
  useState,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { BookMarked, ExternalLink } from "lucide-react";
import {
  rewriteArticleMarkdownHref,
  scrubLayer1PreservingEdgesEs,
  slugifyArticleHeadingId,
  type PreparedArticleMarkdown,
  type ArticleLinkRewriteContext,
} from "../../lib/markdownArticle";
import { scrubLayer1TextEs } from "../../lib/humanLabels";
import { FootnotePopoverCard, FootnotePopoverTrigger } from "./FootnotePopover";

const InsidePreContext = createContext(false);

function scrubReactChildrenEs(node: ReactNode): ReactNode {
  return Children.map(node, (child) => {
    if (typeof child === "string") {
      return scrubLayer1PreservingEdgesEs(child);
    }
    return child;
  });
}

function extractPlainHeadingText(node: ReactNode): string {
  const parts: string[] = [];
  const walk = (item: ReactNode) => {
    if (typeof item === "string" || typeof item === "number") {
      parts.push(String(item));
      return;
    }
    if (Array.isArray(item)) {
      for (const sub of item) walk(sub);
      return;
    }
    if (isValidElement(item)) {
      const props = item.props as Record<string, unknown>;
      // Skip inline footnote trigger superscripts when computing heading anchor slug
      if (typeof props.popoverId === "string" && props.entry) {
        return;
      }
      if (props.children !== undefined) {
        walk(props.children as ReactNode);
      }
    }
  };
  walk(node);
  return parts.join("").trim();
}

export interface ConceptArticleBodyProps {
  prepared: PreparedArticleMarkdown;
  linkContext: ArticleLinkRewriteContext;
  showBibliography?: boolean;
  emptyFallbackText?: string;
}

export function ConceptArticleBody({
  prepared,
  linkContext,
  showBibliography = true,
  emptyFallbackText = "Este recurso forma parte del catálogo verificado del paquete y registra sus declaraciones técnicas en los cuadros inferiores.",
}: ConceptArticleBodyProps) {
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [fallbackOpenPopoverId, setFallbackOpenPopoverId] = useState<string | null>(
    null
  );

  useEffect(() => {
    setFallbackOpenPopoverId(null);
  }, [prepared.markdown]);

  // Per-render slug deduplicator matching prepareArticleMarkdown's exact sequence
  const renderSeenSlugs = new Map<string, number>();

  const enrichedLinkContext: ArticleLinkRewriteContext = {
    ...linkContext,
    knownHeadingIds: prepared.knownHeadingIds,
  };

  const makePopoverDomId = (suffix: string) => `wiki-pop-${instanceId}-${suffix}`;

  return (
    <div id="articulo-documental" className="w-full min-w-0 space-y-4">
      {prepared.markdown ? (
        <div className="w-full min-w-0">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              // Defense-in-depth: never emit a second <h1> inside article prose
              h1: ({ children }) => {
                const clean =
                  scrubLayer1TextEs(extractPlainHeadingText(children)) || "Sección";
                const id = slugifyArticleHeadingId(clean, renderSeenSlugs);
                return (
                  <h2
                    id={id}
                    className="max-w-[68ch] font-editorial text-lg sm:text-xl font-semibold text-[var(--dm-primary)] mt-6 mb-2 pb-1.5 border-b border-[var(--dm-border)] break-words"
                  >
                    {scrubReactChildrenEs(children)}
                  </h2>
                );
              },
              h2: ({ children }) => {
                const clean =
                  scrubLayer1TextEs(extractPlainHeadingText(children)) || "Sección";
                const id = slugifyArticleHeadingId(clean, renderSeenSlugs);
                return (
                  <h2
                    id={id}
                    className="max-w-[68ch] font-editorial text-lg sm:text-xl font-semibold text-[var(--dm-primary)] mt-6 mb-2 pb-1.5 border-b border-[var(--dm-border)] break-words"
                  >
                    {scrubReactChildrenEs(children)}
                  </h2>
                );
              },
              h3: ({ children }) => {
                const clean =
                  scrubLayer1TextEs(extractPlainHeadingText(children)) || "Subsección";
                const id = slugifyArticleHeadingId(clean, renderSeenSlugs);
                return (
                  <h3
                    id={id}
                    className="max-w-[68ch] font-editorial text-base sm:text-lg font-semibold text-[var(--dm-primary)] mt-4 mb-1.5 break-words"
                  >
                    {scrubReactChildrenEs(children)}
                  </h3>
                );
              },
              h4: ({ children }) => (
                <h4 className="max-w-[68ch] font-sans text-sm font-bold text-[var(--dm-primary)] mt-3 mb-1 break-words">
                  {scrubReactChildrenEs(children)}
                </h4>
              ),
              p: ({ children }) => (
                <p className="max-w-[68ch] text-sm sm:text-[15px] leading-relaxed text-[var(--dm-text)] my-2.5 break-words">
                  {scrubReactChildrenEs(children)}
                </p>
              ),
              ul: ({ children }) => (
                <ul className="max-w-[68ch] list-disc pl-5 my-2.5 space-y-1 text-sm sm:text-[15px] leading-relaxed text-[var(--dm-text)] break-words">
                  {children}
                </ul>
              ),
              ol: ({ children }) => (
                <ol className="max-w-[68ch] list-decimal pl-5 my-2.5 space-y-1 text-sm sm:text-[15px] leading-relaxed text-[var(--dm-text)] break-words">
                  {children}
                </ol>
              ),
              li: ({ children }) => (
                <li className="break-words">{scrubReactChildrenEs(children)}</li>
              ),
              strong: ({ children }) => (
                <strong className="font-bold text-[var(--dm-primary)]">
                  {scrubReactChildrenEs(children)}
                </strong>
              ),
              em: ({ children }) => <em>{scrubReactChildrenEs(children)}</em>,
              blockquote: ({ children }) => (
                <blockquote className="max-w-[68ch] border-l-2 border-[var(--dm-accent)] bg-[var(--dm-surface-low)] px-3.5 py-2 my-3 text-xs sm:text-sm text-[var(--dm-text-muted)] rounded-r-[2px]">
                  {scrubReactChildrenEs(children)}
                </blockquote>
              ),
              hr: () => (
                <hr className="my-5 border-0 border-t border-[var(--dm-border-subtle)]" />
              ),
              // ROLLBACKV22: Wide tables break out across the full center <article> width outside the 68ch prose cap
              table: ({ children }) => (
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Tabla de datos del artículo"
                  className="my-4 w-full max-w-full overflow-x-auto rounded-[2px] border border-[var(--dm-border)] bg-white"
                >
                  <table className="w-full text-xs sm:text-sm border-collapse tabular-nums">
                    {children}
                  </table>
                </div>
              ),
              thead: ({ children }) => (
                <thead className="bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)]">
                  {children}
                </thead>
              ),
              th: ({ children }) => (
                <th
                  scope="col"
                  className="text-left px-3 py-2 font-bold text-[var(--dm-primary)] align-top"
                >
                  {scrubReactChildrenEs(children)}
                </th>
              ),
              td: ({ children }) => (
                <td className="border-t border-[var(--dm-border-subtle)] px-3 py-2 text-[var(--dm-text)] align-top break-words">
                  {scrubReactChildrenEs(children)}
                </td>
              ),
              pre: ({ children }) => (
                <InsidePreContext.Provider value={true}>
                  <pre
                    data-layer="2"
                    tabIndex={0}
                    className="my-3 p-3.5 rounded-[3px] border border-[#1d4e6e] bg-[#142030] text-[#f2f0e9] font-mono text-xs leading-relaxed overflow-x-auto max-w-full"
                  >
                    {children}
                  </pre>
                </InsidePreContext.Provider>
              ),
              code: ({ className, children }) => {
                const isInsidePre = useContext(InsidePreContext);
                if (isInsidePre) {
                  return <code className={className}>{children}</code>;
                }
                return (
                  <code className="font-mono text-xs bg-[var(--dm-neutral)] text-[var(--dm-text)] px-1.5 py-0.5 rounded-[2px] break-words">
                    {scrubReactChildrenEs(children)}
                  </code>
                );
              },
              a: ({ href, children }) => {
                if (href && href.startsWith("#__wiki-fn-")) {
                  const fnEntry = prepared.footnotesByToken.get(href);
                  if (fnEntry) {
                    const popId = makePopoverDomId(fnEntry.popoverDomIdSuffix);
                    return (
                      <FootnotePopoverTrigger
                        popoverId={popId}
                        entry={fnEntry}
                        isFallbackOpen={fallbackOpenPopoverId === popId}
                        onFallbackToggle={(id) =>
                          setFallbackOpenPopoverId((prev) =>
                            prev === id ? null : id
                          )
                        }
                      />
                    );
                  }
                }

                const resolved = rewriteArticleMarkdownHref(href, enrichedLinkContext);
                if (resolved.isAnchor) {
                  return (
                    <a
                      href={resolved.href}
                      className="text-[var(--dm-interactive)] underline decoration-[#bfd1f7] hover:text-[var(--dm-primary)] break-words"
                    >
                      {scrubReactChildrenEs(children)}
                    </a>
                  );
                }
                if (resolved.isExternal) {
                  return (
                    <a
                      href={resolved.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--dm-interactive)] underline decoration-[#bfd1f7] hover:text-[var(--dm-primary)] inline-flex items-baseline gap-0.5 break-all"
                    >
                      <span>{scrubReactChildrenEs(children)}</span>
                      <ExternalLink
                        className="w-3 h-3 shrink-0 self-center"
                        aria-hidden="true"
                      />
                    </a>
                  );
                }
                return (
                  <Link
                    to={resolved.href}
                    className="text-[var(--dm-interactive)] underline decoration-[#bfd1f7] hover:text-[var(--dm-primary)] break-words"
                  >
                    {scrubReactChildrenEs(children)}
                  </Link>
                );
              },
              img: ({ src, alt }) => {
                const label = scrubLayer1TextEs(alt) || "Figura documental";
                if (!src) {
                  return (
                    <span className="text-xs italic text-[var(--dm-text-muted)]">
                      [{label}]
                    </span>
                  );
                }
                const resolved = rewriteArticleMarkdownHref(src, enrichedLinkContext);
                if (resolved.isExternal) {
                  return (
                    <a
                      href={resolved.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-xs font-semibold text-[var(--dm-interactive)] hover:underline"
                    >
                      <span>{label}</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  );
                }
                return (
                  <Link
                    to={resolved.href}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-xs font-semibold text-[var(--dm-interactive)] hover:underline"
                  >
                    {label}
                  </Link>
                );
              },
            }}
          >
            {prepared.markdown}
          </ReactMarkdown>
        </div>
      ) : (
        <p className="max-w-[68ch] text-sm text-[var(--dm-text-muted)] leading-relaxed">
          {emptyFallbackText}
        </p>
      )}

      {/* Top-layer [popover] pool rendered outside <p> tags for 100% valid HTML5 block nesting */}
      {prepared.footnotes.length > 0 && (
        <div aria-live="off">
          {prepared.footnotes.map((fn) => {
            const popId = makePopoverDomId(fn.popoverDomIdSuffix);
            return (
              <FootnotePopoverCard
                key={fn.tokenHref}
                popoverId={popId}
                entry={fn}
                isFallbackOpen={fallbackOpenPopoverId === popId}
                onFallbackClose={() => setFallbackOpenPopoverId(null)}
              />
            );
          })}
        </div>
      )}

      {/* Bottom Referencias y fuentes primarias section */}
      {showBibliography && prepared.bibliography.length > 0 && (
        <section
          id="referencias-fuentes"
          aria-labelledby="referencias-fuentes-heading"
          className="pt-4 border-t border-[var(--dm-border)] space-y-2.5"
        >
          <h2
            id="referencias-fuentes-heading"
            className="font-editorial text-base sm:text-lg font-semibold text-[var(--dm-primary)] inline-flex items-center gap-1.5 m-0"
          >
            <BookMarked
              className="w-4 h-4 text-[var(--dm-accent)]"
              aria-hidden="true"
            />
            <span>Referencias y fuentes primarias</span>
          </h2>

          <ol className="list-none pl-0 m-0 space-y-2 text-xs text-[var(--dm-text)] tabular-nums">
            {prepared.bibliography.map((item) => (
              <li
                key={`bib-${item.id}-${item.number}`}
                id={`fuente-${item.number}`}
                className="rounded-[2px] border border-[var(--dm-border-subtle)] bg-[var(--dm-surface-low)] px-3 py-2 flex items-start gap-2.5 min-w-0"
              >
                <span className="font-mono font-bold text-[var(--dm-primary)] shrink-0">
                  [{item.number}]
                </span>
                <div className="min-w-0 space-y-1">
                  <div className="font-semibold text-[var(--dm-primary)] break-words">
                    {item.title}
                  </div>
                  {item.description && (
                    <p className="text-[var(--dm-text-muted)] leading-relaxed break-words m-0">
                      {item.description}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                    {item.resourceHref && (
                      item.isResourceExternal ? (
                        <a
                          href={item.resourceHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 break-all"
                        >
                          <span>{item.resourceLabel || "Documento normativo"}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                        </a>
                      ) : (
                        <Link
                          to={item.resourceHref}
                          className="font-semibold text-[var(--dm-interactive)] hover:underline break-words"
                        >
                          Referencia interna: {item.resourceLabel || "Abrir"} →
                        </Link>
                      )
                    )}
                    {item.externalUrl && (
                      <a
                        href={item.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 break-all"
                      >
                        <span>{item.externalUrl.replace(/^https?:\/\//i, "")}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </a>
                    )}
                    {item.doiUrl && item.doi && (
                      <a
                        href={item.doiUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono font-semibold text-[var(--dm-interactive)] hover:underline inline-flex items-center gap-1 break-all"
                      >
                        <span>DOI: {item.doi}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
