// Shared zero-overhead soft radial contact shadow disc for characters, enemies, and bosses.
import * as THREE from "three";

let sharedGeo: THREE.PlaneGeometry | null = null;
let sharedMat: THREE.MeshBasicMaterial | null = null;

function ensureContactShadowAssets(): { geo: THREE.PlaneGeometry; mat: THREE.MeshBasicMaterial } {
  if (!sharedGeo) {
    sharedGeo = new THREE.PlaneGeometry(1, 1);
    sharedGeo.rotateX(-Math.PI / 2);
  }
  if (!sharedMat) {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext("2d")!;
    const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
    grad.addColorStop(0, "rgba(5,3,10,0.58)");
    grad.addColorStop(0.55, "rgba(5,3,10,0.28)");
    grad.addColorStop(1, "rgba(5,3,10,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    sharedMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
  }
  return { geo: sharedGeo, mat: sharedMat };
}

/** Creates a lightweight radial contact shadow mesh referencing shared static geometry & texture. */
export function createContactShadow(radius = 0.65, yOffset = 0.025): THREE.Mesh {
  const { geo, mat } = ensureContactShadowAssets();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "contact_shadow";
  mesh.scale.set(radius * 2, 1, radius * 2);
  mesh.position.y = yOffset;
  mesh.renderOrder = 1;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}
