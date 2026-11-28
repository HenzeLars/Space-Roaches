import * as THREE from 'three';

/**
 * Builds a simple, original low-poly ship out of basic primitives.
 * Forward is -Z (three.js convention). Returns a Group we can move/rotate.
 */
export function createShip(): {
  ship: THREE.Group;
  normalFlame: THREE.Mesh;
  boostFlame: THREE.Mesh;
  rollLeft: THREE.Mesh;
  rollRight: THREE.Mesh;
  pitchUp: THREE.Mesh;
  pitchDown: THREE.Mesh;
} {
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

  // Engine flames (point backward, +Z). Visibility/scale animated from main.
  const normalFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.35, 1.2, 8),
    new THREE.MeshBasicMaterial({
      color: 0xff5522,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  normalFlame.rotation.x = Math.PI / 2; // tip points +Z (backward)
  normalFlame.position.z = 2.2;
  normalFlame.visible = false;
  ship.add(normalFlame);

  const boostFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.6, 3.0, 8),
    new THREE.MeshBasicMaterial({
      color: 0x3fa9ff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  boostFlame.rotation.x = Math.PI / 2;
  boostFlame.position.z = 2.4;
  boostFlame.visible = false;
  ship.add(boostFlame);

  // Small blue RCS puffs that show rotation energy output.
  // flip = true -> tip points down (-Y); false -> tip points up (+Y).
  const rcs = (x: number, y: number, z: number, flip: boolean): THREE.Mesh => {
    const m = new THREE.Mesh(
      new THREE.ConeGeometry(0.12, 0.5, 6),
      new THREE.MeshBasicMaterial({
        color: 0x66ccff,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    m.rotation.x = flip ? Math.PI : 0;
    m.position.set(x, y, z);
    m.visible = false;
    ship.add(m);
    return m;
  };

  const rollLeft = rcs(-1.2, -0.35, 0.4, true); // under left wing, fires down
  const rollRight = rcs(1.2, -0.35, 0.4, true); // under right wing, fires down
  const pitchUp = rcs(0, -0.75, -2.0, true); // nose bottom, fires down -> nose up
  const pitchDown = rcs(0, 0.75, -2.0, false); // nose top, fires up -> nose down

  return { ship, normalFlame, boostFlame, rollLeft, rollRight, pitchUp, pitchDown };
}