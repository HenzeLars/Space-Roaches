import * as THREE from 'three';

/**
 * Original rotating station: a huge beveled-cube body (octagonal prism = cube
 * with cut corners) with a rectangular flight bay (2x wider than tall) that is
 * a real hole through the body — the tunnel goes IN, not glued on. A back wall
 * caps it into a dead-end. The whole thing spins around Z (the bay axis), so
 * you must roll to match the rectangle to fly in.
 *
 * Bay inner size (12 x 6) and tunnel z-range must match BAY_* / BODY_* in main.
 */
export function createStation(): THREE.Group {
  const station = new THREE.Group();

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x8b93a1,
    flatShading: true,
    metalness: 0.4,
    roughness: 0.55,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x232833,
    flatShading: true,
    metalness: 0.2,
    roughness: 0.9,
  });
  const bayLightMat = new THREE.MeshBasicMaterial({ color: 0x5cffb0 });

  const innerW = 12;
  const innerH = 6;
  const R = 60; // body radius
  const halfDepth = 30; // body half-depth
  const backZ = -25; // back wall (caps the tunnel)

  // Beveled body: octagonal prism with a rectangular hole through it.
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI / 4) * i + Math.PI / 8;
    const x = Math.cos(a) * R;
    const y = Math.sin(a) * R;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const hw = innerW / 2;
  const hh = innerH / 2;
  const hole = new THREE.Path();
  hole.moveTo(-hw, -hh);
  hole.lineTo(-hw, hh);
  hole.lineTo(hw, hh);
  hole.lineTo(hw, -hh);
  hole.closePath();
  shape.holes.push(hole);

  const bodyGeo = new THREE.ExtrudeGeometry(shape, {
    depth: halfDepth * 2,
    bevelEnabled: false,
  });
  bodyGeo.center();
  station.add(new THREE.Mesh(bodyGeo, hullMat));

  // Back wall to cap the tunnel into a dead end.
  const back = new THREE.Mesh(
    new THREE.BoxGeometry(innerW + 2, innerH + 2, 2),
    darkMat,
  );
  back.position.set(0, 0, backZ);
  station.add(back);

  // Glowing rectangular rim around the front opening (z = +halfDepth).
  const rimZ = halfDepth + 0.2;
  const strip = (w: number, h: number, x: number, y: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.4), bayLightMat);
    m.position.set(x, y, rimZ);
    station.add(m);
  };
  const t = 0.4;
  strip(innerW + t * 2, t, 0, hh + t / 2); // top
  strip(innerW + t * 2, t, 0, -hh - t / 2); // bottom
  strip(t, innerH + t * 2, hw + t / 2, 0); // right
  strip(t, innerH + t * 2, -hw - t / 2, 0); // left

  // --- Hangar interior: dark lining, ribs, runway lights ---
  const len = halfDepth - backZ; // tunnel length
  const zMid = (halfDepth + backZ) / 2;
  const liner = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), darkMat);
    m.position.set(x, y, z);
    station.add(m);
  };
  liner(innerW, 0.2, len, 0, hh - 0.1, zMid); // ceiling
  liner(innerW, 0.2, len, 0, -hh + 0.1, zMid); // floor
  liner(0.2, innerH, len, hw - 0.1, 0, zMid); // right
  liner(0.2, innerH, len, -hw + 0.1, 0, zMid); // left

  // Structural ribs (rectangular rings) along the tunnel.
  const rib = (z: number) => {
    const t = 0.3;
    const mk = (w: number, h: number, x: number, y: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 1.2), hullMat);
      m.position.set(x, y, z);
      station.add(m);
    };
    mk(innerW + t * 2, t, 0, hh);
    mk(innerW + t * 2, t, 0, -hh);
    mk(t, innerH, hw, 0);
    mk(t, innerH, -hw, 0);
  };
  [20, 5, -10, -20].forEach(rib);

  // Runway lights along the top edges.
  const lightStrip = (x: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, len - 2), bayLightMat);
    m.position.set(x, hh - 0.4, zMid);
    station.add(m);
  };
  lightStrip(hw - 0.6);
  lightStrip(-hw + 0.6);

  return station;
}