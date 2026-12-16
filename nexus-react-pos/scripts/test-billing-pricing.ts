// Bundle with the same rolldown CLI as the existing item-name tests.
import assert from 'node:assert/strict';
import { addScannedProduct, editPrice, exactProduct, inventoryPricing, newLine, repeatItems, withQuantity } from '../src/lib/billingPricing';

const grain = Object.freeze({
  id: 'A', name: 'Grain', unit: 'kg', price: 160, barcode: '890001',
  unit_rates: Object.freeze({ bag: 555 }),
});
const soap = Object.freeze({ id: 'B', name: 'Soap', unit: 'pcs', price: 100 });
const original = newLine(grain, grain.name, 'kg', 2);
assert.equal(original.total, 320);
const billed = editPrice(original, 'total', 300);
assert.equal(billed.rate, 150);
assert.equal(billed.total, 300);
assert.equal(newLine(grain, grain.name).rate, 160);
assert.equal(editPrice(newLine(soap, soap.name), 'rate', 90).total, 90);
assert.equal(newLine(soap, soap.name).rate, 100);
assert.equal(soap.price, 100);

const held = structuredClone([billed]);
const fresh = addScannedProduct([], grain, grain.name);
assert.equal(fresh[0].rate, 160);
assert.equal(held[0].rate, 150);
assert.equal(addScannedProduct(held, grain, grain.name)[0].total, 450);
assert.equal(held[0].total, 300);
const scan = exactProduct([grain], ' 890001 ');
assert.ok(scan);
assert.equal(addScannedProduct([], scan, scan.name)[0].rate, 160);
assert.equal(addScannedProduct(held, soap, grain.name).length, 2);
const reorder = repeatItems(held, [{ ...grain, price: 175 }]);
assert.equal(reorder?.[0].total, 350);
assert.equal(repeatItems(held, []), null);
assert.deepEqual(held[0], billed);

const grams = editPrice(newLine(grain, grain.name, 'g', 500), 'total', 75);
assert.equal(grams.multiplier, 0.001);
assert.equal(grams.rate, 150);
assert.equal(withQuantity(grams, 250.5).total, 37.58);
assert.equal(newLine(grain, grain.name, 'g', 500).total, 80);
assert.equal(inventoryPricing(grain, 'Bag').rate, 555);
assert.equal(newLine(soap, soap.name, 'dozen').total, 1200);
const thirds = editPrice(withQuantity(original, 3), 'total', 100);
assert.equal(thirds.rate, 33.33);
assert.equal(thirds.total, 100);
const zero = withQuantity(original, 0);
assert.equal(editPrice(zero, 'total', 20), zero);
for (const bad of [NaN, Infinity, -1]) {
  assert.equal(editPrice(original, 'rate', bad), original);
  assert.equal(editPrice(original, 'total', bad), original);
  assert.equal(withQuantity(original, bad), original);
}
assert.equal(grain.price, 160);
assert.equal(original.rate, 160);
console.log('Pricing regression checks passed.');
