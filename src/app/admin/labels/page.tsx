"use client";
import { useEffect, useRef, useState } from "react";
import JsBarcode from "jsbarcode";
import { api, useMe } from "@/lib/api";
import type { Item } from "@/lib/items";

// A reprint uses the Item's existing barcode, so a worn label is replaced without changing its history.
function Label({ code, name, photo, mm }: { code: string; name: string; photo: string | null; mm: number }) {
  const svg = useRef<SVGSVGElement>(null);
  // 10 bar-widths of white each side: scanners need a clear gap before the first bar to find the start
  useEffect(() => { if (svg.current) JsBarcode(svg.current, code, { format: "CODE128", height: 50, fontSize: 14, margin: 4, marginLeft: 20, marginRight: 20 }); }, [code]);
  return (
    <div style={{ width: `${mm}mm` }} className="border border-slate-300 p-1 text-center break-inside-avoid">
      {photo && ( // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" style={{ height: `${mm * 0.35}mm` }} className="mx-auto object-contain" />
      )}
      <div className="text-xs truncate">{name}</div>
      <svg ref={svg} className="w-full h-auto" />
    </div>
  );
}

export default function Labels() {
  const me = useMe();
  const [items, setItems] = useState<Item[]>([]);
  const [mm, setMm] = useState(80); // label width, to match the sticker it goes on; under ~60 mm phones struggle
  const [photos, setPhotos] = useState(true);
  useEffect(() => {
    // ?barcodes=AST-1,AST-2: just those Items (picked in Admin → Items, or just added)
    const only = new URLSearchParams(window.location.search).get("barcodes")?.split(",");
    if (me) api<Item[]>("/api/items").then((all) => setItems(only ? all.filter((i) => only.includes(i.barcode)) : all));
  }, [me]);
  return (
    <main className="p-4">
      <div className="print:hidden mb-4 flex flex-wrap items-center gap-4">
        <button onClick={() => window.print()} className="min-h-11 px-4 rounded bg-slate-800 text-white">Print {items.length} {items.length === 1 ? "label" : "labels"}</button>
        <label className="text-sm flex items-center gap-2">Label width: {mm} mm
          <input type="range" min={30} max={100} step={5} value={mm} onChange={(e) => setMm(Number(e.target.value))} />
        </label>
        <label className="text-sm flex items-center gap-2 min-h-11">
          <input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} className="size-5" /> Show photo
        </label>
      </div>
      <div className="flex flex-wrap gap-2">{items.map((i) => <Label key={i.barcode} code={i.barcode} name={i.name} photo={photos ? i.photo_url : null} mm={mm} />)}</div>
    </main>
  );
}
