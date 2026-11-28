import * as THREE from 'three';
import './style.css';
import { createShip } from './ship';
import { createStarfield } from './starfield';
import { createStarSystem } from './world';
import { createStation } from './station';

// --- Renderer ---
const app = document.querySelector<HTMLDivElement>('#app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
app.appendChild(renderer.domElement);

// --- Scene ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05060a);

// --- Camera ---
const camera = new THREE.PerspectiveCamera(
  70,
  window.innerWidth / window.innerHeight,
  0.1,
  2000,
);

// --- Lights ---
scene.add(new THREE.AmbientLight(0x404060, 1.5));
const sun = new THREE.DirectionalLight(0xffffff, 2.5);
sun.position.set(5, 10, 7);
scene.add(sun);

// --- Ship ---
const { ship, normalFlame, boostFlame, rollLeft, rollRight, pitchUp, pitchDown } =
  createShip();
scene.add(ship);

// --- Starfield backdrop ---
const starfield = createStarfield();
scene.add(starfield.points);

// --- Star system + station ---
scene.add(createStarSystem());
const station = createStation();
station.position.set(0, 0, -100);
scene.add(station);

const STATION_ROT = 0.3; // rad/s around the bay axis (Z)
const STATION_NEAR = 120; // proximity radius
const BODY_R = 60; // body radius (collision)
const BODY_HALF_DEPTH = 30; // body half-depth (collision)
// Bay corridor (must match station.ts): inner 12 x 6, tunnel z -25..30 local.
const BAY_W = 12;
const BAY_H = 6;
const BAY_Z_BACK = -25;
const BAY_Z_FRONT = 30;
const DOCK_DEPTH_FRAC = 0.3; // dock once this fraction (~30%) into the tunnel
const DOCK_DAMAGE = 25; // hull lost on a hard impact
const HULL_MAX = 100;

// --- Input ---
const keys = new Set<string>();
let cockpit = false;
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyC' && !e.repeat) {
    cockpit = !cockpit;
    document.body.classList.toggle('cockpit', cockpit);
  }
  if (docked) {
    if (e.code === 'ArrowDown') {
      setMenuIndex(menuIndex + 1);
      e.preventDefault();
    } else if (e.code === 'ArrowUp') {
      setMenuIndex(menuIndex - 1);
      e.preventDefault();
    } else if (e.code === 'Enter' || e.code === 'Space') {
      activateMenu();
      e.preventDefault();
    }
  }
  keys.add(e.code);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

// --- Mouse look: hold left button + drag to orbit the view around the ship ---
let dragging = false;
let orbitYaw = 0;
let orbitPitch = 0;
const ORBIT_LIMIT = Math.PI / 2 - 0.01;
window.addEventListener('mousedown', (e) => {
  if (e.button === 0) dragging = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) dragging = false;
});
window.addEventListener('mousemove', (e) => {
  if (!dragging) return;
  orbitYaw -= e.movementX * 0.005;
  orbitPitch -= e.movementY * 0.005;
  orbitPitch = Math.max(-ORBIT_LIMIT, Math.min(ORBIT_LIMIT, orbitPitch));
});

// --- Flight tuning (arcade / snappy) ---
const TURN_SPEED = 1.6; // rad per second
const THRUST = 30; // units per second^2
const MAX_SPEED = 80; // units per second
const CAM_FOLLOW = 15; // rotational spring speed; lower = more lag/reveal, higher = tighter
const BOOST_MULT = 2.0; // afterburner multiplier on thrust & top speed
const ENERGY_MAX = 100;
const ENERGY_DRAIN = 45; // energy per second while boosting
const ENERGY_REGEN = 20; // energy per second otherwise
const ROT_RESPONSE = 5; // rotation rubber-band; lower = stretchier spin-up/down
const BOOST_SPOOL_UP = 1.2; // afterburner spool-up per second (burn a moment)
const BOOST_SPOOL_DOWN = 8; // afterburner spool-down per second (cut fast)
const DRAG = 80 / 60; // units/s^2 — bleeds speed so a full-speed coast stops in ~60s

