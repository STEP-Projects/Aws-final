Dr. Unslopovich's diagnosis
Verdict: A sound scanner let down by template leftovers: dark-mode phones got white text on white cards, and the admin page scrolled sideways on every phone.
Stack: Next.js 16.5 App Router, React 19, Tailwind 4, PWA; phone browsers and desktop
Reviewed: /login, /scan (check out, verify, return), /admin (Dashboard, Items, History), running production build with seeded data, Brave headless at 375, 1280, 640 (≈200% zoom), light and dark
Score (before): 14/24 Admitted  Task path 3 · Truth 3 · Native fit 3 · States 2 · Access 1 · Specificity 2
Score (after):  19/24 Outpatient  Task path 4 · Truth 4 · Native fit 3 · States 3 · Access 3 · Specificity 2
Performance: Not profiled. Static leads: none worth acting on at this data size (tables render every row; fine under a few hundred items).

Critical (fixed)
- src/app/globals.css: unlayered body colour/background and a dark palette the components never had. Dark-mode devices showed near-white text on white cards (login, tabs, tables unreadable); in light mode the white stat cards and tables vanished into a white body. -> deleted the overrides, color-scheme: light.
- src/app/layout.tsx body flex-col: admin <main> grew to table width, 442-561px pages at 375. -> removed; admin tab bar tightened below sm.
- text-slate-400 (2.6:1) for barcodes and empty states -> slate-500.

Noticeable (fixed)
- src/app/scan/page.tsx Verify list used ✅/⬜ emoji as the only state -> "✓ Scanned" / "Not yet".
- Remove-item ✕ about 16px -> 44px target.
- Failed GET /api/checkout showed "No open trips" -> red message with the cause.
- Barcodes wrapped at the hyphen on phones -> nowrap, Geist Mono.
- Globals set Arial, so the loaded Geist never showed -> fixed by the globals deletion.

Minor (fixed)
- Dates showed seconds -> medium date, short time.
- Sign out / Refresh 20px tall -> 36px.
- Empty photo column header -> "Photo".

Ask first
- src/app/admin/page.tsx tabs live in state, not the URL: reload or Back loses the tab. Fix: ?tab= search param. Changes navigation, so not done.
- A real dark palette (now light only, recorded under Accepted).
- Style: no style applied; monochrome would suit the admin, ask before applying.

Worth keeping
- Real buttons, labels, role=alert/status, native select and datetime inputs, typed-barcode fallback under the camera.
- Status colours carry meaning and always come with words.

Not checked
- Performance not profiled. Real phone camera, iOS Safari, real screen reader, 1920 and 768 widths, admin Categories tab, labels page print output.
- Fresh-context reviewer sub-agent not run (no sub-agents without the user asking).
