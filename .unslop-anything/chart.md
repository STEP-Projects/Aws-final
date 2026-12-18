# Chart

Stack: Next.js 16.5 (App Router), React 19, Tailwind 4, installable PWA
Platforms: phone browsers (employee scanner, Android and iOS), desktop browsers (admin)
Visits: on

## Top tasks
1. Check out, verify and return equipment by scanning barcodes (/scan, employee on a phone)
2. See what is out, overdue and missing (/admin Dashboard, manager or management at a desk)
3. Add items and print barcode labels (/admin Items, inventory manager)

## Users and context
Employees at events, one-handed, phone camera, often bad light and patchy signal. Managers at a desk.

## Brand
- Color: slate-800 #1e293b (manifest theme_color, primary buttons); green/blue/red only for available/checked out/missing
- Type: Geist (sans), Geist Mono for barcodes
- Keep: Geist, the slate theme colour (it is the installed app's colour)
- Style: none

## Accepted
- Light only (color-scheme: light, no dark palette): no designed dark palette yet; a dark one is a later choice. Claude chose this 2026-12-19 in the unslop pass; user to confirm.
- default-font (Geist): it is the app's type, loaded once, used everywhere. Claude, 2026-12-19; user to confirm.

## Off limits
- Navigation (scan modes, admin tabs) and API flow: decided in CONTEXT.md.
