import * as THREE from 'three';
import './style.css';
import { createShip } from './ship';
import { createStarfield } from './starfield';
import { createStarSystem } from './world';
import { createStation } from './station';
import { generateGalaxy, GALAXY_RADIUS } from './galaxy';
import { generateMarket, type MarketListing, type CommodityId } from './trade';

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
  if (outfitOpen) {
    if (e.code === 'Escape') closeOutfit();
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
let cargoCapacity = 20;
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
const shieldFill = document.querySelector<HTMLDivElement>('#shield-fill')!;
const ckShield = document.querySelector<HTMLDivElement>('#ck-shield-fill')!;
const rankEl = document.querySelector<HTMLSpanElement>('#rank')!;
const deathTimer = document.querySelector<HTMLSpanElement>('#death-timer')!;
const markersCanvas = document.querySelector<HTMLCanvasElement>('#markers')!;
const markersCtx = markersCanvas.getContext('2d')!;
const toastEl = document.querySelector<HTMLDivElement>('#toast')!;
let toastT = 0;

function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  toastT = 2.2;
}

function repairHull(): void {
  const missing = HULL_MAX - hull;
  if (missing <= 0) {
    showToast('Hull already at maximum');
    return;
  }
  const cost = missing * 2;
  if (credits < cost) {
    showToast(`Need ${cost} cr to repair hull`);
    return;
  }
  credits -= cost;
  hull = HULL_MAX;
  showToast(`Hull repaired for ${cost} cr`);
  updateMenuLabels();
  save();
}

function updateMenuLabels(): void {
  const el = document.getElementById('menu-repair');
  if (!el) return;
  const missing = HULL_MAX - hull;
  el.textContent =
    missing <= 0 ? 'Repair Hull — hull full' : `Repair Hull — ${missing * 2} cr (you: ${credits} cr)`;
}

// --- Outfitting (ship upgrades) ---
let laserLevel = 1;
let shieldLevel = 1;
let cargoLevel = 1;
let outfitOpen = false;

function openOutfit(): void {
  outfitOpen = true;
  document.body.classList.add('outfit');
  renderOutfit();
}
function closeOutfit(): void {
  outfitOpen = false;
  document.body.classList.remove('outfit');
}
function buyUpgrade(id: string): void {
  if (id === 'laser') {
    const cost = 200 * laserLevel;
    if (credits < cost) return showToast(`Need ${cost} cr`);
    credits -= cost;
    laserLevel++;
    laserDmg = BOLT_DMG + (laserLevel - 1) * 6;
    showToast(`Lasers upgraded to Mk ${laserLevel}`);
  } else if (id === 'shield') {
    const cost = 150 * shieldLevel;
    if (credits < cost) return showToast(`Need ${cost} cr`);
    credits -= cost;
    shieldLevel++;
    shieldMax = 100 + (shieldLevel - 1) * 50;
    shields = shieldMax;
    showToast(`Shields upgraded to Mk ${shieldLevel}`);
  } else if (id === 'cargo') {
    const cost = 100 * cargoLevel;
    if (credits < cost) return showToast(`Need ${cost} cr`);
    credits -= cost;
    cargoLevel++;
    cargoCapacity = 20 + (cargoLevel - 1) * 10;
    showToast(`Cargo bay upgraded to Mk ${cargoLevel}`);
  }
  renderOutfit();
  save();
  updateMenuLabels();
}
function renderOutfit(): void {
  const rows = document.querySelector<HTMLDivElement>('#outfit-rows')!;
  const items = [
    { id: 'laser', name: 'Lasers', level: laserLevel, cost: 200 * laserLevel, desc: `Damage ${laserDmg}` },
    { id: 'shield', name: 'Shields', level: shieldLevel, cost: 150 * shieldLevel, desc: `Max ${shieldMax}` },
    { id: 'cargo', name: 'Cargo Bay', level: cargoLevel, cost: 100 * cargoLevel, desc: `Capacity ${cargoCapacity}` },
  ];
  rows.innerHTML = '';
  for (const it of items) {
    const div = document.createElement('div');
    div.className = 'outfit-row';
    div.innerHTML =
      `<div class="outfit-name">${it.name} <span>Mk ${it.level}</span><br><small>${it.desc}</small></div>` +
      `<div class="outfit-buy"><button data-up="${it.id}">Upgrade — ${it.cost} cr</button></div>`;
    rows.appendChild(div);
  }
  rows.querySelectorAll<HTMLButtonElement>('button[data-up]').forEach((b) => {
    b.onclick = () => buyUpgrade(b.dataset.up!);
  });
  const st = document.querySelector<HTMLDivElement>('#outfit-status')!;
  st.textContent = `${credits} cr`;
}

