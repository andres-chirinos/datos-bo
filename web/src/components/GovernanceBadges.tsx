import { useState } from "react";
import { HelpCircle, Lock, ShieldCheck, Globe } from "lucide-react";
import { describeAccessTier, describeTrustTier } from "../lib/dataspaceLabels";

interface Props {
  accessTier: string | null | undefined;
  accessRights: string;
  trustTier: string;
  cryptoVerified: boolean;
  effectiveTlp: string;
  showGlossaryToggle?: boolean;
}

export function GovernanceBadges({
  accessTier,
  accessRights,
  trustTier,
  cryptoVerified,
  effectiveTlp,
  showGlossaryToggle = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const access = describeAccessTier(accessTier, accessRights);
  const trust = describeTrustTier(trustTier, cryptoVerified);

  const accessClass =
    access.tone === "open"
      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
      : "bg-amber-50 text-amber-800 border-amber-200";
  const trustClass =
    trust.tone === "verified"
      ? "bg-teal-50 text-teal-800 border-teal-200"
      : "bg-slate-100 text-slate-700 border-slate-200";

  return (
    <div className="relative inline-flex flex-wrap items-center gap-1.5">
      <span
        title={`${access.technicalCode} — ${access.explanation}`}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${accessClass}`}
      >
        {access.tone === "open" ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
        {access.label}
      </span>

      <span
        title={`${trust.technicalCode} (${effectiveTlp}) — ${trust.explanation}`}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${trustClass}`}
      >
        <ShieldCheck className="w-3 h-3" />
        {trust.label}
      </span>

      {showGlossaryToggle && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 px-1.5 py-0.5 rounded"
          aria-expanded={open}
        >
          <HelpCircle className="w-3.5 h-3.5" />
          Detalles
        </button>
      )}

      {open && (
        <div className="w-full mt-2 p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700 space-y-1.5">
          <div>
            <strong>Nivel Dataspace:</strong> <code>{access.technicalCode}</code> — {access.explanation}
          </div>
          <div>
            <strong>Visibilidad FIRST TLP 2.0:</strong> <code>{effectiveTlp}</code>
          </div>
          <div>
            <strong>Confianza ODKN:</strong> <code>{trust.technicalCode}</code> — {trust.explanation}
          </div>
        </div>
      )}
    </div>
  );
}
