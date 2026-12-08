import { useEffect, useRef, useState } from "react";
import embed from "vega-embed";
import { expressionInterpreter } from "vega-interpreter";
import { sanitizeVegaLiteSpec } from "../lib/viewContract";

interface Props {
  specText: string;
  rows: Record<string, unknown>[];
}

export function VegaChart({ specText, rows }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setError(null);

    const { spec, error: parseErr } = sanitizeVegaLiteSpec(specText);
    if (parseErr) {
      setError(parseErr);
      return;
    }
    if (!spec) {
      el.innerHTML = "";
      return;
    }

    let viewCleanup: (() => void) | undefined;
    const fullSpec = {
      width: "container",
      height: 320,
      ...spec,
      data: { values: rows },
    };

    const denyAllLoader = {
      load: () => Promise.reject(new Error("Cargas externas bloqueadas por sandbox Datos Bolivia")),
      http: () => Promise.reject(new Error("Peticiones HTTP bloqueadas por sandbox Datos Bolivia")),
      file: () => Promise.reject(new Error("Lectura de archivos bloqueada por sandbox Datos Bolivia")),
      sanitize: () => Promise.reject(new Error("URLs externas bloqueadas por sandbox Datos Bolivia")),
    };

    embed(el, fullSpec as never, {
      actions: { export: true, source: false, compiled: false, editor: false },
      ast: true,
      expr: expressionInterpreter,
      loader: denyAllLoader as never,
      tooltip: { sanitize: (v: unknown) => String(v ?? "") },
    })
      .then((res) => {
        viewCleanup = () => res.view.finalize();
      })
      .catch((err) => {
        setError(`Error renderizando Vega-Lite: ${(err as Error).message}`);
      });

    return () => {
      if (viewCleanup) viewCleanup();
    };
  }, [specText, rows]);

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
        {error}
      </div>
    );
  }

  return <div ref={containerRef} className="w-full min-h-[320px]" />;
}
