"use client";
import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";

/** Camera barcode scanner plus a typed-entry fallback (labels may be unreadable, camera may be denied). */
export default function Scanner({ onScan }: { onScan: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const cb = useRef(onScan);
  useEffect(() => { cb.current = onScan; });
  const [err, setErr] = useState("");
  const [typed, setTyped] = useState("");

  useEffect(() => {
    const reader = new BrowserMultiFormatReader();
    let stop: (() => void) | undefined;
    let last = "", lastAt = 0, dead = false;
    // Deferred so React Strict Mode's mount/unmount/mount in dev never starts the first camera
    // (its late stop() would otherwise kill the second stream and leave a blank video).
    const t = setTimeout(() => reader
      .decodeFromConstraints({ video: { facingMode: "environment" } }, video.current!, (res) => {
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
      <video ref={video} muted playsInline className="w-full aspect-video rounded-lg bg-black object-cover" />
      {err && <p className="text-sm text-amber-700">{err}</p>}
      <form
        onSubmit={(e) => { e.preventDefault(); if (typed.trim()) cb.current(typed.trim().toUpperCase()); setTyped(""); }}
        className="flex gap-2"
      >
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type barcode e.g. AST-000001" className="flex-1 border rounded px-3 py-2" />
        <button className="px-4 rounded bg-slate-800 text-white">Add</button>
      </form>
    </div>
  );
}