const velocity = new THREE.Vector3();
let energy = ENERGY_MAX;
let boosting = false;
let thrusting = false;
let rollInput = 0;
let pitchInput = 0;
let rollRate = 0; // current roll angular velocity (rad/s)
let pitchRate = 0; // current pitch angular velocity (rad/s)
let boostLevel = 0; // afterburner spool 0..1
let docked = false;
let undockGrace = false; // block re-docking until we leave the bay
let hull = HULL_MAX;
let menuIndex = 0;
const speedEl = document.querySelector<HTMLSpanElement>('#speed')!;
const energyFill = document.querySelector<HTMLDivElement>('#energy-fill')!;
const ckSpeed = document.querySelector<HTMLSpanElement>('#ck-speed')!;
const ckEnergy = document.querySelector<HTMLDivElement>('#ck-energy-fill')!;
const statusEl = document.querySelector<HTMLDivElement>('#status')!;
const hullFill = document.querySelector<HTMLDivElement>('#hull-fill')!;
const ckHull = document.querySelector<HTMLDivElement>('#ck-hull-fill')!;

// --- Station menu interaction ---
const menuItems = Array.from(document.querySelectorAll<HTMLLIElement>('.menu-list li'));
function setMenuIndex(i: number): void {
  menuIndex = (i + menuItems.length) % menuItems.length;
  menuItems.forEach((li, idx) => li.classList.toggle('menu-active', idx === menuIndex));
}
function launch(): void {
  docked = false;
  undockGrace = true;
  document.body.classList.remove('docked');
  // Gentle push back out along the bay axis (station local +Z).
  tmpV.set(0, 0, 1).applyQuaternion(station.quaternion);
  velocity.addScaledVector(tmpV, 15);
}
function activateMenu(): void {
  if (menuIndex === 0) launch(); // "Launch"; other items are placeholders for now
}
menuItems.forEach((li, idx) => {
  li.addEventListener('mouseenter', () => setMenuIndex(idx));
  li.addEventListener('click', () => {
    setMenuIndex(idx);
    activateMenu();
  });
});
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const forward = new THREE.Vector3();
const up = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const camTarget = new THREE.Vector3();
const camDesired = new THREE.Vector3();
const camOffset = new THREE.Vector3();
const camQuat = ship.quaternion.clone(); // camera's own (lagging) orientation
const baseOffset = new THREE.Vector3(0, 4, 12); // behind (+Z) and above the ship
const orbitEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const tmpV = new THREE.Vector3();

