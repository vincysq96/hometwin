import type { HomeGeometry, LayerData } from '@hometwin/scene-schema';

/** A plugin-owned layer (ADR 0014). The core never interprets `data`. */
export interface LayerPlugin {
  id: string;
  version: number;
  validate(data: Record<string, unknown>): boolean;
  /** Upgrades data written by an older layer version. */
  migrate?(data: Record<string, unknown>, fromVersion: number): Record<string, unknown>;
}

const ID = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/;

export class LayerRegistry {
  private readonly plugins = new Map<string, LayerPlugin>();

  register(plugin: LayerPlugin): void {
    if (!ID.test(plugin.id)) throw new Error(`Invalid layer id "${plugin.id}"`);
    if (this.plugins.has(plugin.id)) throw new Error(`Layer "${plugin.id}" already registered`);
    this.plugins.set(plugin.id, plugin);
  }

  get(id: string): LayerPlugin | undefined {
    return this.plugins.get(id);
  }

  /**
   * Returns the layers of a geometry upgraded to the registered plugin versions. Unknown layers and
   * layers newer than the plugin are kept verbatim (never dropped). Invalid known layers throw.
   */
  normalise(geometry: HomeGeometry): NonNullable<HomeGeometry['layers']> {
    const out: Record<string, LayerData> = {};
    for (const [id, layer] of Object.entries(geometry.layers ?? {})) {
      const plugin = this.plugins.get(id);
      if (!plugin || layer.layerVersion >= plugin.version) {
        if (plugin && layer.layerVersion === plugin.version && !plugin.validate(layer.data)) {
          throw new Error(`Layer "${id}" data is invalid`);
        }
        out[id] = layer;
        continue;
      }
      if (!plugin.migrate)
        throw new Error(`Layer "${id}" v${layer.layerVersion} needs a migration`);
      const data = plugin.migrate(layer.data, layer.layerVersion);
      if (!plugin.validate(data)) throw new Error(`Layer "${id}" migration produced invalid data`);
      out[id] = { layerVersion: plugin.version, data };
    }
    return out;
  }
}