function resizeMarkers(): void {
  const dpr = Math.min(window.devicePixelRatio, 2);
  markersCanvas.width = Math.floor(window.innerWidth * dpr);
  markersCanvas.height = Math.floor(window.innerHeight * dpr);
  markersCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawMarkers(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  markersCtx.clearRect(0, 0, w, h);
  const camDir = camera.getWorldDirection(new THREE.Vector3());
  const cx = w / 2;
  const cy = h / 2;

  const draw = (pos: THREE.Vector3, color: string, size: number) => {
    const to = pos.clone().sub(camera.position);
    const behind = to.dot(camDir) <= 0;
    const v = pos.clone().project(camera);
    let x = v.x;
    let y = v.y;
    if (behind) {
      x = -x;
      y = -y;
    }
    let sx = (x * 0.5 + 0.5) * w;
    let sy = (1 - (y * 0.5 + 0.5)) * h;
    let dx = sx - cx;
    let dy = sy - cy;
    const len = Math.hypot(dx, dy);
    const margin = 28;
    const off = behind || len > Math.min(w, h) / 2 - margin;

    if (off) {
      const ang = Math.atan2(dy, dx);
      const rx = cx - margin;
      const ry = cy - margin;
      const t = Math.min(rx / (Math.abs(Math.cos(ang)) || 1e-6), ry / (Math.abs(Math.sin(ang)) || 1e-6));
      sx = cx + Math.cos(ang) * t;
      sy = cy + Math.sin(ang) * t;
      markersCtx.save();
      markersCtx.translate(sx, sy);
      markersCtx.rotate(ang);
      markersCtx.fillStyle = color;
      markersCtx.beginPath();
      markersCtx.moveTo(9, 0);
      markersCtx.lineTo(-6, -5);
      markersCtx.lineTo(-6, 5);
      markersCtx.closePath();
      markersCtx.fill();
      markersCtx.restore();
    } else {
      markersCtx.fillStyle = color;
      markersCtx.beginPath();
      markersCtx.arc(sx, sy, size, 0, Math.PI * 2);
      markersCtx.fill();
    }

    markersCtx.fillStyle = color;
    markersCtx.font = '10px ui-monospace, monospace';
    markersCtx.fillText(`${Math.round(pos.distanceTo(ship.position))}`, sx + 10, sy - 6);
  };

  for (const n of npcs) {
    const color = n.role === 'pirate' ? '#ff5555' : n.role === 'police' ? '#5599ff' : '#ffcc44';
    draw(n.group.position, color, 4);
  }
  for (const p of pods) {
    const color = '#' + (POD_COLORS[p.commodity] ?? 0xffffff).toString(16).padStart(6, '0');
    draw(p.mesh.position, color, 3);
  }
  draw(station.position, '#5cffb0', 5);
}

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
  else if (menuIndex === 2) repairHull();
  else if (menuIndex === 3) openOutfit();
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
let jumpGrace = 0; // brief no-aggro window after arriving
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
      spawnNpcs();
      // Arrive in front of the new station, facing it, with a short grace period.
      ship.position.set(station.position.x, station.position.y, station.position.z + 140);
      velocity.set(0, 0, 0);
      ship.quaternion.identity();
      jumpGrace = 5;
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
      JSON.stringify({
        seed: galaxySeed,
        currentId,
        hull,
        credits,
        cargo,
        fuel,
        shields,
        combatRating,
        bounty,
        laserLevel,
        shieldLevel,
        cargoLevel,
      }),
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
      shields?: number;
      combatRating?: number;
      bounty?: number;
      laserLevel?: number;
      shieldLevel?: number;
      cargoLevel?: number;
    };
    if (typeof data.seed === 'number') {
      galaxySeed = data.seed;
      galaxy = generateGalaxy(GALAXY_COUNT, galaxySeed);
    }
    if (typeof data.currentId === 'number') currentId = data.currentId;
    if (typeof data.hull === 'number') hull = data.hull;
    if (typeof data.credits === 'number') credits = data.credits;
    if (typeof data.fuel === 'number') fuel = data.fuel;
    if (typeof data.shields === 'number') shields = data.shields;
    if (typeof data.combatRating === 'number') combatRating = data.combatRating;
    if (typeof data.bounty === 'number') bounty = data.bounty;
    if (typeof data.laserLevel === 'number') laserLevel = data.laserLevel;
    if (typeof data.shieldLevel === 'number') shieldLevel = data.shieldLevel;
    if (typeof data.cargoLevel === 'number') cargoLevel = data.cargoLevel;
    laserDmg = BOLT_DMG + (laserLevel - 1) * 6;
    shieldMax = 100 + (shieldLevel - 1) * 50;
    cargoCapacity = 20 + (cargoLevel - 1) * 10;
    if (data.cargo) Object.assign(cargo, data.cargo);
    rebuildWorld();
  } catch {
    /* corrupt save -> ignore */
  }
}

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

