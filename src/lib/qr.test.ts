import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { QR_QUIET, qrCode, qrPath } from './qr.ts';

const print = (code: boolean[][]) => code.map((row) => row.map((d) => (d ? '1' : '0')).join('')).join('\n');

test('a short link’s code is the one other QR makers draw', () => {
  // Checked against the qrcode package, and read back with jsQR, when it was written.
  const code = qrCode('https://brewhive.app/r/#k7Qm2xV9tRz4LwB8sNcE1g');
  assert.equal(code.length, 33);
  assert.equal(createHash('sha256').update(print(code)).digest('hex'), '8199a0b7ba1dd356137798a825987621b2f7322ee7b7a0744ed4c5005d5703c7');
});

test('longer text takes a bigger code, with its version squares from version 7', () => {
  const code = qrCode('a'.repeat(200));
  assert.equal(code.length, 57);
  assert.equal(createHash('sha256').update(print(code)).digest('hex'), '7fc27d216fc2a9d2f9527ab2573d685e606a89440863f52af3ed0c15cde401c2');
  assert.throws(() => qrCode('a'.repeat(214)), /Too long/);
});

test('the drawing leaves the blank border scanners need', () => {
  const path = qrPath(qrCode('hi'));
  assert.ok(path.startsWith(`M${QR_QUIET} ${QR_QUIET}h1v1h-1z`));
});
