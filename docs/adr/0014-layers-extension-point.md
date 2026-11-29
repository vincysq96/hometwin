# 0014 — Layers as the extension point for future domains

- Status: accepted (mechanism only; no layer implemented)
- Date: 2026-11-29

## Context

Future features (smart-home devices with position and state, LiDAR imports, annotations) must plug
in without changing the core schema each time.

## Decision

- `HomeGeometry.layers` is a map from a namespaced id (`devices.smart-home`) to
  `{ layerVersion, data }`. The core validates only the envelope and preserves `data` untouched on
  every edit, migration and save (tested).
- Each layer owns its own JSON Schema and migrations, registered at runtime in a `LayerRegistry`
  (`register({ id, version, validate, migrate })`). Unknown layers are kept verbatim, so older
  clients never destroy newer data.
- UI contributions (panels, 3D overlays) will use the same registry on the web side when the first
  layer is built.

## Consequences

Adding the device layer later is a new package plus a registry entry; no core schema version bump.