// --- Combat ---
let shieldMax = 100;
let shields = shieldMax;
let sinceHit = 99; // seconds since last hit (shields regen after a delay)
let combatRating = 0;
let bounty = 0;
const LASER_COST = 8;
let fireCd = 0;
const RANKS = ['Green', 'Rookie', 'Regular', 'Veteran', 'Ace', 'Legend'];
function rankName(): string {
  return RANKS[Math.min(RANKS.length - 1, Math.floor(combatRating / 3))];
}

type Role = 'pirate' | 'police' | 'trader';
interface Npc {
  group: THREE.Group;
  vel: THREE.Vector3;
  hull: number;
  maxHull: number;
  role: Role;
  fireCd: number;
  wander: THREE.Vector3;
  cargo: CommodityId[];
  salvageT: number;
}
interface Bolt {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  fromPlayer: boolean;
}
const npcs: Npc[] = [];
const bolts: Bolt[] = [];
const NPC_SPEED = 30;
const BOLT_SPEED = 200;
const BOLT_DMG = 12;
let laserDmg = BOLT_DMG;

function makeNpc(role: Role, pos: THREE.Vector3): Npc {
  const color = role === 'pirate' ? 0xff5555 : role === 'police' ? 0x5599ff : 0xffcc44;
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.ConeGeometry(1.2, 4, 6),
    new THREE.MeshStandardMaterial({ color, flatShading: true }),
  );
  body.rotation.x = -Math.PI / 2; // point -Z
  group.add(body);
  group.position.copy(pos);
  scene.add(group);
  const maxHull = role === 'trader' ? 40 : 60;
  const pool: CommodityId[] = ['food', 'metals', 'computers', 'luxury', 'medicine'];
  const cargoCount =
    role === 'trader' ? 4 + Math.floor(Math.random() * 5) : role === 'pirate' ? 1 + Math.floor(Math.random() * 3) : 0;
  const cargo: CommodityId[] = [];
  for (let i = 0; i < cargoCount; i++) cargo.push(pool[Math.floor(Math.random() * pool.length)]);
  return {
    group,
    vel: new THREE.Vector3(),
    hull: maxHull,
    maxHull,
    role,
    fireCd: Math.random() * 2,
    wander: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
    cargo,
    salvageT: 0,
  };
}

function spawnNpcs(): void {
  for (const n of npcs) scene.remove(n.group);
  npcs.length = 0;
  for (const b of bolts) scene.remove(b.mesh);
  bolts.length = 0;
  const center = station.position;
  const add = (role: Role, count: number, rmin: number, rmax: number) => {
    for (let i = 0; i < count; i++) {
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const pos = center.clone().addScaledVector(dir, rmin + Math.random() * (rmax - rmin));
      npcs.push(makeNpc(role, pos));
    }
  };
  const danger = galaxy[currentId].danger;
  const pirates = danger <= 1 ? 0 : Math.min(5, Math.ceil(danger / 2)); // 0 safe → 5 at danger 10
  add('pirate', pirates, 90, 150); // spawn close enough to see
  add('trader', 2, 120, 200);
  add('police', 1, 120, 200);
}

function fireBolt(fromPlayer: boolean, origin: THREE.Vector3, dir: THREE.Vector3, inherit: THREE.Vector3): void {
  const color = fromPlayer ? 0x66ffff : 0xff8844;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 6, 6), new THREE.MeshBasicMaterial({ color }));
  mesh.position.copy(origin);
  scene.add(mesh);
  // Inherit the shooter's velocity so bolts don't drift off when moving.
  const vel = dir.clone().multiplyScalar(BOLT_SPEED).add(inherit);
  bolts.push({ mesh, vel, life: 2.5, fromPlayer });
}

