import { mulberry32, type Economy, type StarSystem } from './galaxy';

export type CommodityId = 'food' | 'metals' | 'computers' | 'luxury' | 'medicine' | 'fuel';

export interface Commodity {
  id: CommodityId;
  name: string;
  basePrice: number;
  category: string;
}

export const COMMODITIES: Commodity[] = [
  { id: 'food', name: 'Food', basePrice: 20, category: 'food' },
  { id: 'metals', name: 'Metals', basePrice: 50, category: 'metal' },
  { id: 'computers', name: 'Computers', basePrice: 200, category: 'tech' },
  { id: 'luxury', name: 'Luxury Goods', basePrice: 350, category: 'luxury' },
  { id: 'medicine', name: 'Medicine', basePrice: 120, category: 'medical' },
  { id: 'fuel', name: 'Fuel', basePrice: 30, category: 'fuel' },
];

export interface MarketListing {
  commodity: Commodity;
  price: number;
  quantity: number;
}

// Per-economy price multipliers (cheap where produced, pricey where needed).
const ECON_MULT: Record<Economy, Record<CommodityId, number>> = {
  agricultural: { food: 0.5, metals: 1.1, computers: 1.2, luxury: 1.2, medicine: 1.1, fuel: 1.0 },
  industrial: { food: 1.1, metals: 0.6, computers: 1.0, luxury: 1.1, medicine: 1.0, fuel: 0.9 },
  tech: { food: 1.2, metals: 1.1, computers: 0.5, luxury: 1.0, medicine: 0.7, fuel: 1.0 },
  rich: { food: 1.3, metals: 1.1, computers: 0.9, luxury: 0.7, medicine: 0.9, fuel: 1.1 },
  poor: { food: 0.7, metals: 0.8, computers: 1.4, luxury: 1.3, medicine: 1.4, fuel: 0.9 },
};

/** Stable per-system market (seeded by galaxy seed + system id). */
export function generateMarket(system: StarSystem, seed: number): MarketListing[] {
  const rng = mulberry32((seed ^ Math.imul(system.id + 1, 2654435761)) >>> 0);
  return COMMODITIES.map((c) => {
    const mult = ECON_MULT[system.economy][c.id];
    const price = Math.max(1, Math.round(c.basePrice * mult * (0.8 + rng() * 0.4)));
    const quantity = Math.floor(rng() * 60);
    return { commodity: c, price, quantity };
  });
}