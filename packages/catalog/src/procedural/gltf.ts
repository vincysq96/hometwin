import { Document } from '@gltf-transform/core';
import { merge, type Mesh } from './kit.ts';
import { MATERIALS, srgbToLinear, type MaterialName } from './materials.ts';

/** A piece of a model: a mesh and the material it is made of. */
export interface Part {
  material: MaterialName;
  mesh: Mesh;
}

/**
 * Turns parts into a glTF document: one node, one mesh, one primitive per material (parts of the
 * same material are merged, so draw calls stay low).
 */
export function toDocument(name: string, parts: readonly Part[]): Document {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const mesh = doc.createMesh(name);
  const byMaterial = new Map<MaterialName, Mesh[]>();
  for (const p of parts) {
    if (p.mesh.indices.length === 0) continue;
    byMaterial.set(p.material, [...(byMaterial.get(p.material) ?? []), p.mesh]);
  }
  for (const [matName, meshes] of [...byMaterial].sort(([a], [b]) => a.localeCompare(b))) {
    const m = merge(meshes);
    const spec = MATERIALS[matName];
    const opacity = 'opacity' in spec ? spec.opacity : 1;
    const material = doc
      .createMaterial(matName)
      .setBaseColorFactor([...srgbToLinear(spec.color), opacity])
      .setMetallicFactor(spec.metallic)
      .setRoughnessFactor(spec.roughness);
    if (opacity < 1) material.setAlphaMode('BLEND');
    const position = doc
      .createAccessor()
      .setType('VEC3')
      .setArray(new Float32Array(m.positions))
      .setBuffer(buffer);
    const normal = doc
      .createAccessor()
      .setType('VEC3')
      .setArray(new Float32Array(m.normals))
      .setBuffer(buffer);
    const count = m.positions.length / 3;
    const indices = doc
      .createAccessor()
      .setType('SCALAR')
      .setArray(count > 65535 ? new Uint32Array(m.indices) : new Uint16Array(m.indices))
      .setBuffer(buffer);
    mesh.addPrimitive(
      doc
        .createPrimitive()
        .setAttribute('POSITION', position)
        .setAttribute('NORMAL', normal)
        .setIndices(indices)
        .setMaterial(material),
    );
  }
  const node = doc.createNode(name).setMesh(mesh);
  doc.createScene(name).addChild(node);
  return doc;
}
