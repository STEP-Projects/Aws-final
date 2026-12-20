"use client";
import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";

/** Camera barcode scanner plus a typed-entry fallback (labels may be unreadable, camera may be denied). */
export default function Scanner({ onScan }: { onScan: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const cb = useRef(onScan);
  useEffect(() => { cb.current = onScan; });
  const [err, setErr] = useState("");
  const [typed, setTyped] = useState("");

  useEffect(() => {
    // our labels are Code128 only: looking for one format, harder, reads thin or slightly blurred bars more often
    const hints = new Map<DecodeHintType, unknown>([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]], [DecodeHintType.TRY_HARDER, true]]);
    const reader = new BrowserMultiFormatReader(hints);
    let stop: (() => void) | undefined;
    let last = "", lastAt = 0, dead = false;
    // deferred: under Strict Mode the first mount's late stop() killed the remount's stream
    const t = setTimeout(() => reader
      .decodeFromConstraints({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } } }, video.current!, (res) => { // HD: the default 640x480 blurs thin bars
        if (!res) return;
        const code = res.getText(), now = Date.now();
        if (code === last && now - lastAt < 2000) return; // same label held in view
        last = code; lastAt = now;
        navigator.vibrate?.(60);
        cb.current(code);
      })
      .then((c) => (dead ? c.stop() : (stop = () => c.stop())))
      .catch(() => setErr("Camera unavailable. Allow camera access (needs HTTPS) or type the barcode below.")), 0);
    return () => { clearTimeout(t); dead = true; stop?.(); };
  }, []);

  return (
    <div className="space-y-2">
      <video ref={video} muted playsInline aria-label="Camera preview for barcode scanning" className="w-full aspect-video rounded-lg bg-black object-cover" />
      {err && <p className="text-sm text-amber-700">{err}</p>}
      <form
        onSubmit={(e) => { e.preventDefault(); if (typed.trim()) cb.current(typed.trim().toUpperCase()); setTyped(""); }}
        className="flex gap-2"
      >
        <label htmlFor="barcode" className="sr-only">Barcode</label>
        <input id="barcode" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type barcode e.g. AST-000001" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="done" className="flex-1 min-w-0 border rounded px-3 py-2" />
        <button type="submit" className="px-4 rounded bg-slate-800 text-white">Add</button>
      </form>
    </div>
  );
}