function updateFlight(dt: number): void {
  if (docked) {
    velocity.set(0, 0, 0);
    return;
  }

  // Roll (A/D or Left/Right) with a rubbery spin-up/down.
  let roll = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) roll += 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) roll -= 1;
  rollInput = roll;
  const rk = 1 - Math.exp(-ROT_RESPONSE * dt);
  rollRate += (roll * TURN_SPEED - rollRate) * rk;
  if (rollRate !== 0) {
    tmpQuat.setFromAxisAngle(Z_AXIS, rollRate * dt);
    ship.quaternion.multiply(tmpQuat);
  }

  // Pitch (Up/Down) around the ship's local X axis. Pull back (Down) = nose up.
  // Same rubbery spin-up/down as roll.
  let pitch = 0;
  if (keys.has('ArrowDown')) pitch += 1;
  if (keys.has('ArrowUp')) pitch -= 1;
  pitchInput = pitch;
  pitchRate += (pitch * TURN_SPEED - pitchRate) * rk;
  if (pitchRate !== 0) {
    tmpQuat.setFromAxisAngle(X_AXIS, pitchRate * dt);
    ship.quaternion.multiply(tmpQuat);
  }

  // Afterburner (Shift): spool up gradually, cut fast. Scales thrust & top speed.
  const wantBoost = keys.has('ShiftLeft') && energy > 0;
  if (wantBoost) boostLevel = Math.min(1, boostLevel + BOOST_SPOOL_UP * dt);
  else boostLevel = Math.max(0, boostLevel - BOOST_SPOOL_DOWN * dt);
  boosting = boostLevel > 0.01;
  const power = 1 + (BOOST_MULT - 1) * boostLevel;

  // Thrust (W/S) along the ship's forward direction. No strafing.
  forward.set(0, 0, -1).applyQuaternion(ship.quaternion);
  let thrust = 0;
  if (keys.has('KeyW')) thrust += 1;
  if (keys.has('KeyS')) thrust -= 1;
  thrusting = thrust > 0;
  velocity.addScaledVector(forward, thrust * THRUST * power * dt);

  // Energy: drains while burning (scaled by spool), recharges otherwise.
  if (wantBoost) energy = Math.max(0, energy - ENERGY_DRAIN * boostLevel * dt);
  else energy = Math.min(ENERGY_MAX, energy + ENERGY_REGEN * dt);

  // Space drag: bleed speed so the ship coasts to a stop (~60s from full).
  const coastSpeed = velocity.length();
  if (coastSpeed > 0) velocity.setLength(Math.max(0, coastSpeed - DRAG * dt));

  // Clamp top speed. Ease any over-speed back down instead of a hard brake.
  const maxSpeed = MAX_SPEED * power;
  const speed = velocity.length();
  if (speed > maxSpeed) {
    const eased = Math.max(maxSpeed, speed - (speed - maxSpeed) * Math.min(1, dt * 3));
    velocity.setLength(eased);
  }
  ship.position.addScaledVector(velocity, dt);
}

function updateCamera(dt: number): void {
  ship.visible = !cockpit;

  // First-person cockpit: rigidly at the canopy, looking forward, no spring.
  if (cockpit) {
    camOffset.set(0, 0.6, -0.8).applyQuaternion(ship.quaternion);
    camDesired.copy(ship.position).add(camOffset);
    camera.position.copy(camDesired);
    up.copy(Y_AXIS).applyQuaternion(ship.quaternion);
    camera.up.copy(up);
    forward.set(0, 0, -1).applyQuaternion(ship.quaternion);
    camTarget.copy(ship.position).addScaledVector(forward, 10);
    camera.lookAt(camTarget);
    return;
  }

  // Ease the orbit back to center when not dragging.
  if (!dragging) {
    const k = 1 - Math.exp(-4 * dt);
    orbitYaw += (0 - orbitYaw) * k;
    orbitPitch += (0 - orbitPitch) * k;
  }

  // Rotational spring: the camera's ORIENTATION lags the ship, then catches
  // back up. This reveals the ship from top/bottom DURING a pull and returns
  // to the default chase view afterwards. The position is always rigidly
  // behind this lagging orientation, so there's no positional side-swing.
  const follow = 1 - Math.exp(-CAM_FOLLOW * dt);
  camQuat.slerp(ship.quaternion, follow);

  // Base chase offset, rotated by the mouse orbit, then by the camera's
  // (lagging) orientation.
  orbitEuler.set(orbitPitch, orbitYaw, 0);
  camOffset.copy(baseOffset).applyEuler(orbitEuler).applyQuaternion(camQuat);
  camDesired.copy(ship.position).add(camOffset);
  camera.position.copy(camDesired);

  // Roll the view with the camera's orientation; look at the ship itself so
  // it stays the rotation pivot.
  up.copy(Y_AXIS).applyQuaternion(camQuat);
  camera.up.copy(up);
  camTarget.copy(ship.position);
  camera.lookAt(camTarget);
}

// --- Resize / projection ---
// Vertical lens shift: push the rendered image down so the ship sits in the
// lower third, while the rotation pivot stays exactly on the ship.
const SCREEN_SHIFT = 0.08; // fraction of screen height to push content down