function hitNpc(index: number, dmg: number): void {
  const n = npcs[index];
  n.hull -= dmg;
  if (n.role !== 'pirate') bounty += 1; // shooting innocents raises your bounty
  if (n.hull <= 0) {
    for (const c of n.cargo) {
      spawnPod(
        c,
        n.group.position
          .clone()
          .add(new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2)),
      );
    }
    scene.remove(n.group);
    npcs.splice(index, 1);
    if (n.role === 'pirate') {
      combatRating++;
      credits += 50; // bounty payout
    }
  }
}

function hitPlayer(dmg: number): void {
  if (shields > 0) shields = Math.max(0, shields - dmg);
  else hull = Math.max(0, hull - dmg);
  sinceHit = 0;
  if (hull <= 0) die();
}

function firePlayer(): void {
  if (fireCd > 0 || energy < LASER_COST) return;
  energy -= LASER_COST;
  fireCd = 0.25;
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.quaternion);
  fireBolt(true, ship.position.clone().addScaledVector(fwd, 3), fwd, velocity);
}

function updateNpcs(dt: number): void {
  const UP = new THREE.Vector3(0, 1, 0);
  for (const n of npcs) {
    const toP = new THREE.Vector3().copy(ship.position).sub(n.group.position);
    const dist = toP.length();
    const dirP = toP.clone().normalize();
    const desired = new THREE.Vector3();
    let fire = false;
    let fireDir = dirP;

    if (n.role === 'pirate') {
      if (!docked && jumpGrace <= 0 && dist < 120) {
        fire = dist < 95;
        if (dist > 55) desired.copy(dirP);
        else {
          desired.crossVectors(dirP, UP).normalize(); // orbit at standoff
          if (dist < 35) desired.addScaledVector(dirP, -1.5);
        }
      } else {
        // Not fighting: look for nearby salvage and claim it slowly (not while you're docked).
        const pi = docked ? -1 : nearestPod(n.group.position, 80);
        if (pi >= 0) {
          const pod = pods[pi];
          if (n.group.position.distanceTo(pod.mesh.position) < 6) {
            n.salvageT += dt;
            if (n.salvageT > 4) {
              scene.remove(pod.mesh);
              pods.splice(pi, 1);
              n.salvageT = 0;
            }
          } else {
            n.salvageT = 0;
            desired.copy(pod.mesh.position).sub(n.group.position).normalize();
          }
        } else {
          desired.copy(n.wander);
          n.salvageT = 0;
        }
      }
    } else if (n.role === 'police') {
      let best: Npc | null = null;
      let bd = Infinity;
      for (const p of npcs) {
        if (p.role !== 'pirate') continue;
        const d = p.group.position.distanceTo(n.group.position);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
      if (best) {
        const toB = best.group.position.clone().sub(n.group.position).normalize();
        if (bd > 55) desired.copy(toB);
        else desired.crossVectors(toB, UP).normalize();
        fire = bd < 110;
        fireDir = toB;
      } else if (bounty > 0 && !docked) {
        if (dist > 55) desired.copy(dirP);
        else desired.crossVectors(dirP, UP).normalize();
        fire = dist < 110;
      } else desired.copy(n.wander);
    } else {
      // Trader: flee when damaged.
      desired.copy(n.hull < n.maxHull && dist < 200 ? dirP.clone().negate() : n.wander);
    }

    // Separation from other NPCs (no stacking).
    for (const o of npcs) {
      if (o === n) continue;
      const d = n.group.position.distanceTo(o.group.position);
      if (d < 12 && d > 0.01) {
        desired.addScaledVector(
          new THREE.Vector3().copy(n.group.position).sub(o.group.position).normalize(),
          (12 - d) / 12,
        );
      }
    }
    // Don't ram the player.
    if (dist < 40 && dist > 0.01) desired.addScaledVector(dirP, -2);

    if (desired.lengthSq() < 0.0001) desired.copy(n.wander);
    desired.normalize();

    n.vel.lerp(desired.multiplyScalar(NPC_SPEED), 1 - Math.exp(-1.5 * dt));
    n.group.position.addScaledVector(n.vel, dt);
    if (n.vel.lengthSq() > 0.01) n.group.lookAt(n.group.position.clone().add(n.vel));
    if (n.vel.lengthSq() < 1 && Math.random() < 0.01) {
      n.wander.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    }
    n.fireCd -= dt;
    if (fire && n.fireCd <= 0) {
      fireBolt(false, n.group.position.clone(), fireDir, n.vel);
      n.fireCd = n.role === 'pirate' ? 2.0 : 1.6;
    }
  }
}

function updateBolts(dt: number): void {
  for (let i = bolts.length - 1; i >= 0; i--) {
    const b = bolts[i];
    b.mesh.position.addScaledVector(b.vel, dt);
    b.life -= dt;
    let dead = b.life <= 0;
    if (!dead && b.fromPlayer) {
      for (let j = npcs.length - 1; j >= 0; j--) {
        if (b.mesh.position.distanceTo(npcs[j].group.position) < 4) {
          hitNpc(j, laserDmg);
          dead = true;
          break;
        }
      }
    } else if (!dead) {
      if (b.mesh.position.distanceTo(ship.position) < 4) {
        hitPlayer(BOLT_DMG);
        dead = true;
      }
    }
    if (dead) {
      scene.remove(b.mesh);
      bolts.splice(i, 1);
    }
  }
}

spawnNpcs();

// --- Death, cargo pods & salvage ---
const POD_COLORS: Record<string, number> = {
  food: 0x7bd66b,
  metals: 0xaaaaaa,
  computers: 0x66d9ff,
  luxury: 0xffd766,
  medicine: 0xff6b9e,
};
interface Pod {
  mesh: THREE.Mesh;
  commodity: CommodityId;
  vel: THREE.Vector3;
  t: number;
}
interface Debris {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}
const pods: Pod[] = [];
const debris: Debris[] = [];
let dead = false;
let respawnT = 0;

function spawnPod(commodity: CommodityId, pos: THREE.Vector3): void {
  const color = POD_COLORS[commodity] ?? 0xffffff;
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 1.2, 1.2),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.7 }),
  );
  mesh.position.copy(pos);
  scene.add(mesh);
  const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
  pods.push({ mesh, commodity, vel: dir.multiplyScalar(0.3), t: Math.random() * 10 }); // slow drift, no drag
}

