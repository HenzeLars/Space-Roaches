import * as THREE from 'three';

/** A sun and a couple of low-poly planets for the first star system. */
export function createStarSystem(): THREE.Group {
  const system = new THREE.Group();

  // Sun (bright, unlit so it reads as a glowing ball).
  const sun = new THREE.Mesh(
    new THREE.IcosahedronGeometry(40, 1),
    new THREE.MeshBasicMaterial({ color: 0xffdd66 }),
  );
  sun.position.set(0, 0, -500);
  system.add(sun);

  // Planet 1 — blue.
  const p1 = new THREE.Mesh(
    new THREE.IcosahedronGeometry(25, 1),
    new THREE.MeshStandardMaterial({ color: 0x3f7fbf, flatShading: true, roughness: 0.85 }),
  );
  p1.position.set(150, 30, -320);
  system.add(p1);

  // Planet 2 — rust.
  const p2 = new THREE.Mesh(
    new THREE.IcosahedronGeometry(14, 1),
    new THREE.MeshStandardMaterial({ color: 0xbf6f3f, flatShading: true, roughness: 0.85 }),
  );
  p2.position.set(-170, -40, -260);
  system.add(p2);

  return system;
}