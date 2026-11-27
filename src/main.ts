import * as THREE from 'three';
import './style.css';
import { createShip } from './ship';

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

// --- Input ---
const keys = new Set<string>();
window.addEventListener('keydown', (e) => keys.add(e.code));
window.addEventListener('keyup', (e) => keys.delete(e.code));

// --- Flight tuning (arcade / snappy) ---
const TURN_SPEED = 1.6; // rad per second
const THRUST = 30; // units per second^2
const MAX_SPEED = 80; // units per second

const velocity = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const forward = new THREE.Vector3();
const up = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const camTarget = new THREE.Vector3();
const camDesired = new THREE.Vector3();

function updateFlight(dt: number): void {
  // Roll (A/D) around the ship's forward axis.
  let roll = 0;
  if (keys.has('KeyA')) roll += 1;
  if (keys.has('KeyD')) roll -= 1;
  if (roll !== 0) {
    tmpQuat.setFromAxisAngle(Z_AXIS, roll * TURN_SPEED * dt);
    ship.quaternion.multiply(tmpQuat);
  }

  // Pitch (Up/Down) around the ship's local X axis — nose up / down.
  let pitch = 0;
  if (keys.has('ArrowUp')) pitch += 1;
  if (keys.has('ArrowDown')) pitch -= 1;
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

function updateCamera(): void {
  forward.set(0, 0, -1).applyQuaternion(ship.quaternion);
  up.copy(Y_AXIS).applyQuaternion(ship.quaternion);
  camDesired.copy(ship.position).addScaledVector(forward, -12).addScaledVector(up, 4);
  camera.position.lerp(camDesired, 0.1);
  camTarget.copy(ship.position).addScaledVector(forward, 6);
  camera.lookAt(camTarget);
}

// --- Resize ---
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Main loop ---
const clock = new THREE.Clock();
function animate(): void {
  const dt = Math.min(clock.getDelta(), 0.05); // clamp big frame gaps
  updateFlight(dt);
  updateCamera();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
animate();