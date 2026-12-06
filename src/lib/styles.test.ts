import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A rule left open swallows every rule after it, without an error anywhere: catch it here.
test('every rule in styles.css is closed', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  for (const [n, line] of css.split('\n').entries()) {
    depth += (line.match(/{/g) ?? []).length - (line.match(/}/g) ?? []).length;
    assert.ok(depth >= 0, `a } with nothing to close, line ${n + 1}`);
  }
  assert.equal(depth, 0, 'a rule is left open');
});
