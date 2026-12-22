"use client";

import { useEffect, useRef, type ReactNode } from "react";
import "./consumer-mobile.css";

export default function CompactModuleSections({ label, current, children }: {
  label: string;
  current: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const rail = ref.current;
    if (!rail) return;
    const revealActive = () => {
      const active = rail.querySelector('[aria-current="page"]');
      if (!active || rail.clientWidth === 0) return;
      const item = active.getBoundingClientRect();
      const frame = rail.getBoundingClientRect();
      if (item.left < frame.left) rail.scrollLeft += item.left - frame.left;
      else if (item.right > frame.right) rail.scrollLeft += item.right - frame.right;
    };
    revealActive();
    const resize = new ResizeObserver(revealActive);
    resize.observe(rail);
    return () => resize.disconnect();
  }, [current]);
  return <nav ref={ref} aria-label={label} className="oyi-mobile-module-tabs oyi-compact-module-sections">{children}</nav>;
}
