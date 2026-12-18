import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abv, attenuation, brixToSg, cToF, daysBetween, fToC, gallonsToLiters, hydrometerCorrection, litersToGallons, ogForAbv, refractometerFG, sgToBrix } from './calc.ts';

const near = (actual: number, expected: number, tolerance: number) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

test('abv uses the standard (OG - FG) x 131.25 formula', () => {
  near(abv(1.1, 1.0), 13.125, 1e-9);
  near(abv(1.12, 1.01), 14.4375, 1e-9);
});

test('abv never goes negative', () => {
  assert.equal(abv(1.0, 1.02), 0);
});

test('attenuation is the share of sugar fermented', () => {
  near(attenuation(1.1, 1.0), 100, 1e-9);
  near(attenuation(1.1, 1.05), 50, 1e-9);
  assert.equal(attenuation(1.0, 1.0), 0);
});

test('Brix and SG convert both ways', () => {
  near(sgToBrix(1.04), 10, 0.05);
  near(sgToBrix(1.1), 23.8, 0.1);
  near(brixToSg(10), 1.04, 0.0005);
  near(brixToSg(sgToBrix(1.085)), 1.085, 0.0005);
});

test('volume and temperature conversions round-trip', () => {
  near(gallonsToLiters(1), 3.785, 0.001);
  near(litersToGallons(gallonsToLiters(5)), 5, 1e-9);
  assert.equal(cToF(20), 68);
  near(fToC(68), 20, 1e-9);
});

test('daysBetween counts whole days and never goes negative', () => {
  assert.equal(daysBetween('2026-11-01', '2026-11-15'), 14);
  assert.equal(daysBetween('2026-11-01', '2026-11-01T23:30:00Z'), 0);
  assert.equal(daysBetween('2026-11-15', '2026-11-01'), 0);
});

test('hydrometer correction: warm samples read low', () => {
  // 1.050 at 80 °F, calibrated at 60 °F, reads about 1.052
  assert.equal(hydrometerCorrection(1.05, 80, 60).toFixed(3), '1.052');
  assert.equal(hydrometerCorrection(1.05, 60, 60).toFixed(3), '1.050');
  // a cold sample reads high
  assert.ok(hydrometerCorrection(1.05, 50, 60) < 1.05);
});

test('refractometer after fermentation starts: corrected for alcohol', () => {
  // 20 °Brix to start, 8 °Brix now: about 1.007
  assert.equal(refractometerFG(20, 8).toFixed(3), '1.007');
  // a correction factor divides each reading first
  assert.equal(refractometerFG(20.8, 8.32, 1.04).toFixed(3), refractometerFG(20, 8).toFixed(3));
});

test('ogForAbv turns the ABV formula around, dry unless a finish is given', () => {
  assert.equal(ogForAbv(14).toFixed(3), '1.107');
  assert.equal(ogForAbv(14, 1.015).toFixed(3), '1.122');
  assert.equal(ogForAbv(0), 1);
  // Back again: the ABV from that OG to that finish is the target.
  assert.ok(Math.abs(abv(ogForAbv(12.5, 1.01), 1.01) - 12.5) < 1e-9);
});
