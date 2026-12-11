// Every input, select and textarea needs an id or a name: browsers expect one, and Chrome lists
// each one without in its Issues panel. A field that's the direct child of <Field> gets its name
// from the label (see Field in ui.tsx); any other has to say its own.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fieldName } from '../lib/fieldName.ts';

const SRC = join(import.meta.dirname, '..');

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? tsxFiles(path) : path.endsWith('.tsx') ? [path] : [];
  });
}

/** Each <input>, <select> and <textarea> tag in a file, with where it is and the line before it. */
function fieldTags(source: string): { tag: string; line: number; before: string }[] {
  const out: { tag: string; line: number; before: string }[] = [];
  for (const m of source.matchAll(/<(input|select|textarea)\b/g)) {
    let i = m.index + m[0].length;
    let depth = 0;
    for (; i < source.length; i++) {
      const c = source[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    const lines = source.slice(0, m.index).trimEnd().split('\n');
    out.push({ tag: source.slice(m.index, i + 1), line: source.slice(0, m.index).split('\n').length, before: lines[lines.length - 1].trim() });
  }
  return out;
}

test('every form field has an id or a name', () => {
  const missing: string[] = [];
  for (const file of tsxFiles(SRC)) {
    for (const { tag, line, before } of fieldTags(readFileSync(file, 'utf8'))) {
      if (/\s(name|id)=/.test(tag)) continue;
      if (before.startsWith('<Field') && before.endsWith('>')) continue;
      missing.push(`${file.slice(SRC.length + 1)}:${line}`);
    }
  }
  assert.deepEqual(missing, [], 'add a name="…" to these');
});

test('a field is named after its label', () => {
  assert.equal(fieldName('Age for'), 'age-for');
  assert.equal(fieldName('Price (USD)'), 'price-usd');
  assert.equal(fieldName('Crème brûlée'), 'creme-brulee');
  assert.equal(fieldName('??'), 'field');
});
