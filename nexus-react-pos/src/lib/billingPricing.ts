import type { CartItem } from './db';
import { getUnitMultiplier, isDozenUnit, isPieceUnit, sameUnit } from './units';

type Product = Readonly<{
  id: string; name: string; name_marathi?: string; unit: string;
  price: number; purchase_price?: number; unit_rates?: Record<string, number>;
}>;

const round = (n: number) => Number(n.toFixed(2));
const valid = (n: number) => Number.isFinite(n) && n >= 0;

// Keep the existing rate × multiplier receipt and stock convention.
export function inventoryPricing(item: Product, unit: string) {
  const base = item.unit || 'pcs';
  const custom = isDozenUnit(unit) && isPieceUnit(base) ? undefined
    : Object.entries(item.unit_rates || {}).find(([u]) => sameUnit(u, unit))?.[1];
  const rate = custom ?? item.price ?? 0;
  const multiplier = custom === undefined ? getUnitMultiplier(unit, base) : 1;
  return { rate, multiplier };
}

export function newLine(item: Product, name: string, unit = item.unit || 'pcs', qty = 1): CartItem {
  const { rate, multiplier } = inventoryPricing(item, unit);
  return {
    id: item.id, name, name_marathi: item.name_marathi, unit: item.unit || 'pcs',
    purchase_price: item.purchase_price || 0, cartUnit: unit, qty, rate, multiplier,
    total: round(qty * rate * multiplier),
  };
}

export function withQuantity(line: CartItem, qty: number): CartItem {
  const total = qty * line.rate * (line.multiplier ?? 1);
  return valid(qty) && valid(total) ? { ...line, qty, total: round(total) } : line;
}

// An explicit amount is authoritative even when the quotient has repeating decimals.
export function editPrice(line: CartItem, field: 'rate' | 'total', value: number): CartItem {
  const mult = line.multiplier ?? 1;
  if (!valid(value) || !valid(line.qty) || !Number.isFinite(mult) || mult <= 0) return line;
  if (field === 'total' && !line.qty) return line;
  const effective = field === 'total' ? round(value / line.qty) : value;
  const rate = effective / mult;
  const total = field === 'total' ? value : line.qty * effective;
  return valid(rate) && valid(total) ? { ...line, rate, total: round(total) } : line;
}

export function exactProduct<T extends { id: string; barcode?: string }>(items: readonly T[], raw: string) {
  const code = raw.trim().toLowerCase();
  if (!code) return undefined;
  return items.find(i => i.id.trim().toLowerCase() === code || i.barcode?.trim().toLowerCase() === code);
}

export function addScannedProduct(cart: CartItem[], item: Product, name: string) {
  // The exact barcode lookup already identified the SKU. Names need not be unique.
  const index = cart.findIndex(c => c.id === item.id);
  if (index < 0) return [...cart, newLine(item, name)];
  return cart.map((line, i) => i === index ? withQuantity(line, round(line.qty + 1)) : line);
}

// Reorder is a new sale. Never silently charge an obsolete price for a missing SKU.
export function repeatItems(items: readonly CartItem[], inventory: readonly Product[]) {
  const products = new Map(inventory.map(p => [p.id, p]));
  const result: CartItem[] = [];
  for (const old of items) {
    const product = products.get(old.id);
    if (!product) return null;
    result.push(newLine(product, old.name, old.cartUnit || old.unit || product.unit, old.qty));
  }
  return result;
}
