import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
// merge the plain meshes directly under parent into one mesh per material and
// shadow setting, baking in their local transforms. children that are groups,
// instanced, or invisible are left alone.
export function mergeChildren(parent) {
    const buckets = new Map();
    parent.updateMatrixWorld(true);
    for (const o of parent.children) {
        if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh)
            continue;
        const mat = o.material;
        if (Array.isArray(o.material) || !mat.visible)
            continue;
        let geo = o.geometry.clone().applyMatrix4(o.matrix);
        if (geo.index)
            geo = geo.toNonIndexed();
        for (const name of Object.keys(geo.attributes))
            if (!["position", "normal", "uv"].includes(name))
                geo.deleteAttribute(name);
        if (!geo.getAttribute("normal"))
            geo.computeVertexNormals();
        const key = `${mat.uuid}|${o.castShadow}|${Object.keys(geo.attributes).sort().join(",")}`;
        const b = buckets.get(key) ?? { mat, cast: o.castShadow, geos: [], meshes: [] };
        b.geos.push(geo);
        b.meshes.push(o);
        buckets.set(key, b);
    }
    for (const b of buckets.values()) {
        if (b.meshes.length < 2)
            continue;
        const merged = mergeGeometries(b.geos);
        if (!merged)
            continue;
        for (const m of b.meshes)
            parent.remove(m);
        const mesh = new THREE.Mesh(merged, b.mat);
        mesh.castShadow = b.cast;
        mesh.receiveShadow = true;
        parent.add(mesh);
    }
}
