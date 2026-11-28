import * as THREE from 'three';
import type { StarSystem, Economy } from './galaxy';

const ECONOMY_COLOR: Record<Economy, number> = {
  agricultural: 0x7bd66b,
  industrial: 0xff8844,
  rich: 0xffd766,
  poor: 0xb08050,
  tech: 0x66d9ff,
};

/** A sun and a couple of low-poly planets, tinted by the current system. */
export function createStarSystem(system?: StarSystem): THREE.Group {
  const group = new THREE.Group();
  const sunColor = system ? ECONOMY_COLOR[system.economy] : 0xffdd66;

  // Sun (bright, unlit so it reads as a glowing ball).
  const sun = new THREE.Mesh(
    new THREE.IcosahedronGeometry(40, 1),
    new THREE.MeshBasicMaterial({ color: sunColor }),
  );
  sun.position.set(0, 0, -500);
  group.add(sun);

  // Planet 1 — tinted by tech level (hue-ish via economy blend).
  const p1 = new THREE.Mesh(
    new THREE.IcosahedronGeometry(25, 1),
    new THREE.MeshStandardMaterial({ color: system ? ECONOMY_COLOR[system.economy] : 0x3f7fbf, flatShading: true, roughness: 0.85 }),
  );
  p1.position.set(150, 30, -320);
  group.add(p1);

  // Planet 2 — rust.
  const p2 = new THREE.Mesh(
    new THREE.IcosahedronGeometry(14, 1),
    new THREE.MeshStandardMaterial({ color: 0xbf6f3f, flatShading: true, roughness: 0.85 }),
  );
  p2.position.set(-170, -40, -260);
  group.add(p2);

  return group;
}