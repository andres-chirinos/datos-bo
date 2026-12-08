import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { publicDiscoveryUrl } from "../lib/catalogClient";

export interface LogoStripItem {
  name: string;
  subtitle?: string;
  logoPath?: string;
  to?: string;
  href?: string;
}

interface Props {
  label: string;
  items: LogoStripItem[];
  marqueeThreshold?: number;
  showLabelWithLogo?: boolean;
}

function StripChip({ item, showLabelWithLogo }: { item: LogoStripItem; showLabelWithLogo?: boolean }) {
  const inner = item.logoPath ? (
    <span
      title={item.subtitle || item.name}
      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] transition-colors shrink-0"
    >
      <img
        src={publicDiscoveryUrl(item.logoPath)}
        alt={item.subtitle || item.name}
        className="h-6 sm:h-7 w-auto max-w-[112px] object-contain"
        loading="lazy"
      />
      {showLabelWithLogo && (
        <span className="text-xs font-bold tracking-tight text-[var(--dm-primary)] whitespace-nowrap">
          {item.name}
        </span>
      )}
    </span>
  ) : (
    <span
      title={item.subtitle || item.name}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:bg-white hover:border-[var(--dm-interactive)] text-xs font-bold tracking-tight text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] transition-colors whitespace-nowrap shrink-0"
    >
      <span>{item.name}</span>
    </span>
  );

  if (item.to) {
    return (
      <Link to={item.to} className="shrink-0 focus:outline-none focus:ring-2 focus:ring-[var(--dm-interactive)] rounded-[2px]">
        {inner}
      </Link>
    );
  }
  if (item.href) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noreferrer"
        className="shrink-0 focus:outline-none focus:ring-2 focus:ring-[var(--dm-interactive)] rounded-[2px]"
      >
        {inner}
      </a>
    );
  }
  return inner;
}

/**
 * Adaptive institutional logo strip:
 * - Static centered flex row when items fit the viewport (<= marqueeThreshold or no overflow).
 * - Smooth CSS marquee carousel when overflowing (> 3-4 items depending on screen width),
 *   pausing on hover/focus and disabling motion under `prefers-reduced-motion`.
 */
export function LogoStrip({
  label,
  items,
  marqueeThreshold = 4,
  showLabelWithLogo = false,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [shouldMarquee, setShouldMarquee] = useState(items.length > marqueeThreshold);

  useEffect(() => {
    const checkOverflow = () => {
      if (items.length <= 3) {
        setShouldMarquee(false);
        return;
      }
      const container = containerRef.current;
      const track = trackRef.current;
      if (!container || !track) {
        setShouldMarquee(items.length > marqueeThreshold);
        return;
      }
      setShouldMarquee(track.scrollWidth > container.clientWidth + 8);
    };

    checkOverflow();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(checkOverflow);
    if (containerRef.current) ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [items.length, marqueeThreshold]);

  if (items.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="text-[10.5px] uppercase tracking-[0.12em] font-bold text-[var(--dm-text-subtle)] text-center">
        {label}
      </div>

      <div ref={containerRef} className="relative overflow-hidden py-1">
        {shouldMarquee ? (
          <div className="owid-marquee-wrapper flex items-center gap-3 w-max">
            <div ref={trackRef} className="flex items-center gap-3 shrink-0">
              {items.map((item) => (
                <StripChip key={`a-${item.name}`} item={item} showLabelWithLogo={showLabelWithLogo} />
              ))}
            </div>
            <div className="flex items-center gap-3 shrink-0" aria-hidden="true">
              {items.map((item) => (
                <StripChip key={`b-${item.name}`} item={item} showLabelWithLogo={showLabelWithLogo} />
              ))}
            </div>
          </div>
        ) : (
          <div
            ref={trackRef}
            className="flex flex-wrap items-center justify-center gap-2.5"
          >
            {items.map((item) => (
              <StripChip key={item.name} item={item} showLabelWithLogo={showLabelWithLogo} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
