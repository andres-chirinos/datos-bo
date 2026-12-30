import { useState } from "react";
import { Link } from "react-router-dom";
import { Table2 } from "lucide-react";
import type { CatalogNodeRow, PreviewItem } from "../../types/catalog";

interface Props {
  node: CatalogNodeRow;
  preview: PreviewItem | null;
}

export function ResourceDataPreview({ node, preview }: Props) {
  const [expanded, setExpanded] = useState(false);

  if (!preview || !Array.isArray(preview.columns) || preview.columns.length === 0) {
    return null;
  }

  const totalSampled = preview.rows.length;
  if (totalSampled === 0) return null;

  const visibleRows = expanded ? preview.rows : preview.rows.slice(0, 8);
  const canOpenInLab =
    (node.okf_type === "Dataset" ||
      node.okf_type === "Tabular Resource" ||
      node.okf_type === "Classification") &&
    node.access_rights === "PUBLIC";

  return (
    <section
      aria-labelledby="resource-data-preview-heading"
      data-layer="2"
      className="rounded-[4px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] overflow-hidden min-w-0"
    >
      <div className="px-4 py-3 border-b border-[var(--dm-border-subtle)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Table2 className="w-4 h-4 text-[var(--dm-primary)] shrink-0" aria-hidden="true" />
          <h2
            id="resource-data-preview-heading"
            className="text-sm font-semibold text-[var(--dm-text)] m-0"
          >
            Vista previa de los datos
          </h2>
          <span className="text-xs text-[var(--dm-text-muted)] tabular-nums">
            ({visibleRows.length} de {totalSampled} filas de muestra ·{" "}
            {preview.columns.length} columnas)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {totalSampled > 8 && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="font-semibold text-[var(--dm-primary)] hover:underline cursor-pointer"
            >
              {expanded ? "Mostrar menos" : `Ver ${totalSampled} filas`}
            </button>
          )}
          {canOpenInLab && (
            <Link
              to={`/laboratorio?dataset=${encodeURIComponent(node.node_key)}`}
              className="font-semibold text-[var(--dm-primary)] hover:underline"
            >
              Explorar en Laboratorio SQL →
            </Link>
          )}
        </div>
      </div>

      <div className="overflow-x-auto bg-[var(--dm-surface)]">
        <table className="w-full text-xs border-collapse tabular-nums">
          <thead>
            <tr className="bg-[var(--dm-surface-low)] border-b border-[var(--dm-border)]">
              {preview.columns.map((col, idx) => (
                <th
                  key={`${col.name}-${idx}`}
                  className="text-left px-3 py-2 font-semibold text-[var(--dm-text)] whitespace-nowrap"
                >
                  {col.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--dm-border-subtle)]">
            {visibleRows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="hover:bg-[var(--dm-surface-low)] transition-colors"
              >
                {preview.columns.map((_, cIdx) => (
                  <td
                    key={cIdx}
                    className="px-3 py-1.5 text-[var(--dm-text)] whitespace-nowrap max-w-[260px] truncate"
                    title={row[cIdx] ?? ""}
                  >
                    {row[cIdx] ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
