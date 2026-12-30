export type ColorSchemePreference = "light" | "dark" | "system";
export type ResolvedColorScheme = "light" | "dark";

const STORAGE_KEY = "color-scheme";

function getSystemScheme(): ResolvedColorScheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function getStoredOverride(): ResolvedColorScheme | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === "light" || raw === "dark" ? raw : null;
  } catch {
    return null;
  }
}

function setMetaColorScheme(content: "light dark" | "light" | "dark"): void {
  if (typeof document === "undefined") return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "color-scheme";
    document.head?.appendChild(meta);
  }
  meta.content = content;
}

export function getResolvedColorScheme(): ResolvedColorScheme {
  return getStoredOverride() ?? getSystemScheme();
}

export function initColorScheme(): ResolvedColorScheme {
  const stored = getStoredOverride();
  setMetaColorScheme(stored ?? "light dark");
  return stored ?? getSystemScheme();
}

/**
 * Two-state system-aware toggle following Modern Web Guidance:
 * - Switches to the opposite of the currently rendered scheme.
 * - Stores literal "light"/"dark" only when overriding the current system preference.
 * - Removes stored override when returning to match the current system preference.
 */
export function toggleColorScheme(): ResolvedColorScheme {
  const current = getResolvedColorScheme();
  const target: ResolvedColorScheme = current === "dark" ? "light" : "dark";
  const system = getSystemScheme();

  try {
    if (target === system) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, target);
    }
  } catch {
    // Still apply in-memory even if storage is blocked
  }

  setMetaColorScheme(target === system ? "light dark" : target);
  return target;
}

export function subscribeColorSchemeChanges(
  onChange: (resolved: ResolvedColorScheme) => void
): () => void {
  if (typeof window === "undefined") return () => undefined;

  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY || e.key === null) {
      const resolved = initColorScheme();
      onChange(resolved);
    }
  };

  const mql =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)")
      : null;

  const handleMedia = () => {
    if (!getStoredOverride()) {
      onChange(getSystemScheme());
    }
  };

  window.addEventListener("storage", handleStorage);
  mql?.addEventListener?.("change", handleMedia);

  return () => {
    window.removeEventListener("storage", handleStorage);
    mql?.removeEventListener?.("change", handleMedia);
  };
}
