import * as THREE from 'three';
import './style.css';
import { createShip } from './ship';
import { createStarfield } from './starfield';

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
const ship = createShip();
scene.add(ship);

// --- Starfield backdrop ---
const starfield = createStarfield();
scene.add(starfield.points);

// --- Input ---
const keys = new Set<string>();
window.addEventListener('keydown', (e) => keys.add(e.code));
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

const velocity = new THREE.Vector3();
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

function updateFlight(dt: number): void {
  // Roll (A/D) around the ship's forward axis.
  let roll = 0;
  if (keys.has('KeyA')) roll += 1;
  if (keys.has('KeyD')) roll -= 1;
  if (roll !== 0) {
    tmpQuat.setFromAxisAngle(Z_AXIS, roll * TURN_SPEED * dt);
    ship.quaternion.multiply(tmpQuat);
  }

  // Pitch (Up/Down) around the ship's local X axis.
  // Pull back (Down) = nose up, like every plane sim.
  let pitch = 0;
  if (keys.has('ArrowDown')) pitch += 1;
  if (keys.has('ArrowUp')) pitch -= 1;
  if (pitch !== 0) {
    tmpQuat.setFromAxisAngle(X_AXIS, pitch * TURN_SPEED * dt);
    ship.quaternion.multiply(tmpQuat);
  }

  // Thrust (W/S) along the ship's forward direction. No strafing.
  forward.set(0, 0, -1).applyQuaternion(ship.quaternion);
  let thrust = 0;
  if (keys.has('KeyW')) thrust += 1;
  if (keys.has('KeyS')) thrust -= 1;
  velocity.addScaledVector(forward, thrust * THRUST * dt);

  // Clamp top speed. No auto-brake — momentum drifts (spacey, but arcade).
  if (velocity.length() > MAX_SPEED) velocity.setLength(MAX_SPEED);
  ship.position.addScaledVector(velocity, dt);
}

function updateCamera(dt: number): void {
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
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
animate();