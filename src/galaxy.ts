// Seeded procedural galaxy: types, PRNG, name generator, and generation.

export type Economy = 'agricultural' | 'industrial' | 'rich' | 'poor' | 'tech';
export type Government =
  | 'corporate'
  | 'democracy'
  | 'dictatorship'
  | 'anarchy'
  | 'communist';

export interface StarSystem {
  id: number;
  name: string;
  x: number;
  y: number;
  economy: Economy;
  government: Government;
  techLevel: number; // 0–10
  danger: number; // 0–10
  description: string;
}

export const GALAXY_RADIUS = 100;

// --- Seeded PRNG (mulberry32) ---
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function (): number {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SYL_A = [
  'Ar', 'Be', 'Cor', 'Da', 'El', 'Fen', 'Gal', 'Hel', 'Ix', 'Kor',
  'Lu', 'Mor', 'Nex', 'Or', 'Pel', 'Qua', 'Rho', 'Syl', 'Tor', 'Ul',
  'Vex', 'Xan', 'Yr', 'Zeph', 'Cyn', 'Dra', 'Eos', 'Fyr', 'Gor', 'Hal',
];
const SYL_B = [
  'a', 'is', 'us', 'ar', 'on', 'ea', 'or', 'yn', 'ax', 'il',
  'os', 'ur', 'ael', 'ion', 'eth', 'ova', 'une', 'ai',
];
const GREEK = [
  'Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta',
  'Theta', 'Lambda', 'Sigma', 'Omega', 'Kappa', 'Tau',
];

const ECONOMIES: Economy[] = ['agricultural', 'industrial', 'rich', 'poor', 'tech'];
const GOVERNMENTS: Government[] = [
  'corporate', 'democracy', 'dictatorship', 'anarchy', 'communist',
];

function pick<T>(rng: () => number, arr: T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function makeName(rng: () => number): string {
  const base = pick(rng, SYL_A) + pick(rng, SYL_B);
  if (rng() < 0.5) return `${base} ${pick(rng, GREEK)} ${Math.floor(rng() * 90) + 10}`;
  return base;
}

function makeDescription(rng: () => number, economy: Economy, government: Government, danger: number): string {
  const econText: Record<Economy, string> = {
    agricultural: 'Fertile agri-worlds exporting food and livestock.',
    industrial: 'Smoggy foundries and factories churn out raw goods.',
    rich: 'A wealthy hub of luxury trade and high living.',
    poor: 'A struggling backwater where credits are scarce.',
    tech: 'A high-tech research centre humming with electronics.',
  };
  const govText: Record<Government, string> = {
    corporate: 'Run by powerful corporations.',
    democracy: 'An elected council keeps the peace.',
    dictatorship: 'A stern regime rules with an iron hand.',
    anarchy: 'Lawless and dangerous, ruled by no one.',
    communist: 'A collectivist state controls trade.',
  };
  const dangerText =
    danger > 7 ? ' Patrols are thin and pirates roam.' : danger > 4 ? ' Some risk of trouble.' : ' Generally safe space.';
  return `${econText[economy]} ${govText[government]}${dangerText}`.trim() + (rng() < 0.5 ? '' : '');
}

/** Generate a galaxy of `count` systems from a seed. */
export function generateGalaxy(count: number, seed: number): StarSystem[] {
  const rng = mulberry32(seed);
  const systems: StarSystem[] = [];
  const minDist = 6;

  for (let i = 0; i < count; i++) {
    // Random point in a disc, with simple spacing rejection.
    let x = 0;
    let y = 0;
    let ok = false;
    for (let tries = 0; tries < 40 && !ok; tries++) {
      const r = Math.sqrt(rng()) * GALAXY_RADIUS;
      const a = rng() * Math.PI * 2;
      x = Math.cos(a) * r;
      y = Math.sin(a) * r;
      ok = systems.every((s) => Math.hypot(s.x - x, s.y - y) >= minDist);
    }

    const economy = pick(rng, ECONOMIES);
    const government = pick(rng, GOVERNMENTS);
    const techLevel = Math.floor(rng() * 11);
    const danger = Math.floor(rng() * 11);
    const name = makeName(rng);

    systems.push({
      id: i,
      name,
      x,
      y,
      economy,
      government,
      techLevel,
      danger,
      description: makeDescription(rng, economy, government, danger),
    });
  }

  return systems;
}