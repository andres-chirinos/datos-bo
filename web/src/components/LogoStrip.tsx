import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { publicDiscoveryUrl } from "../lib/catalogClient";
import { isSafeHttpUrl } from "../lib/urlSafety";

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

function StripChip({
  item,
  showLabelWithLogo,
  onImageLoad,
  tabIndex,
}: {
  item: LogoStripItem;
  showLabelWithLogo?: boolean;
  onImageLoad?: () => void;
  tabIndex?: number;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const inner = item.logoPath && !imgFailed ? (
    <span
      title={item.subtitle || item.name}
      className="inline-flex items-center gap-2 h-10 px-3 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-white hover:border-[var(--dm-interactive)] transition-colors shrink-0"
    >
      <img
        src={publicDiscoveryUrl(item.logoPath)}
        alt={
          showLabelWithLogo
            ? ""
            : item.subtitle && item.subtitle !== item.name
              ? `${item.name} — ${item.subtitle}`
              : item.name
        }
        height={28}
        onLoad={onImageLoad}
        onError={() => {
          setImgFailed(true);
          onImageLoad?.();
        }}
        className="h-6 sm:h-7 max-h-6 sm:max-h-7 w-auto max-w-[96px] object-contain shrink-0 rounded-[2px] bg-[#ffffff] px-1 py-0.5"
        loading="eager"
        decoding="async"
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
      className="inline-flex items-center gap-1.5 h-10 px-3 py-1.5 rounded-[2px] border border-[var(--dm-border)] bg-[var(--dm-surface-low)] hover:bg-white hover:border-[var(--dm-interactive)] text-xs font-bold tracking-tight text-[var(--dm-primary)] hover:text-[var(--dm-interactive)] transition-colors whitespace-nowrap shrink-0"
    >
      <span>{item.name}</span>
    </span>
  );

  if (item.to) {
    return (
      <Link
        to={item.to}
        tabIndex={tabIndex}
        className="shrink-0 focus:outline-none focus:ring-2 focus:ring-[var(--dm-interactive)] rounded-[2px]"
      >
        {inner}
      </Link>
    );
  }
  if (item.href && isSafeHttpUrl(item.href)) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        tabIndex={tabIndex}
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
 * - Static centered row when items fit the viewport (<= marqueeThreshold or no overflow).
 * - Smooth CSS marquee carousel when overflowing (> 3-4 items depending on screen width),
 *   pausing on hover/focus and disabling motion + duplicate track under `prefers-reduced-motion`.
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

  const checkOverflow = useCallback(() => {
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
    // Measure intrinsic unwrapped track width so shrinking viewport or lazy img loads can re-enable marquee
    const childCount = track.children.length;
    const intrinsicWidth =
      Array.from(track.children).reduce(
        (sum, child) => sum + (child as HTMLElement).getBoundingClientRect().width,
        0
      ) + Math.max(0, childCount - 1) * 12;
    setShouldMarquee(intrinsicWidth > container.clientWidth + 8);
  }, [items.length, marqueeThreshold]);

  useEffect(() => {
    checkOverflow();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(checkOverflow);
    if (containerRef.current) ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [checkOverflow]);

  if (items.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="text-[10.5px] uppercase tracking-[0.12em] font-bold text-[var(--dm-text-subtle)] text-center">
        {label}
      </div>

      <div ref={containerRef} className="relative overflow-hidden py-1">
        {shouldMarquee ? (
          <div className="logo-marquee-wrapper flex items-center gap-3 w-max">
            <div
              ref={trackRef}
              className="flex items-center gap-3 shrink-0 motion-reduce:flex-wrap motion-reduce:justify-center motion-reduce:shrink"
            >
              {items.map((item) => (
                <StripChip
                  key={`a-${item.name}`}
                  item={item}
                  showLabelWithLogo={showLabelWithLogo}
                  onImageLoad={checkOverflow}
                />
              ))}
            </div>
            <div
              className="flex items-center gap-3 shrink-0 motion-reduce:hidden"
              aria-hidden="true"
            >
              {items.map((item) => (
                <StripChip
                  key={`b-${item.name}`}
                  item={item}
                  showLabelWithLogo={showLabelWithLogo}
                  tabIndex={-1}
                />
              ))}
            </div>
          </div>
        ) : (
          <div
            ref={trackRef}
            className="flex flex-wrap items-center justify-center gap-2.5"
          >
            {items.map((item) => (
              <StripChip
                key={item.name}
                item={item}
                showLabelWithLogo={showLabelWithLogo}
                onImageLoad={checkOverflow}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
