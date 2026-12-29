import { useState } from "react";
import { Globe, HelpCircle, Lock, ShieldCheck } from "lucide-react";
import { describeAccessTier, describeTrustTier } from "../lib/dataspaceLabels";
import { describeTlpEs } from "../lib/humanLabels";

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
  const visibilityEs = describeTlpEs(effectiveTlp);

  const accessClass =
    access.tone === "open"
      ? "bg-[#ecfdf5] text-[var(--dm-success)] border-[#b7e4d3]"
      : "bg-[var(--dm-warn-soft)] text-[var(--dm-warn)] border-[#e8cfa5]";
  const trustClass =
    trust.tone === "verified"
      ? "bg-[var(--dm-interactive-soft)] text-[var(--dm-interactive)] border-[#bfd1f7]"
      : "bg-[var(--dm-surface-low)] text-[var(--dm-text-muted)] border-[var(--dm-border)]";

  return (
    <div className="relative inline-flex flex-wrap items-center gap-1.5">
      <span
        title={access.explanation}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] text-xs font-medium border ${accessClass}`}
      >
        {access.tone === "open" ? (
          <Globe className="w-3 h-3" aria-hidden="true" />
        ) : (
          <Lock className="w-3 h-3" aria-hidden="true" />
        )}
        {access.label}
      </span>

      <span
        title={trust.explanation}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] text-xs font-medium border ${trustClass}`}
      >
        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
        {trust.label}
      </span>

      {showGlossaryToggle && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-1 text-xs text-[var(--dm-text-muted)] hover:text-[var(--dm-primary)] px-1.5 py-0.5 rounded-[2px] cursor-pointer"
          aria-expanded={open}
        >
          <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
          Detalles
        </button>
      )}

      {open && (
        <div className="w-full mt-2 p-3 rounded-[3px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] text-xs text-[var(--dm-text)] space-y-1.5">
          <div>
            <strong>Condición de acceso:</strong> {access.label} — {access.explanation}
          </div>
          <div>
            <strong>Alcance de difusión:</strong> {visibilityEs}
          </div>
          <div>
            <strong>Estado de verificación:</strong> {trust.label} — {trust.explanation}
          </div>
        </div>
      )}
    </div>
  );
}
