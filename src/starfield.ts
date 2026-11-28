import * as THREE from 'three';

export interface Starfield {
  points: THREE.Points;
  /** Recenter/wrap the field around the ship so it never runs out. */
  update: (shipPos: THREE.Vector3) => void;
}

/**
 * A backdrop of distant stars that wraps toroidally around the ship.
 * Stars are fixed in world space within a tile and recycle to the far side
 * as you cross an edge — infinite field, but with real parallax so you can
 * feel forward motion.
 */
export function createStarfield(count = 3000, half = 750): Starfield {
  const size = half * 2;
  const base = new Float32Array(count * 3);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();

  for (let i = 0; i < count; i++) {
    base[i * 3] = (Math.random() * 2 - 1) * half;
    base[i * 3 + 1] = (Math.random() * 2 - 1) * half;
    base[i * 3 + 2] = (Math.random() * 2 - 1) * half;

    // Slight blue-to-white variation.
    color.setHSL(0.6, 0.2, 0.7 + Math.random() * 0.3);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  positions.set(base);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.PointsMaterial({
    size: 2,
    sizeAttenuation: false, // constant pixel size = crisp stars
    vertexColors: true,
    transparent: true,
    depthWrite: false,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false; // positions move every frame; skip culling

  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;

  function update(shipPos: THREE.Vector3): void {
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      for (let a = 0; a < 3; a++) {
        const shipComp = a === 0 ? shipPos.x : a === 1 ? shipPos.y : shipPos.z;
        // Wrap (base - ship) into [-half, half), then place relative to ship.
        let d = base[i3 + a] - shipComp;
        d = (((d + half) % size) + size) % size - half;
        arr[i3 + a] = shipComp + d;
      }
    }
    posAttr.needsUpdate = true;
  }

  return { points, update };
}