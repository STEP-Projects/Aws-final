import type { ReactNode } from "react";

/** Item photo thumbnail, or a grey box when there is none. */
export function Thumb({ photo }: { photo: string | null }) {
  return photo ? ( // eslint-disable-next-line @next/next/no-img-element
    <img src={photo} alt="" loading="lazy" className="size-12 shrink-0 rounded object-cover bg-slate-100" />
  ) : <div className="size-12 shrink-0 rounded bg-slate-100" />;
}

/** One Item in a list: photo, name, barcode, and whatever goes on the right. */
export function Row({ name, barcode, photo, children }: { name: string; barcode: string; photo: string | null; children?: ReactNode }) {
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <Thumb photo={photo} />
      <span className="flex-1 min-w-0">{name}<span className="block font-mono text-xs text-slate-500">{barcode}</span></span>
      {children}
    </li>
  );
}