function nearestPod(pos: THREE.Vector3, range: number): number {
  let best = -1;
  let bd = range;
  for (let i = 0; i < pods.length; i++) {
    const d = pods[i].mesh.position.distanceTo(pos);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

function spawnDebris(pos: THREE.Vector3): void {
  for (let i = 0; i < 16; i++) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 0.8, 0.8),
      new THREE.MeshStandardMaterial({ color: 0x888888, flatShading: true }),
    );
    mesh.position.copy(pos);
    scene.add(mesh);
    const vel = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
      .normalize()
      .multiplyScalar(5 + Math.random() * 5);
    debris.push({ mesh, vel, life: 1.5 });
  }
}

function updatePods(dt: number): void {
  for (const p of pods) {
    p.mesh.position.addScaledVector(p.vel, dt); // no drag
    p.t += dt;
    p.mesh.scale.setScalar(1 + Math.sin(p.t * 6) * 0.15); // pulse
    p.mesh.rotation.y += dt;
  }
}

function updateDebris(dt: number): void {
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.mesh.position.addScaledVector(d.vel, dt);
    d.life -= dt;
    if (d.life <= 0) {
      scene.remove(d.mesh);
      debris.splice(i, 1);
    }
  }
}

function die(): void {
  if (dead) return;
  dead = true;
  respawnT = 10;
  // Drop cargo as pods (fuel is retained, not dropped).
  let total = 0;
  for (const id in cargo) total += cargo[id];
  for (const id in cargo) {
    const count = cargo[id];
    for (let i = 0; i < count; i++) {
      spawnPod(
        id as CommodityId,
        ship.position
          .clone()
          .add(new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2)),
      );
    }
  }
  for (const k in cargo) delete cargo[k];
  credits = Math.floor(credits * 0.99); // lose 1% credits
  if (total > 0) showToast(`Ship destroyed — ${total} cargo pod${total > 1 ? 's' : ''} ejected`);
  spawnDebris(ship.position);
  ship.visible = false;
  document.body.classList.add('dead');
}

