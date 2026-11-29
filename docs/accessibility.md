# Accessibility (v0.1)

Target: **WCAG 2.2 level AA** for everything outside the WebGL canvases. 3D views are images with
a text label; every action available in 3D is also available in the panels or the 2D plan
(keyboard move/rotate, properties fields).

## Audit performed (2026-11-29)

| Check | Result | How |
|---|---|---|
| Automated: axe-core, rules WCAG 2.0/2.1/2.2 A and AA | **0 violations** on every page (home list, editor with all panels and a selected piece, compare page, demo, not-found) and on every dialog (new home, delete account), in **light and dark** colour schemes | `apps/web/e2e/a11y.spec.ts`, also inside the M1–M4 flow tests |
| Keyboard only | Create a home, open it, describe a room, add it, apply a style, undo: all with Tab/Enter/typing; focus moves into the dialog when it opens; the focused control shows a visible outline | `a11y.spec.ts` (keyboard test) |
| Target size (2.5.8) | Buttons and inputs ≥ 44 px high | design tokens in `styles.css` |
| Contrast (1.4.3, 1.4.11) | Colour tokens chosen for ≥ 4.5:1 text; checked by axe in both schemes | `styles.css` |
| Reflow (1.4.10) | Home list at 320 CSS px (= 400 % zoom): no horizontal scrolling, controls fit. The editor needs a two-dimensional layout (plan, 3D) and is exempt | `a11y.spec.ts` (reflow test) |
| Motion | No animation beyond camera moves the user starts | manual review of the code |
| Language of page (3.1.1) | `<html lang>` follows the selected language (English, Italian) | `i18n/index.ts`, checked in `a11y.spec.ts` |

## Not verified

- **Screen readers** (NVDA, JAWS, VoiceOver) were not tested by a person in this milestone: axe
  checks names, roles and relationships, not the spoken experience. To do before a public release.
- The Keycloak sign-in pages use Keycloak's own theme and accessibility.
- The 3D views themselves cannot be explored with assistive technology (by design: the plan and
  panels are the accessible equivalent).

## Known issues

- Duplicate labels: two detected pieces of the same category in the photo proposal share the same
  checkbox label ("Sofas"); the photo number next to each distinguishes them visually only.
- The 2D plan is an SVG with labelled rooms and pieces; dense plans are hard to read at small
  sizes (use zoom or the panels).

Report accessibility problems as issues with the label `accessibility`.
