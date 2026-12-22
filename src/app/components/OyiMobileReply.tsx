"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Copy, Ellipsis, TextSelect, ThumbsUp, Volume2, VolumeX } from "lucide-react";

import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";

const HOLD_MS = 450;
const MOVE_LIMIT = 10;

type Bounds = { left: number; top: number; width: number; height: number };

export function replyMenuPosition(anchor: Bounds, viewport: Bounds, menu: {width: number; height: number}) {
  const gap = 8;
  const edge = 12;
  const left = viewport.left + edge;
  const right = viewport.left + viewport.width - edge;
  const top = viewport.top + edge;
  const bottom = viewport.top + viewport.height - edge;
  const below = anchor.top + anchor.height + gap;
  const above = anchor.top - menu.height - gap;
  const idealTop = below + menu.height <= bottom ? below
    : above >= top ? above
    : bottom - below >= anchor.top - top ? below : above;
  return {
    left: Math.min(Math.max(anchor.left, left), Math.max(left, right - menu.width)),
    top: Math.min(Math.max(idealTop, top), Math.max(top, bottom - menu.height)),
  };
}

function lightTap() {
  if (Capacitor.isNativePlatform()) void Haptics.impact({style:ImpactStyle.Light}).catch(() => {});
}

export default function OyiMobileReply({
  children, text, helpful, reading, onListen, onStopReading, onHelpful,
}: {
  children: ReactNode; text: string; helpful: boolean; reading: boolean;
  onListen: () => void; onStopReading: () => void; onHelpful: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const copySource = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");

  function cancelPress() {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }
  useEffect(() => cancelPress, []);

  function openActions() {
    cancelPress();
    const popup = dialog.current;
    const message = copySource.current;
    if (!popup || popup.open || !message) return;
    const anchor = message.getBoundingClientRect();
    const visual = window.visualViewport;
    const viewport = {
      left: visual?.offsetLeft ?? 0, top: visual?.offsetTop ?? 0,
      width: visual?.width ?? window.innerWidth, height: visual?.height ?? window.innerHeight,
    };
    popup.style.width = `${Math.max(0, Math.min(240, viewport.width - 24))}px`;
    popup.style.maxHeight = `${Math.max(0, viewport.height - 24)}px`;
    popup.showModal();
    const position = replyMenuPosition(anchor, viewport, popup.getBoundingClientRect());
    popup.style.left = `${position.left}px`;
    popup.style.top = `${position.top}px`;
    message.dataset.actionsOpen = "true";
    panel.current?.focus({preventScroll:true});
    lightTap();
  }

  useEffect(() => {
    const close = () => { if (dialog.current?.open) dialog.current.close(); };
    window.addEventListener("resize",close);
    window.visualViewport?.addEventListener("resize",close);
    window.visualViewport?.addEventListener("scroll",close);
    return () => {
      window.removeEventListener("resize",close);
      window.visualViewport?.removeEventListener("resize",close);
      window.visualViewport?.removeEventListener("scroll",close);
    };
  }, []);

  function selectText() {
    dialog.current?.close();
    setSelecting(true);
    requestAnimationFrame(() => {
      const content = copySource.current;
      if (!content) return;
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(content);
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      dialog.current?.close();
      setCopyStatus("Response copied");
    } catch {
      selectText();
      setCopyStatus("Response selected. Use your device’s Copy command.");
    }
  }

  return (
    <div className="oyi-mobile-reply relative">
      <div ref={copySource} className="oyi-mobile-reply-text"
        data-selecting={selecting}
        onPointerDown={(event) => {
          if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
          if (!event.isPrimary) { cancelPress(); return; }
          if (selecting) return;
          cancelPress();
          setCopyStatus("");
          press.current = { x: event.clientX, y: event.clientY, timer: setTimeout(openActions, HOLD_MS) };
        }}
        onPointerMove={(event) => {
          const p = press.current;
          if (p && Math.hypot(event.clientX - p.x, event.clientY - p.y) > MOVE_LIMIT) cancelPress();
        }}
        onPointerUp={cancelPress} onPointerCancel={cancelPress} onPointerLeave={cancelPress}
        onContextMenu={(event) => { if (!selecting) { event.preventDefault(); openActions(); } }}>
        {children}
      </div>
      <button ref={trigger} type="button" aria-label="Response actions" aria-haspopup="dialog"
        className="oyi-mobile-reply-trigger sr-only focus-visible:not-sr-only"
        onClick={() => { setSelecting(false); setCopyStatus(""); openActions(); }}><Ellipsis size={20}/></button>
      <span className="sr-only" role="status">{copyStatus}</span>
      {(helpful || reading) && <div className="oyi-mobile-reply-status">
        {helpful && <span className="oyi-mobile-reply-helpful" role="img" aria-label="Marked helpful"><ThumbsUp size={14} fill="currentColor"/></span>}
        {reading && <button type="button" className="oyi-mobile-reply-stop" aria-label="Stop reading"
          onClick={() => { lightTap(); onStopReading(); }}><VolumeX size={17}/></button>}
      </div>}
      <dialog ref={dialog} aria-label="Response actions" className="oyi-mobile-reply-menu"
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
        onClose={() => {
          if (copySource.current) delete copySource.current.dataset.actionsOpen;
          if (document.activeElement === document.body) trigger.current?.focus({preventScroll:true});
        }}>
        <div ref={panel} tabIndex={-1} className="oyi-mobile-reply-menu-content">
          <button type="button" onClick={() => { lightTap(); void copyText(); }}><Copy size={18}/>Copy</button>
          <button type="button" onClick={() => { lightTap(); selectText(); }}><TextSelect size={18}/>Select text</button>
          <button type="button" onClick={() => { lightTap(); dialog.current?.close(); if (reading) onStopReading(); else onListen(); }}>
            {reading ? <><VolumeX size={18}/>Stop reading</> : <><Volume2 size={18}/>Read aloud</>}
          </button>
          <button type="button" aria-pressed={helpful} onClick={() => { lightTap(); dialog.current?.close(); onHelpful(); }}><ThumbsUp size={18}/>{helpful ? "Remove helpful mark" : "Mark helpful"}</button>
        </div>
      </dialog>
    </div>
  );
}
