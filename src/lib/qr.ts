// Draws QR codes for short links (ISO/IEC 18004), so making one needs no library and no website. Text
// goes in as bytes, at error correction level M: a code still reads with about 15% of it damaged.

/** For versions 1 to 10 at level M: error correction codewords in each block, and the data codewords in each block. */
const BLOCKS: { ec: number; data: number[] }[] = [
  { ec: 10, data: [16] },
  { ec: 16, data: [28] },
  { ec: 26, data: [44] },
  { ec: 18, data: [32, 32] },
  { ec: 24, data: [43, 43] },
  { ec: 16, data: [27, 27, 27, 27] },
  { ec: 18, data: [31, 31, 31, 31] },
  { ec: 22, data: [38, 38, 39, 39] },
  { ec: 22, data: [36, 36, 36, 37, 37] },
  { ec: 26, data: [43, 43, 43, 43, 44] },
];
/** Where the small alignment squares go, by version. */
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

// Arithmetic in GF(256), which the error correction is worked out in.
const EXP: number[] = [];
const LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x > 255) x ^= 0x11d;
}
const times = (a: number, b: number) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function errorCorrection(data: number[], count: number): number[] {
  let generator = [1];
  for (let i = 0; i < count; i++) {
    const next = [...generator, 0];
    generator.forEach((g, j) => (next[j + 1] ^= times(g, EXP[i])));
    generator = next;
  }
  const rest = [...data, ...Array<number>(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i];
    if (lead) generator.forEach((g, j) => (rest[i + j] ^= times(g, lead)));
  }
  return rest.slice(data.length);
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** The text as codewords, padded to the version's size, split into blocks and woven together. */
function codewords(bytes: Uint8Array, version: number): number[] {
  const { ec, data } = BLOCKS[version - 1];
  const bits: number[] = [];
  const put = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const room = sum(data) * 8;
  put(0, Math.min(4, room - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) put(pad, 8);
  const all: number[] = [];
  for (let i = 0; i < bits.length; i += 8) all.push(parseInt(bits.slice(i, i + 8).join(''), 2));

  let at = 0;
  const blocks = data.map((size) => all.slice(at, (at += size)));
  const checks = blocks.map((b) => errorCorrection(b, ec));
  const out: number[] = [];
  for (let i = 0; i < Math.max(...data); i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ec; i++) for (const c of checks) out.push(c[i]);
  return out;
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** A value followed by its remainder, as the format and version squares have. */
function withRemainder(value: number, generator: number, bits: number): number {
  let rest = value << bits;
  for (let i = 31; i >= bits; i--) if ((rest >>> i) & 1) rest ^= generator << (i - bits);
  return (value << bits) | rest;
}

/** How hard a pattern is to read: long runs, solid squares, lookalikes of the corner marks, too much of one color. */
function penalty(m: boolean[][]): number {
  const size = m.length;
  let score = 0;
  let dark = 0;
  const lines = [...m, ...m.map((_, c) => m.map((row) => row[c]))];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    const text = line.map((d) => (d ? '1' : '0')).join('');
    for (const mark of ['10111010000', '00001011101']) for (let i = text.indexOf(mark); i >= 0; i = text.indexOf(mark, i + 1)) score += 40;
  }
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++) {
      if (m[r][c]) dark++;
      if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3;
    }
  return score + Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
}

/** The code as rows of squares, true for dark, without the blank border. */
export function qrCode(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const version = BLOCKS.findIndex((b, i) => 4 + (i < 9 ? 8 : 16) + bytes.length * 8 <= sum(b.data) * 8) + 1;
  if (!version) throw new Error('Too long for a QR code');
  const size = 17 + version * 4;
  const grid: (boolean | null)[][] = Array.from({ length: size }, () => Array<boolean | null>(size).fill(null));
  const set = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && c >= 0 && r < size && c < size) grid[r][c] = dark;
  };

  // The corner marks with their white edge, the alignment squares, and the dotted timing lines.
  for (const [r, c] of [[3, 3], [3, size - 4], [size - 4, 3]])
    for (let y = -4; y <= 4; y++)
      for (let x = -4; x <= 4; x++) {
        const ring = Math.max(Math.abs(x), Math.abs(y));
        set(r + y, c + x, ring !== 2 && ring !== 4);
      }
  const centers = ALIGN[version - 1];
  for (const r of centers)
    for (const c of centers) {
      if (grid[r][c] !== null) continue;
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(r + y, c + x, Math.max(Math.abs(x), Math.abs(y)) !== 1);
    }
  for (let i = 8; i < size - 8; i++) {
    grid[6][i] = i % 2 === 0;
    grid[i][6] = i % 2 === 0;
  }

  /** The error correction level and the mask, twice, and the square that's always dark. */
  const format = (mask: number) => {
    const bits = withRemainder(mask, 0x537, 10) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const dark = ((bits >> i) & 1) === 1;
      set(i < 6 ? i : i < 8 ? i + 1 : size - 15 + i, 8, dark);
      set(8, i < 8 ? size - 1 - i : i < 9 ? 7 : 14 - i, dark);
    }
    set(size - 8, 8, true);
  };
  format(0);
  if (version >= 7) {
    const bits = withRemainder(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >> i) & 1) === 1;
      set(Math.floor(i / 3), size - 11 + (i % 3), dark);
      set(size - 11 + (i % 3), Math.floor(i / 3), dark);
    }
  }

  // The data fills what's left in pairs of columns from the right, up then down.
  const words = codewords(bytes, version);
  const data: { r: number; c: number; dark: boolean }[] = [];
  let up = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let i = 0; i < size; i++)
      for (const c of [right, right - 1]) {
        const r = up ? size - 1 - i : i;
        if (grid[r][c] !== null) continue;
        const n = data.length;
        data.push({ r, c, dark: n < words.length * 8 && ((words[n >> 3] >> (7 - (n % 8))) & 1) === 1 });
      }
    up = !up;
  }

  let best: boolean[][] = [];
  let least = Infinity;
  MASKS.forEach((mask, i) => {
    format(i);
    for (const { r, c, dark } of data) grid[r][c] = dark !== mask(r, c);
    const score = penalty(grid as boolean[][]);
    if (score < least) {
      least = score;
      best = grid.map((row) => [...row]) as boolean[][];
    }
  });
  return best;
}

/** The blank border scanners need. */
export const QR_QUIET = 4;

/** The dark squares as one SVG path, border included in the coordinates. */
export function qrPath(code: boolean[][]): string {
  return code.flatMap((row, r) => row.flatMap((dark, c) => (dark ? [`M${c + QR_QUIET} ${r + QR_QUIET}h1v1h-1z`] : []))).join('');
}
