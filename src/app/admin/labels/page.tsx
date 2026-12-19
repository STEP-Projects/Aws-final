"use client";
import { useEffect, useRef, useState } from "react";
import JsBarcode from "jsbarcode";
import { api, useMe } from "@/lib/api";
import type { Item } from "@/lib/items";

function Label({ code, name, photo }: { code: string; name: string; photo: string | null }) {
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => { if (svg.current) JsBarcode(svg.current, code, { format: "CODE128", height: 50, fontSize: 14, margin: 4 }); }, [code]);
  return (
    <div className="border p-2 text-center break-inside-avoid">
      {photo && ( // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className="mx-auto h-16 object-contain" />
      )}
      <div className="text-xs truncate">{name}</div>
      <svg ref={svg} />
    </div>
  );
}

export default function Labels() {
  const me = useMe();
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    // ?barcodes=AST-1,AST-2: just the Items that were added a moment ago
    const only = new URLSearchParams(window.location.search).get("barcodes")?.split(",");
    if (me) api<Item[]>("/api/items").then((all) => setItems(only ? all.filter((i) => only.includes(i.barcode)) : all));
  }, [me]);
  return (
    <main className="p-4">
      <button onClick={() => window.print()} className="print:hidden mb-4 px-4 py-2 rounded bg-slate-800 text-white">Print</button>
      <div className="grid grid-cols-3 gap-2">{items.map((i) => <Label key={i.barcode} code={i.barcode} name={i.name} photo={i.photo_url} />)}</div>
    </main>
  );
}
