export interface HumanBadge {
  label: string;
  tone: "open" | "restricted" | "neutral" | "verified";
  technicalCode: string;
  explanation: string;
}

export function describeAccessTier(tier: string | null | undefined, rights: string): HumanBadge {
  if (tier === "L2") {
    return {
      label: "Acceso gestionado (L2)",
      tone: "restricted",
      technicalCode: `L2 · ${rights}`,
      explanation:
        "Nivel L2 (Acuerdo institucional/ODRL): requiere autorización previa del titular. Solo ficha de descubrimiento.",
    };
  }
  if (tier === "L3" || rights === "NON_PUBLIC") {
    return {
      label: "Solo metadatos (L3)",
      tone: "restricted",
      technicalCode: `${tier || "L3"} · ${rights}`,
      explanation:
        "Nivel L3 (Acceso controlado/enclave): solo se publican metadatos de descubrimiento; sin vistas previas ni contexto LLM.",
    };
  }
  if (tier === "L1" || rights === "RESTRICTED") {
    return {
      label: "Acceso con registro (L1)",
      tone: "restricted",
      technicalCode: `${tier || "L1"} · ${rights}`,
      explanation:
        "Nivel L1: recurso público bajo autenticación ligera o API/CLI controlada.",
    };
  }
  return {
    label: "Acceso abierto",
    tone: "open",
    technicalCode: `${tier || "L0"} · ${rights}`,
    explanation:
      "Nivel L0 (Datos abiertos): descarga directa sin autenticación ni restricciones de uso.",
  };
}

export function describeTrustTier(trustTier: string, cryptoVerified: boolean): HumanBadge {
  if (cryptoVerified || trustTier === "verified" || trustTier === "signed") {
    return {
      label: "Firmado",
      tone: "verified",
      technicalCode: trustTier,
      explanation: "Integridad verificada criptográficamente con sobre DSSE Ed25519.",
    };
  }
  return {
    label: "Descubrimiento",
    tone: "neutral",
    technicalCode: trustTier || "discovery",
    explanation: "Validado estructuralmente por ODKN sin firma criptográfica externa aún.",
  };
}

export function describeEntityTypeEs(entityType: string): string {
  const map: Record<string, string> = {
    Bundle: "Fuente",
    Dataset: "Dataset",
    View: "Vista",
    Classification: "Clasificación",
    Variable: "Variable",
    Concept: "Concepto",
    Crosswalk: "Correspondencia",
    Rule: "Regla",
    Metric: "Métrica",
    Service: "Servicio",
  };
  return map[entityType] || entityType;
}
