// A small zip writer and reader for backups with photos. Photos are JPEGs, which don't shrink any
// further, so the writer stores files as they are (no compression): simple, quick, and any zip tool
// opens the result. The reader also takes compressed (deflated) files, for a backup someone has
// unzipped and zipped up again, where the browser can inflate them.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** The CRC-32 a zip file keeps for each file, to check it reads back the same. */
export function crc32(bytes: Uint8Array, crc = 0): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

export interface ZipInput {
  name: string;
  /** The file's contents, or a function that reads them when it's their turn (so they aren't all read at once). */
  data: Blob | Uint8Array<ArrayBuffer> | string | (() => Promise<Uint8Array<ArrayBuffer>>);
}

const encoder = new TextEncoder();

/** Date and time the way zip files keep them (local time, two-second steps). */
function dosTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const bytesOf = async (data: ZipInput['data']): Promise<Uint8Array<ArrayBuffer>> =>
  typeof data === 'function' ? data() : typeof data === 'string' ? (encoder.encode(data) as Uint8Array<ArrayBuffer>) : data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());

/** A zip file holding the files given, stored as they are. Read one file at a time, so big photos don't pile up in memory. */
export async function makeZip(files: ZipInput[], when = new Date()): Promise<Blob> {
  const { time, date } = dosTime(when);
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name) as Uint8Array<ArrayBuffer>;
    const bytes = await bytesOf(file.data);
    const crc = crc32(bytes);
    const size = bytes.length;
    if (offset + size > 0xffffffff) throw new Error('This backup is too big for one file (over 4 GB).');
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // names are UTF-8
    local.setUint16(8, 0, true); // stored
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(local.buffer, name, file.data instanceof Blob ? file.data : bytes);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true); // made by
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, time, true);
    entry.setUint16(14, date, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, size, true);
    entry.setUint32(24, size, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    const record = new Uint8Array(46 + name.length);
    record.set(new Uint8Array(entry.buffer), 0);
    record.set(name, 46);
    central.push(record);
    offset += 30 + name.length + size;
  }
  const centralSize = central.reduce((n, r) => n + r.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

export interface ZipEntry {
  name: string;
  /** Size once read, as the zip says. read() never gives more than this, whatever is packed inside. */
  size: number;
  /** The file's contents. Checks the size and CRC, so a damaged file is refused rather than restored. */
  read(): Promise<Blob>;
}

/** Whether a file starts like a zip file. */
export async function isZip(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
}

/**
 * Unpacks a deflated file, stopping as soon as it passes the size the zip gave for it. A tiny file
 * can be made to unpack to gigabytes, so it's counted as it comes, never read whole first.
 */
async function inflate(raw: Blob, size: number): Promise<Blob | null> {
  const reader = raw.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: BlobPart[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return total === size ? new Blob(parts) : null;
    total += value.length;
    if (total > size) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
}

const decoder = new TextDecoder();
const NOT_A_ZIP = 'That file is not a BrewHive backup.';

/** The files in a zip, read from its directory at the end. Each file's contents are only read when asked for. */
export async function readZip(file: Blob): Promise<ZipEntry[]> {
  const tailStart = Math.max(0, file.size - 22 - 0xffff);
  const tail = new Uint8Array(await file.slice(tailStart).arrayBuffer());
  const tv = new DataView(tail.buffer);
  let at = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === 0x06054b50) {
      at = i;
      break;
    }
  }
  if (at < 0) throw new Error(NOT_A_ZIP);
  const count = tv.getUint16(at + 10, true);
  const dirSize = tv.getUint32(at + 12, true);
  const dirOffset = tv.getUint32(at + 16, true);
  if (dirOffset + dirSize > file.size) throw new Error(NOT_A_ZIP);
  const dir = new Uint8Array(await file.slice(dirOffset, dirOffset + dirSize).arrayBuffer());
  const dv = new DataView(dir.buffer);
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > dir.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error(NOT_A_ZIP);
    const method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const packed = dv.getUint32(p + 20, true);
    const size = dv.getUint32(p + 24, true);
    const nameLength = dv.getUint16(p + 28, true);
    const extraLength = dv.getUint16(p + 30, true);
    const commentLength = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    const name = decoder.decode(dir.subarray(p + 46, p + 46 + nameLength));
    p += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/')) continue; // a folder
    entries.push({
      name,
      size,
      async read() {
        const head = new DataView(await file.slice(localOffset, localOffset + 30).arrayBuffer());
        if (head.getUint32(0, true) !== 0x04034b50) throw new Error(`${name} in the backup is damaged.`);
        const start = localOffset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const raw = file.slice(start, start + packed);
        let out: Blob | null;
        if (method === 0) out = packed === size ? raw : null;
        else if (method === 8 && typeof DecompressionStream !== 'undefined') {
          out = await inflate(raw, size);
        } else throw new Error(`${name} in the backup is compressed in a way this browser can't read.`);
        if (!out || crc32(new Uint8Array(await out.arrayBuffer())) !== crc) throw new Error(`${name} in the backup is damaged.`);
        return out;
      },
    });
  }
  return entries;
}