function respawn(): void {
  dead = false;
  respawnT = 0;
  ship.position.set(station.position.x, station.position.y, station.position.z + 140);
  velocity.set(0, 0, 0);
  hull = HULL_MAX;
  shields = shieldMax;
  energy = ENERGY_MAX;
  sinceHit = 99;
  document.body.classList.remove('dead');
  save();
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
  if (docked || mapOpen || marketOpen || outfitOpen || dead) {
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
  ship.visible = !cockpit && !dead;

  // First-person cockpit: rigidly at the canopy, looking forward, no spring.
  if (cockpit) {
    camOffset.set(0, 0, -0.8).applyQuaternion(ship.quaternion); // on the ship's axis
    camDesired.copy(ship.position).add(camOffset);
    camera.position.copy(camDesired);
    up.copy(Y_AXIS).applyQuaternion(ship.quaternion);
    camera.up.copy(up);
    forward.set(0, 0, -1).applyQuaternion(ship.quaternion);
    camTarget.copy(camera.position).addScaledVector(forward, 10); // look straight along the nose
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
  resizeMarkers();
}

window.addEventListener('resize', updateProjection);
updateProjection();

// --- Main loop ---
load();
spawnNpcs();
window.addEventListener('beforeunload', save);
const clock = new THREE.Clock();
function animate(): void {
  const dt = Math.min(clock.getDelta(), 0.05); // clamp big frame gaps
  if (jumpCd > 0) jumpCd = Math.max(0, jumpCd - dt);
  if (jumpGrace > 0) jumpGrace = Math.max(0, jumpGrace - dt);
  if (jumping) updateJump(dt);
  else updateFlight(dt);
  updateCamera(dt);
  starfield.update(ship.position);

  // Combat.
  fireCd -= dt;
  if (keys.has('Space') && !docked && !mapOpen && !marketOpen && !outfitOpen && !jumping && !dead) firePlayer();
  updateNpcs(dt);
  updateBolts(dt);
  updatePods(dt);
  updateDebris(dt);
  sinceHit += dt;
  if (sinceHit > 4 && shields < shieldMax) shields = Math.min(shieldMax, shields + 10 * dt);

  if (dead) {
    respawnT -= dt;
    deathTimer.textContent = `SHIP DESTROYED — respawning in ${Math.max(0, Math.ceil(respawnT))}`;
    if (respawnT <= 0) respawn();
  } else {
    // Collect nearby pods (within ~20), aggregated into one message.
    const gained: Record<string, number> = {};
    for (let i = pods.length - 1; i >= 0; i--) {
      const p = pods[i];
      if (p.mesh.position.distanceTo(ship.position) < 20 && cargoUsed() < cargoCapacity) {
        gained[p.commodity] = (gained[p.commodity] || 0) + 1;
        cargo[p.commodity] = (cargo[p.commodity] || 0) + 1;
        scene.remove(p.mesh);
        pods.splice(i, 1);
      }
    }
    const parts = Object.entries(gained).map(
      ([k, v]) => `+${v} ${k.charAt(0).toUpperCase() + k.slice(1)}`,
    );
    if (parts.length) {
      showToast(`Captured ${parts.join(', ')}`);
      save();
    }
  }

  if (toastT > 0) {
    toastT -= dt;
    if (toastT <= 0) toastEl.classList.remove('show');
  }
  if (docked) updateMenuLabels();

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
  const shieldPct = `${(shields / shieldMax) * 100}%`;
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
  shieldFill.style.width = shieldPct;
  ckShield.style.width = shieldPct;
  rankEl.textContent = rankName() + (bounty > 0 ? ` · BOUNTY ${bounty}` : '');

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

  let salvageD = Infinity;
  for (const p of pods) salvageD = Math.min(salvageD, p.mesh.position.distanceTo(ship.position));

  statusEl.textContent = docked
    ? 'DOCKED'
    : inBay
      ? 'DOCKING…'
      : salvageD < 120
        ? `SALVAGE ${Math.round(salvageD)}`
        : dist < STATION_NEAR
          ? 'STATION NEAR'
          : '';

  if (mapOpen) {
    mapRecharge.textContent = jumpCd > 0 ? `COOLDOWN ${fmtTime(jumpCd)}` : 'JUMP READY';
  }

  renderer.render(scene, camera);
  drawMarkers();
  requestAnimationFrame(animate);
}
animate();