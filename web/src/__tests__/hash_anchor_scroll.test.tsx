import { act, lazy, Suspense, useEffect, useState, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { useHashAnchorScroll } from "../lib/useHashAnchorScroll";

const mountedRoots: Array<{ root: Root; host: HTMLDivElement }> = [];

function mountReact(el: ReactElement): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(el);
  });
  mountedRoots.push({ root, host });
  return host;
}

function TestShell({ children }: { children: ReactNode }) {
  useHashAnchorScroll();
  return (
    <div>
      <nav>
        <Link to="/acerca#conectar-ia">Ir a conectar IA</Link>
        <Link to="/doc#estructura">Ir a estructura</Link>
        <Link to="/acerca#%E0%A4%A">Enlace malformado</Link>
      </nav>
      <main>{children}</main>
    </div>
  );
}

describe("useHashAnchorScroll", () => {
  const scrollIntoViewMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    scrollIntoViewMock.mockReset();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: scrollIntoViewMock,
    });
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      return window.setTimeout(() => cb(performance.now()), 16);
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      window.clearTimeout(id);
    });
  });

  afterEach(() => {
    while (mountedRoots.length > 0) {
      const item = mountedRoots.pop()!;
      act(() => {
        item.root.unmount();
      });
      item.host.remove();
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("scrolls to anchor inside a React.lazy route even when chunk resolves after 350ms", async () => {
    const LazyAcerca = lazy(
      () =>
        new Promise<{ default: () => ReactElement }>((resolve) => {
          window.setTimeout(() => {
            resolve({
              default: () => (
                <section id="conectar-ia">
                  <h2>Conectar IA</h2>
                </section>
              ),
            });
          }, 350);
        })
    );

    const host = mountReact(
      <MemoryRouter initialEntries={["/"]}>
        <TestShell>
          <Routes>
            <Route path="/" element={<div>Inicio</div>} />
            <Route
              path="/acerca"
              element={
                <Suspense fallback={<div>Cargando...</div>}>
                  <LazyAcerca />
                </Suspense>
              }
            />
          </Routes>
        </TestShell>
      </MemoryRouter>
    );

    const link = Array.from(host.querySelectorAll("a")).find((a) =>
      a.textContent?.includes("Ir a conectar IA")
    )!;
    act(() => {
      link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });

    expect(host.textContent).toContain("Cargando...");
    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(host.textContent).toContain("Conectar IA");
    expect(scrollIntoViewMock).toHaveBeenCalled();
  });

  it("scrolls to async Markdown heading after delayed doc load (400ms)", async () => {
    function AsyncDocPage() {
      const [ready, setReady] = useState(false);
      useEffect(() => {
        const t = window.setTimeout(() => setReady(true), 400);
        return () => window.clearTimeout(t);
      }, []);
      return ready ? (
        <article>
          <h2 id="estructura">Estructura de datos</h2>
        </article>
      ) : (
        <div>Cargando documento...</div>
      );
    }

    const host = mountReact(
      <MemoryRouter initialEntries={["/doc#estructura"]}>
        <TestShell>
          <Routes>
            <Route path="/doc" element={<AsyncDocPage />} />
          </Routes>
        </TestShell>
      </MemoryRouter>
    );

    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(450);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(host.textContent).toContain("Estructura de datos");
    expect(scrollIntoViewMock).toHaveBeenCalled();
  });

  it("does not throw on malformed percent-encoded hash", () => {
    expect(() =>
      mountReact(
        <MemoryRouter initialEntries={["/acerca#%E0%A4%A"]}>
          <TestShell>
            <Routes>
              <Route path="/acerca" element={<div>Acerca</div>} />
            </Routes>
          </TestShell>
        </MemoryRouter>
      )
    ).not.toThrow();
  });

  it("re-triggers scroll when re-clicking the same hash link (new location.key)", async () => {
    const host = mountReact(
      <MemoryRouter initialEntries={["/acerca#conectar-ia"]}>
        <TestShell>
          <Routes>
            <Route
              path="/acerca"
              element={<section id="conectar-ia">Conectar IA</section>}
            />
          </Routes>
        </TestShell>
      </MemoryRouter>
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    const firstCalls = scrollIntoViewMock.mock.calls.length;
    expect(firstCalls).toBeGreaterThanOrEqual(1);

    const link = Array.from(host.querySelectorAll("a")).find((a) =>
      a.textContent?.includes("Ir a conectar IA")
    )!;
    act(() => {
      link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(scrollIntoViewMock.mock.calls.length).toBeGreaterThan(firstCalls);
  });

  it("cancels pending auto-scroll immediately when user scrolls with wheel", async () => {
    function DelayedTarget() {
      const [ready, setReady] = useState(false);
      useEffect(() => {
        const t = window.setTimeout(() => setReady(true), 300);
        return () => window.clearTimeout(t);
      }, []);
      return ready ? <section id="conectar-ia">Conectar IA</section> : <div>...</div>;
    }

    const host = mountReact(
      <MemoryRouter initialEntries={["/acerca#conectar-ia"]}>
        <TestShell>
          <Routes>
            <Route path="/acerca" element={<DelayedTarget />} />
          </Routes>
        </TestShell>
      </MemoryRouter>
    );

    act(() => {
      window.dispatchEvent(new Event("wheel"));
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(host.textContent).toContain("Conectar IA");
    expect(scrollIntoViewMock).not.toHaveBeenCalled();
  });
});