function updateProjection(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  camera.setViewOffset(w, h, 0, -Math.round(h * SCREEN_SHIFT), w, h);
}

window.addEventListener('resize', updateProjection);
updateProjection();

// --- Main loop ---
const clock = new THREE.Clock();
function animate(): void {
  const dt = Math.min(clock.getDelta(), 0.05); // clamp big frame gaps
  updateFlight(dt);
  updateCamera(dt);
  starfield.update(ship.position);

  // Engine flames: small red on normal thrust, huge blue on afterburner.
  normalFlame.visible = thrusting && !boosting;
  if (normalFlame.visible) normalFlame.scale.y = 0.9 + Math.random() * 0.2;
  boostFlame.visible = boosting;
  if (boostFlame.visible)
    boostFlame.scale.y = (0.9 + Math.random() * 0.35) * (0.4 + 0.6 * boostLevel);

  // RCS puffs: roll thrusters fire opposite the turn, pitch thrusters at the nose.
  rollLeft.visible = rollInput < 0;
  rollRight.visible = rollInput > 0;
  pitchUp.visible = pitchInput > 0; // nose up -> bottom-firing thruster
  pitchDown.visible = pitchInput < 0; // nose down -> top-firing thruster

  const speed = Math.round(velocity.length());
  const energyPct = `${(energy / ENERGY_MAX) * 100}%`;
  const hullPct = `${(hull / HULL_MAX) * 100}%`;
  speedEl.textContent = String(speed);
  energyFill.style.width = energyPct;
  ckSpeed.textContent = String(speed);
  ckEnergy.style.width = energyPct;
  hullFill.style.width = hullPct;
  ckHull.style.width = hullPct;

  // Station: spin (hold still while you're inside the bay), proximity + collision.
  tmpV.copy(ship.position);
  station.worldToLocal(tmpV);
  const inBay =
    Math.abs(tmpV.x) < BAY_W / 2 &&
    Math.abs(tmpV.y) < BAY_H / 2 &&
    tmpV.z > BAY_Z_BACK &&
    tmpV.z < BAY_Z_FRONT;

  if (!docked && !inBay) station.rotation.z += STATION_ROT * dt;
  station.updateMatrixWorld();
  const dist = ship.position.distanceTo(station.position);

  // Recompute local coords after the (possible) rotation.
  tmpV.copy(ship.position);
  station.worldToLocal(tmpV);
  const radial = Math.hypot(tmpV.x, tmpV.y);
  const inBody = radial < BODY_R && Math.abs(tmpV.z) < BODY_HALF_DEPTH;

  // Dock once you're ~30% into the tunnel — any orientation.
  const dockZ = BAY_Z_FRONT - DOCK_DEPTH_FRAC * (BAY_Z_FRONT - BAY_Z_BACK);
  if (!docked && !undockGrace && inBay && tmpV.z < dockZ) {
    docked = true;
    velocity.set(0, 0, 0);
    setMenuIndex(0);
    document.body.classList.add('docked');
  }
  // Re-arm docking once we've left the bay.
  if (undockGrace && !inBay) undockGrace = false;

  if (!docked && !inBay && inBody) {
    // Push radially outward (in local space) to just outside the hull.
    const r = Math.max(radial, 0.0001);
    const s = (BODY_R + 2) / r;
    tmpV.x *= s;
    tmpV.y *= s;
    ship.position.copy(tmpV.applyMatrix4(station.matrixWorld));
    // Hard impact -> bounce + hull damage.
    const impact = velocity.length();
    velocity.multiplyScalar(-0.3);
    if (impact > 12) hull = Math.max(0, hull - DOCK_DAMAGE);
  }

  statusEl.textContent = docked
    ? 'DOCKED'
    : inBay
      ? 'DOCKING…'
      : dist < STATION_NEAR
        ? 'STATION NEAR'
        : '';

  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
animate();