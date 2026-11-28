import * as THREE from 'three';
import './style.css';
import { createShip } from './ship';
import { createStarfield } from './starfield';
import { createStarSystem } from './world';
import { createStation } from './station';
import { generateGalaxy, GALAXY_RADIUS } from './galaxy';
import { generateMarket, type MarketListing } from './trade';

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

// --- Galaxy state (seeded, save/load) ---
const SAVE_KEY = 'space-roaches-save';
const GALAXY_COUNT = 64;
let galaxySeed = (Math.random() * 1e9) | 0;
let galaxy = generateGalaxy(GALAXY_COUNT, galaxySeed);
let currentId = 0;
let jumpTarget: number | null = null;

// --- Star system + station ---
let world = createStarSystem(galaxy[currentId]);
scene.add(world);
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
const FUEL_MAX = 10; // separate fuel tank (not cargo)

// --- Input ---
const keys = new Set<string>();
let cockpit = false;
window.addEventListener('keydown', (e) => {
  if (jumping) return;
  if (marketOpen) {
    if (e.code === 'Escape') closeMarket();
    return;
  }
  if (e.code === 'KeyC' && !e.repeat) {
    cockpit = !cockpit;
    document.body.classList.toggle('cockpit', cockpit);
  }
  if (e.code === 'KeyM' && !e.repeat) {
    toggleMap();
  }
  if (mapOpen && e.code === 'Enter' && jumpTarget !== null) {
    doJump(jumpTarget);
    e.preventDefault();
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
let mapOpen = false;
let credits = 1000;
let fuel = FUEL_MAX;
const cargoCapacity = 20;
const cargo: Record<string, number> = {};
let marketOpen = false;
let market: MarketListing[] = [];
const speedEl = document.querySelector<HTMLSpanElement>('#speed')!;
const creditsEl = document.querySelector<HTMLSpanElement>('#credits')!;
const energyFill = document.querySelector<HTMLDivElement>('#energy-fill')!;
const ckSpeed = document.querySelector<HTMLSpanElement>('#ck-speed')!;
const ckEnergy = document.querySelector<HTMLDivElement>('#ck-energy-fill')!;
const statusEl = document.querySelector<HTMLDivElement>('#status')!;
const hullFill = document.querySelector<HTMLDivElement>('#hull-fill')!;
const ckHull = document.querySelector<HTMLDivElement>('#ck-hull-fill')!;
const jumpFill = document.querySelector<HTMLDivElement>('#jump-fill')!;
const ckJump = document.querySelector<HTMLDivElement>('#ck-jump-fill')!;
const mapJump = document.querySelector<HTMLDivElement>('#map-jump-fill')!;
const fuelFill = document.querySelector<HTMLDivElement>('#fuel-fill')!;
const ckFuel = document.querySelector<HTMLDivElement>('#ck-fuel-fill')!;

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
  if (menuIndex === 0) launch();
  else if (menuIndex === 1) openMarket();
}
menuItems.forEach((li, idx) => {
  li.addEventListener('mouseenter', () => setMenuIndex(idx));
  li.addEventListener('click', () => {
    setMenuIndex(idx);
    activateMenu();
  });
});

// --- Galaxy map + hyperspace + save/load ---
const mapCanvas = document.querySelector<HTMLCanvasElement>('#map-canvas')!;
const mapCtx = mapCanvas.getContext('2d')!;
const mapInfo = document.querySelector<HTMLDivElement>('#map-info')!;
const mapRecharge = document.querySelector<HTMLSpanElement>('#map-recharge')!;

function rebuildWorld(): void {
  scene.remove(world);
  world = createStarSystem(galaxy[currentId]);
  scene.add(world);
}

function resizeMap(): void {
  const dpr = Math.min(window.devicePixelRatio, 2);
  const w = mapCanvas.clientWidth || 1;
  const h = mapCanvas.clientHeight || 1;
  mapCanvas.width = Math.floor(w * dpr);
  mapCanvas.height = Math.floor(h * dpr);
  mapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function mapScale(): { cx: number; cy: number; s: number } {
  const w = mapCanvas.clientWidth || 1;
  const h = mapCanvas.clientHeight || 1;
  return { cx: w / 2, cy: h / 2, s: Math.min(w, h) / (GALAXY_RADIUS * 2 + 12) };
}

function drawMap(): void {
  const w = mapCanvas.clientWidth || 1;
  const h = mapCanvas.clientHeight || 1;
  mapCtx.clearRect(0, 0, w, h);
  mapCtx.fillStyle = '#05060a';
  mapCtx.fillRect(0, 0, w, h);

  const { cx, cy, s } = mapScale();
  mapCtx.strokeStyle = 'rgba(80,120,200,0.15)';
  mapCtx.beginPath();
  mapCtx.arc(cx, cy, GALAXY_RADIUS * s, 0, Math.PI * 2);
  mapCtx.stroke();

  for (const sys of galaxy) {
    const px = cx + sys.x * s;
    const py = cy + sys.y * s;
    const isCurrent = sys.id === currentId;
    const isTarget = sys.id === jumpTarget;
    mapCtx.beginPath();
    mapCtx.arc(px, py, isCurrent ? 5 : 3, 0, Math.PI * 2);
    mapCtx.fillStyle = isCurrent ? '#5cffb0' : isTarget ? '#ffd27f' : '#3fa9ff';
    mapCtx.fill();
    if (isCurrent || isTarget) {
      mapCtx.strokeStyle = '#ffffff';
      mapCtx.lineWidth = 1.5;
      mapCtx.stroke();
    }
  }
}

function jumpCost(toId: number): number {
  const a = galaxy[currentId];
  const b = galaxy[toId];
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  const D = GALAXY_RADIUS * 2; // map diameter
  if (d > 0.8 * D) return 3; // crossing >80% of the map
  if (d > D / 3) return 2; // more than a third
  return 1;
}

function updateMapInfo(): void {
  if (jumpTarget === null) {
    mapInfo.textContent = 'Select a system';
    return;
  }
  const sys = galaxy[jumpTarget];
  const costLine =
    sys.id === currentId ? 'Current system' : `Jump cost: ${jumpCost(sys.id)} fuel`;
  mapInfo.textContent =
    `${sys.name}  ·  ${sys.economy}  ·  ${sys.government}\n` +
    `Tech ${sys.techLevel}  ·  Danger ${sys.danger}\n` +
    `${sys.description}\n\n${costLine}  ·  [Enter] Jump`;
}

function toggleMap(): void {
  mapOpen = !mapOpen;
  document.body.classList.toggle('map', mapOpen);
  if (mapOpen) {
    resizeMap();
    updateMapInfo();
    drawMap();
  }
}

// --- Hyperspace jump animation + cooldown ---
const JUMP_COOLDOWN = 180; // seconds (3 min) between jumps
let jumpCd = 0;
let jumping = false;
let jumpPhase = 0; // 0 align, 1 open, 2 fly, 3 done
let jumpT = 0;
let jumpTargetId = 0;
const jumpDir = new THREE.Vector3();
const jumpQuat = new THREE.Quaternion();
const jumpRel = new THREE.Vector3();
const JUMP_FROM = new THREE.Vector3(0, 0, -1);
const JUMP_FACE = new THREE.Vector3(0, 0, 1);

function createPortal(): THREE.Group {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(10, 1, 8, 32),
    new THREE.MeshBasicMaterial({ color: 0x66e0ff }),
  );
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(9.5, 32),
    new THREE.MeshBasicMaterial({
      color: 0x3a66ff,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  g.add(ring, disc);
  g.visible = false;
  return g;
}
const portal = createPortal();
scene.add(portal);

function fmtTime(s: number): string {
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  return `${m}:${ss.toString().padStart(2, '0')}`;
}

function updateJump(dt: number): void {
  jumpT += dt;
  if (jumpPhase === 0) {
    // Turn to face the portal.
    jumpQuat.setFromUnitVectors(JUMP_FROM, jumpDir);
    ship.quaternion.slerp(jumpQuat, 1 - Math.exp(-6 * dt));
    if (jumpT > 1.0) {
      jumpPhase = 1;
      jumpT = 0;
    }
  } else if (jumpPhase === 1) {
    // Portal opens.
    const k = Math.min(1, jumpT / 0.7);
    portal.scale.setScalar(k);
    if (k >= 1) {
      jumpPhase = 2;
      jumpT = 0;
    }
  } else if (jumpPhase === 2) {
    // Fly through.
    const speed = 40 + jumpT * 140;
    ship.position.addScaledVector(jumpDir, speed * dt);
    jumpRel.copy(ship.position).sub(portal.position);
    if (jumpRel.dot(jumpDir) > 0) {
      currentId = jumpTargetId;
      rebuildWorld();
      save();
      jumpPhase = 3;
      jumpT = 0;
    }
  } else {
    // Portal closes, control returns.
    portal.scale.setScalar(Math.max(0.001, 1 - jumpT / 0.5));
    if (jumpT > 0.6) {
      jumping = false;
      portal.visible = false;
      jumpCd = JUMP_COOLDOWN;
      velocity.set(0, 0, 0);
    }
  }
}

function doJump(id: number): void {
  if (jumping) return;
  if (jumpCd > 0) {
    mapInfo.textContent = `Jump drive cooling down: ${fmtTime(jumpCd)}`;
    drawMap();
    return;
  }
  const cost = jumpCost(id);
  if (fuel < cost) {
    mapInfo.textContent = `Need ${cost} fuel for this jump (have ${fuel})`;
    drawMap();
    return;
  }
  if (id === currentId) {
    mapInfo.textContent = 'Already in this system';
    drawMap();
    return;
  }
  jumpTargetId = id;
  jumping = true;
  jumpPhase = 0;
  jumpT = 0;
  fuel -= cost; // each jump burns fuel by distance

  // Turn away from the station (toward open space) and open a portal ahead.
  jumpDir.copy(ship.position).sub(station.position);
  if (jumpDir.lengthSq() < 1) jumpDir.set(0, 0, -1);
  jumpDir.normalize();
  portal.position.copy(ship.position).addScaledVector(jumpDir, 80);
  portal.quaternion.setFromUnitVectors(JUMP_FACE, jumpDir);
  portal.scale.setScalar(0.001);
  portal.visible = true;

  jumpTarget = null;
  mapOpen = false;
  document.body.classList.remove('map');
}

mapCanvas.addEventListener('click', (e) => {
  const rect = mapCanvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const { cx, cy, s } = mapScale();
  let best = -1;
  let bestD = 14;
  for (const sys of galaxy) {
    const d = Math.hypot(cx + sys.x * s - mx, cy + sys.y * s - my);
    if (d < bestD) {
      bestD = d;
      best = sys.id;
    }
  }
  if (best >= 0) {
    jumpTarget = best;
    updateMapInfo();
    drawMap();
  }
});

function save(): void {
  try {
    localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({ seed: galaxySeed, currentId, hull, credits, cargo, fuel }),
    );
  } catch {
    /* ignore quota/private-mode errors */
  }
}

function load(): void {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as {
      seed?: number;
      currentId?: number;
      hull?: number;
      credits?: number;
      cargo?: Record<string, number>;
      fuel?: number;
    };
    if (typeof data.seed === 'number') {
      galaxySeed = data.seed;
      galaxy = generateGalaxy(GALAXY_COUNT, galaxySeed);
    }
    if (typeof data.currentId === 'number') currentId = data.currentId;
    if (typeof data.hull === 'number') hull = data.hull;
    if (typeof data.credits === 'number') credits = data.credits;
    if (typeof data.fuel === 'number') fuel = data.fuel;
    if (data.cargo) Object.assign(cargo, data.cargo);
    rebuildWorld();
  } catch {
    /* corrupt save -> ignore */
  }
}

load();

// --- Trading / market ---
function cargoUsed(): number {
  let n = 0;
  for (const k in cargo) n += cargo[k];
  return n;
}

function openMarket(): void {
  market = generateMarket(galaxy[currentId], galaxySeed);
  marketOpen = true;
  document.body.classList.add('market');
  renderMarket();
}

function closeMarket(): void {
  marketOpen = false;
  document.body.classList.remove('market');
}

function trade(id: string, buy: boolean): void {
  const l = market.find((x) => x.commodity.id === id);
  if (!l) return;
  const sell = Math.max(1, Math.floor(l.price * 0.9)); // sell 10% below buy

  // Fuel trades from the tank, never from cargo.
  if (id === 'fuel') {
    if (buy) {
      if (fuel >= FUEL_MAX || credits < l.price || l.quantity <= 0) return;
      credits -= l.price;
      fuel++;
      l.quantity--;
    } else {
      if (fuel <= 0) return;
      credits += sell;
      fuel--;
      l.quantity++;
    }
    renderMarket();
    save();
    return;
  }

  const have = cargo[id] || 0;
  if (buy) {
    if (l.quantity <= 0 || credits < l.price || cargoUsed() >= cargoCapacity) return;
    credits -= l.price;
    cargo[id] = have + 1;
    l.quantity--;
  } else {
    if (have <= 0) return;
    credits += sell;
    cargo[id] = have - 1;
    l.quantity++;
  }
  renderMarket();
  save();
}

function renderMarket(): void {
  const sys = galaxy[currentId];
  const info = document.querySelector<HTMLDivElement>('#market-info')!;
  let cheap = market[0];
  let pricey = market[0];
  for (const l of market) {
    if (l.price / l.commodity.basePrice < cheap.price / cheap.commodity.basePrice) cheap = l;
    if (l.price / l.commodity.basePrice > pricey.price / pricey.commodity.basePrice) pricey = l;
  }
  info.textContent =
    `${sys.name}  ·  ${sys.economy}  ·  ${sys.government}\n` +
    `Tech ${sys.techLevel}  ·  Danger ${sys.danger}\n` +
    `${sys.description}\n` +
    `Cheap here: ${cheap.commodity.name}  ·  Pricey: ${pricey.commodity.name}`;

  const rows = document.querySelector<HTMLTableSectionElement>('#market-rows')!;
  rows.innerHTML = '';
  for (const l of market) {
    const owned = l.commodity.id === 'fuel' ? fuel : cargo[l.commodity.id] || 0;
    const sell = Math.max(1, Math.floor(l.price * 0.9));
    const ratio = l.price / l.commodity.basePrice;
    const cls = ratio < 0.9 ? 'price-good' : ratio > 1.1 ? 'price-bad' : '';
    const tr = document.createElement('tr');
    tr.innerHTML =
      `<td>${l.commodity.name}</td>` +
      `<td class="${cls}">${l.price} cr</td>` +
      `<td class="${cls}">${sell} cr</td>` +
      `<td>${l.commodity.basePrice} cr</td>` +
      `<td>${owned}</td>` +
      `<td>${l.quantity}</td>` +
      `<td><button data-buy="${l.commodity.id}">Buy</button> ` +
      `<button data-sell="${l.commodity.id}">Sell</button></td>`;
    rows.appendChild(tr);
  }
  rows.querySelectorAll<HTMLButtonElement>('button[data-buy]').forEach((b) => {
    b.onclick = () => trade(b.dataset.buy!, true);
  });
  rows.querySelectorAll<HTMLButtonElement>('button[data-sell]').forEach((b) => {
    b.onclick = () => trade(b.dataset.sell!, false);
  });
  const status = document.querySelector<HTMLDivElement>('#market-status')!;
  status.textContent = `${credits} cr  ·  Cargo ${cargoUsed()}/${cargoCapacity}`;
}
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
  if (docked || mapOpen || marketOpen) {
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
  if (mapOpen) {
    resizeMap();
    drawMap();
  }
}

window.addEventListener('resize', updateProjection);
updateProjection();

// --- Main loop ---
const clock = new THREE.Clock();
function animate(): void {
  const dt = Math.min(clock.getDelta(), 0.05); // clamp big frame gaps
  if (jumpCd > 0) jumpCd = Math.max(0, jumpCd - dt);
  if (jumping) updateJump(dt);
  else updateFlight(dt);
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
  const jumpPct = `${(jumpCd / JUMP_COOLDOWN) * 100}%`; // drains as it cools
  const fuelPct = `${(fuel / FUEL_MAX) * 100}%`;
  speedEl.textContent = String(speed);
  creditsEl.textContent = String(credits);
  energyFill.style.width = energyPct;
  ckSpeed.textContent = String(speed);
  ckEnergy.style.width = energyPct;
  hullFill.style.width = hullPct;
  ckHull.style.width = hullPct;
  jumpFill.style.width = jumpPct;
  ckJump.style.width = jumpPct;
  mapJump.style.width = jumpPct;
  fuelFill.style.width = fuelPct;
  ckFuel.style.width = fuelPct;

  // Station: spin far away, hold still when close (docking assist) or inside.
  const dist = ship.position.distanceTo(station.position);
  tmpV.copy(ship.position);
  station.worldToLocal(tmpV);
  const inBay =
    Math.abs(tmpV.x) < BAY_W / 2 &&
    Math.abs(tmpV.y) < BAY_H / 2 &&
    tmpV.z > BAY_Z_BACK &&
    tmpV.z < BAY_Z_FRONT;

  if (!docked && !inBay) station.rotation.z += STATION_ROT * dt;
  station.updateMatrixWorld();

  // Recompute local coords after the (possible) rotation.
  tmpV.copy(ship.position);
  station.worldToLocal(tmpV);
  const radial = Math.hypot(tmpV.x, tmpV.y);
  const inBody = radial < BODY_R && Math.abs(tmpV.z) < BODY_HALF_DEPTH;

  // Dock once you're ~30% into the tunnel — any orientation.
  const dockZ = BAY_Z_FRONT - DOCK_DEPTH_FRAC * (BAY_Z_FRONT - BAY_Z_BACK);
  if (!jumping && !docked && !undockGrace && inBay && tmpV.z < dockZ) {
    docked = true;
    velocity.set(0, 0, 0);
    setMenuIndex(0);
    document.body.classList.add('docked');
  }
  // Re-arm docking once we've left the bay.
  if (undockGrace && !inBay) undockGrace = false;

  if (!jumping && !docked && !inBay && inBody) {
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

  if (mapOpen) {
    mapRecharge.textContent = jumpCd > 0 ? `COOLDOWN ${fmtTime(jumpCd)}` : 'JUMP READY';
  }

  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
animate();