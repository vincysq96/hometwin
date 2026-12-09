# 0019 — Web design system and app shell

- Status: accepted
- Date: 2026-12-05

## Context

The product owner asked for a very modern UI and UX for the whole web app (M7, 2026-12-05) and
chose both a light and a dark theme with a switch. The app must stay WCAG 2.2 AA, keyboard-first,
within its bundle budgets, and keep its strict CSP (no inline scripts, no third-party hosts).

## Decisions

1. **Design tokens in one stylesheet** (`apps/web/src/styles.css`). Two themes on
   `<html data-theme>`: `studio` (light, default) and `glass` (dark). The existing class names
   stay, so every page took the new look without changing its markup or its tests.
2. **Theme choice**: system (default), studio or glass; stored in `localStorage`, applied before
   the first paint by `main.tsx` (no inline script: the CSP is unchanged).
3. **Glass surfaces with an opaque fallback.** Panels, top bar, toolbar and cards are
   translucent with a backdrop blur. Text contrast is checked against the opaque panel colour, so
   it holds without the blur; `prefers-reduced-transparency` and browsers without
   `backdrop-filter` get the opaque colour.
4. **Canvas first.** The editor (on screens at least 1100 px wide), the demo and the 3D views fill
   the window; toolbar and panels float over them, and the editor's panels can be hidden. On
   narrow screens the editor keeps the stacked layout.
5. **App shell.** A floating top bar with navigation, the command button, the theme switch, the
   language and the account. A **command palette** (Ctrl/Cmd+K) lists shell commands (pages,
   theme, language, sign out) and the commands the current page registers (editor: views,
   cameras, tools, floors, rooms, undo, redo, save, compare; 3D pages: cut, quality, camera).
   It is an ARIA combobox with a listbox, and it is loaded on first use.
6. **Motion**: short entrance animations and cross-fades, all disabled by
   `prefers-reduced-motion`. No animation library.
7. **Homes gallery**: each card shows an isometric dollhouse drawing of the home's ground floor,
   drawn as SVG from the validated geometry (no WebGL context per card), loaded lazily with the
   validator. Empty state and a three-step first-run tour (skippable, a non-modal region,
   shown once).
8. **New dependencies** (both small, permissive, self-hosted): `@fontsource-variable/inter` (Inter
   variable font, SIL Open Font License 1.1) and `lucide-react` (icons, ISC; only imported icons
   are bundled).

## Consequences

- Initial JavaScript stays under the 135 kB budget: the palette, the thumbnails and the M7
  strings of 3D pages are split into lazy chunks. The font is CSS and WOFF2, not JavaScript.
- Plan view colours moved to tokens, so the plan follows the theme.
- Visual checks are screenshots reviewed by eye, as in M6.
