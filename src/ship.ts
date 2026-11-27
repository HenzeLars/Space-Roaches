import * as THREE from 'three';

/**
 * Builds a simple, original low-poly ship out of basic primitives.
 * Forward is -Z (three.js convention). Returns a Group we can move/rotate.
 */
export function createShip(): THREE.Group {
  const ship = new THREE.Group();

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    flatShading: true,
    metalness: 0.3,
    roughness: 0.6,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xff7043,
    flatShading: true,
    metalness: 0.2,
    roughness: 0.5,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1b2a4a,
    flatShading: true,
    metalness: 0.6,
    roughness: 0.2,
  });

  // Fuselage (tapered 6-sided tube along Z)
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 4, 6), hullMat);
  body.rotation.x = Math.PI / 2;
  ship.add(body);

  // Nose cone (points forward, -Z)
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.6, 6), accentMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -2.8;
  ship.add(nose);

  // Cockpit canopy
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), glassMat);
  canopy.scale.set(1, 0.6, 1.4);
  canopy.position.set(0, 0.5, -0.8);
  ship.add(canopy);

  // Main wing
  const wing = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.15, 1.4), hullMat);
  wing.position.z = 0.4;
  ship.add(wing);

  // Tail fin
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.2, 1.2), accentMat);
  fin.position.set(0, 0.6, 1.6);
  ship.add(fin);

  return ship;
}