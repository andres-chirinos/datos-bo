import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { safeDecodeURIComponent } from "./routing";

const SCROLL_CANCEL_KEYS = new Set([
  "ArrowDown",
  "ArrowUp",
  "PageDown",
  "PageUp",
  " ",
  "Spacebar",
  "Home",
  "End",
]);

const SETTLE_DELAY_MS = 150;
const LATE_SETTLE_DELAY_MS = 400;
const RESIZE_WATCH_MS = 800;
const SAFETY_TIMEOUT_MS = 5000;

function getStickyHeaderClearance(): number {
  if (typeof window === "undefined") return 64;
  return window.innerWidth <= 767 ? 96 : 64;
}

function findAnchorElement(targetId: string): HTMLElement | null {
  if (typeof document === "undefined" || !targetId) return null;
  const byId = document.getElementById(targetId);
  if (byId) return byId;
  const byName = document.getElementsByName(targetId);
  if (byName && byName.length > 0 && byName[0] instanceof HTMLElement) {
    return byName[0];
  }
  return null;
}

/**
 * Race-free `#` fragment anchor scrolling for SPAs with `React.lazy` routes
 * and asynchronously loaded Markdown documents.
 *
 * - Ignores empty hashes (`""`, `"#"`) and legacy hash-router paths (`"#/..."`).
 * - Decodes percent-encoded IDs safely without throwing `URIError`.
 * - Respects `prefers-reduced-motion: reduce`.
 * - Observes `<main>` (or `document.body`) via `MutationObserver` until the
 *   target element mounts, then scrolls via `requestAnimationFrame` plus
 *   layout/font settle passes (`150ms`, `400ms`, `document.fonts.ready`, and
 *   a short-lived `ResizeObserver` up to `800ms`) so sticky headers never
 *   occlude the target.
 * - Cancels immediately if the user manually scrolls or presses navigation keys.
 * - Cleans up all observers, timers, rAFs, and listeners on unmount or timeout (5s).
 */
export function useHashAnchorScroll(): void {
  const location = useLocation();

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (
      !location.hash ||
      location.hash === "#" ||
      location.hash.startsWith("#/")
    ) {
      return;
    }

    const targetId = safeDecodeURIComponent(location.hash.slice(1)).trim();
    if (!targetId) return;

    const prefersReduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const primaryBehavior: ScrollBehavior = prefersReduced ? "auto" : "smooth";

    let cancelled = false;
    let observer: MutationObserver | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let rafId: number | null = null;
    let settleTimer: number | null = null;
    let lateSettleTimer: number | null = null;
    let resizeStopTimer: number | null = null;
    let safetyTimer: number | null = null;

    const clearPending = () => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      if (lateSettleTimer !== null) {
        window.clearTimeout(lateSettleTimer);
        lateSettleTimer = null;
      }
      if (resizeStopTimer !== null) {
        window.clearTimeout(resizeStopTimer);
        resizeStopTimer = null;
      }
      if (safetyTimer !== null) {
        window.clearTimeout(safetyTimer);
        safetyTimer = null;
      }
    };

    const removeUserListeners = () => {
      window.removeEventListener("wheel", onUserInteract);
      window.removeEventListener("touchstart", onUserInteract);
      window.removeEventListener("pointerdown", onUserInteract);
      window.removeEventListener("keydown", onUserKeyDown);
    };

    const cancelAll = () => {
      if (cancelled) return;
      cancelled = true;
      clearPending();
      removeUserListeners();
    };

    const onUserInteract = () => {
      cancelAll();
    };

    const onUserKeyDown = (e: KeyboardEvent) => {
      if (SCROLL_CANCEL_KEYS.has(e.key)) {
        cancelAll();
      }
    };

    const scrollToElement = (el: HTMLElement) => {
      if (cancelled) return;
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (safetyTimer !== null) {
        window.clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }

      let lastOffsetTop = el.offsetTop;

      const reAlignIfNeeded = (force = false) => {
        if (cancelled) return;
        const settledEl = findAnchorElement(targetId);
        if (!settledEl || typeof settledEl.scrollIntoView !== "function") return;
        const rectTop =
          typeof settledEl.getBoundingClientRect === "function"
            ? settledEl.getBoundingClientRect().top
            : getStickyHeaderClearance();
        const offsetShifted = settledEl.offsetTop !== lastOffsetTop;
        if (force || offsetShifted || rectTop < getStickyHeaderClearance()) {
          lastOffsetTop = settledEl.offsetTop;
          settledEl.scrollIntoView({ behavior: "auto", block: "start" });
        }
      };

      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (cancelled) return;
        const currentEl = findAnchorElement(targetId) ?? el;
        lastOffsetTop = currentEl.offsetTop;
        if (typeof currentEl.scrollIntoView === "function") {
          currentEl.scrollIntoView({
            behavior: primaryBehavior,
            block: "start",
          });
        }

        settleTimer = window.setTimeout(() => {
          settleTimer = null;
          reAlignIfNeeded(true);
        }, SETTLE_DELAY_MS);

        lateSettleTimer = window.setTimeout(() => {
          lateSettleTimer = null;
          reAlignIfNeeded(false);
        }, LATE_SETTLE_DELAY_MS);

        const fontsReady =
          typeof document !== "undefined" &&
          "fonts" in document &&
          document.fonts &&
          typeof document.fonts.ready?.then === "function"
            ? document.fonts.ready
            : null;
        if (fontsReady) {
          void fontsReady.then(() => {
            if (cancelled) return;
            reAlignIfNeeded(false);
          });
        }

        if (typeof ResizeObserver !== "undefined") {
          const watchRoot = document.querySelector("main") ?? document.body;
          if (watchRoot) {
            resizeObserver = new ResizeObserver(() => {
              reAlignIfNeeded(false);
            });
            resizeObserver.observe(watchRoot);
          }
        }

        resizeStopTimer = window.setTimeout(() => {
          resizeStopTimer = null;
          if (resizeObserver) {
            resizeObserver.disconnect();
            resizeObserver = null;
          }
          removeUserListeners();
        }, RESIZE_WATCH_MS);
      });
    };

    window.addEventListener("wheel", onUserInteract, { passive: true });
    window.addEventListener("touchstart", onUserInteract, { passive: true });
    window.addEventListener("pointerdown", onUserInteract, { passive: true });
    window.addEventListener("keydown", onUserKeyDown);

    const immediateEl = findAnchorElement(targetId);
    if (immediateEl) {
      scrollToElement(immediateEl);
    } else if (typeof MutationObserver !== "undefined") {
      const root = document.querySelector("main") ?? document.body;
      if (root) {
        observer = new MutationObserver(() => {
          if (cancelled) return;
          const found = findAnchorElement(targetId);
          if (found) {
            scrollToElement(found);
          }
        });
        observer.observe(root, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["id"],
        });
      }
      safetyTimer = window.setTimeout(() => {
        safetyTimer = null;
        cancelAll();
      }, SAFETY_TIMEOUT_MS);
    }

    return () => {
      cancelAll();
    };
  }, [location.pathname, location.hash, location.key]);
}
