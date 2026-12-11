"use client";

import React, { useMemo } from "react";

type Props = {
  gangCount: 1 | 2 | 3;
  online: boolean | null;
  values: Array<boolean | null>; // length >= gangCount (on/off/unknown per gang)
  desiredValues?: Array<boolean | null | undefined>;
  pendingKeys?: Record<number, boolean>;
  busy?: boolean;
  onToggleGang?: (gangIndex: number, next: boolean) => void;
  size?: number; // px
  showLabels?: boolean;
};

function ringClass({
  online,
  value,
  busy,
}: {
  online: boolean | null;
  value: boolean | null;
  busy?: boolean;
}) {
  // offline/unknown
  if (online === false) return "ring-off";
  if (online === null) return "ring-off";

  if (busy && value === true) return "ring-on-intent ring-busy";
  if (busy && value === false) return "ring-off-intent ring-busy";

  // online
  if (value === true) return busy ? "ring-on ring-busy" : "ring-on";
  if (value === false) return busy ? "ring-ready ring-busy" : "ring-ready";

  // unknown but online
  return busy ? "ring-unknown ring-busy" : "ring-unknown";
}

export default function GangRingSwitch({
  gangCount,
  online,
  values,
  desiredValues,
  pendingKeys,
  busy,
  onToggleGang,
  size = 56,
  showLabels = false,
}: Props) {
  const gangs = useMemo(() => {
    const arr = [0, 1, 2].slice(0, gangCount);
    return arr;
  }, [gangCount]);

  return (
    <div className={`flex items-center gap-3 ${showLabels ? "oyi-labelled-gangs" : ""}`}>
      {gangs.map((i) => {
        const confirmed = values?.[i] ?? null;
        const pending = Boolean(pendingKeys?.[i]);
        const v = pending && desiredValues?.[i] !== undefined ? desiredValues?.[i] ?? null : confirmed;
        const cls = ringClass({ online, value: v, busy: busy || pending });
        const disabled = online === false || typeof onToggleGang !== "function";

        const status = pending ? "Changing…" : online === false ? "Offline" : confirmed === null ? "Unknown" : confirmed ? "On" : "Off";
        return (
          <div key={i} className={showLabels ? "oyi-gang-item" : "contents"}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onToggleGang?.(i, !(v === true))}
            className={`relative rounded-full border border-[var(--ois-control-border)] bg-[var(--ois-control-surface)] hover:bg-[var(--ois-control-hover)] transition disabled:opacity-50 ${cls}`}
            style={{ width: size, height: size }}
            aria-label={`Channel ${i + 1}: ${status}`}
          >
            {/* inner glass */}
            <span className="absolute inset-[10px] rounded-full bg-[var(--ois-workspace-menu)]" />

            {/* ring */}
            <span className="absolute inset-[6px] rounded-full ring-2 ring-inset" />
            {showLabels ? <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className="oyi-gang-power" aria-hidden="true"><path d="M12 3v9M6.5 6.5a8 8 0 1 0 11 0"/></svg> : null}
          </button>
          {showLabels ? <><span className="oyi-gang-label">Channel {i + 1}</span><span className="oyi-gang-state">{status}</span></> : null}
          </div>
        );
      })}

      {/* Tailwind helpers */}
      <style jsx global>{`
        .ring-off span.ring-2 {
          --tw-ring-color: rgba(255, 255, 255, 0.08);
        }
        .ring-unknown span.ring-2 {
          --tw-ring-color: rgba(255, 255, 255, 0.18);
        }
        /* Connected but OFF = RED */
        .ring-ready span.ring-2 {
          --tw-ring-color: rgba(255, 70, 70, 0.75);
        }
        /* Connected and ON = GREEN */
        .ring-on span.ring-2 {
          --tw-ring-color: rgba(52, 211, 153, 0.9);
        }
        .ring-on-intent span.ring-2 {
          --tw-ring-color: rgba(52, 211, 153, 0.95);
          border: 1px dashed rgba(110, 231, 183, 0.75);
          box-shadow: 0 0 18px rgba(52, 211, 153, 0.22);
        }
        .ring-off-intent span.ring-2 {
          --tw-ring-color: rgba(255, 70, 70, 0.86);
          border: 1px dashed rgba(252, 165, 165, 0.72);
          box-shadow: 0 0 18px rgba(244, 63, 94, 0.2);
        }
        .ring-busy {
          animation: ringPulse 0.9s ease-in-out infinite;
        }
        @keyframes ringPulse {
          0% {
            transform: scale(1);
            opacity: 1;
          }
          50% {
            transform: scale(0.98);
            opacity: 0.75;
          }
          100% {
            transform: scale(1);
            opacity: 1;
          }
        }
      `}</style>
    </div>
  );
}
