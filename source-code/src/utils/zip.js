/**
 * Minimal ZIP reader and writer (an .xlsx file is a ZIP archive of XML files), built on the
 * browser's own compression (DecompressionStream / CompressionStream, 'deflate-raw').
 * Supports what spreadsheet files use: stored and deflated entries, no encryption, no ZIP64.
 */

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;

/**
 * Runs bytes through a browser compression stream.
 * @param {Uint8Array} bytes
 * @param {CompressionStream | DecompressionStream} stream
 * @returns {Promise<Uint8Array>}
 */
async function pipe(bytes, stream) {
  const out = new Response(new Blob([/** @type {BlobPart} */ (bytes)]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/**
 * Lists the entries of a ZIP archive; `read(name)` returns an entry's uncompressed bytes (or null).
 * @param {ArrayBuffer} buffer
 * @returns {{ names: string[], read: (name: string) => Promise<Uint8Array | null> }}
 */
export function openZip(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === SIG_END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('Not an Excel (.xlsx) file: the ZIP structure was not found.');
  const count = view.getUint16(end + 10, true);
  let pos = view.getUint32(end + 16, true);
  if (count === 0xffff || pos === 0xffffffff) throw new Error('This Excel file is too large to be read (ZIP64).');
  const decoder = new TextDecoder();
  /** @type {Map<string, { method: number, size: number, local: number, flags: number }>} */
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(pos, true) !== SIG_CENTRAL) throw new Error('Damaged Excel file (ZIP central directory).');
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    const size = view.getUint32(pos + 20, true);
    const nameLength = view.getUint16(pos + 28, true);
    const extraLength = view.getUint16(pos + 30, true);
    const commentLength = view.getUint16(pos + 32, true);
    const local = view.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLength));
    entries.set(name, { method, size, local, flags });
    pos += 46 + nameLength + extraLength + commentLength;
  }
  return {
    names: [...entries.keys()],
    async read(name) {
      const entry = entries.get(name) ?? entries.get(name.replace(/^\//, ''));
      if (!entry) return null;
      if (entry.flags & 1) throw new Error('Encrypted Excel files cannot be read: save the file without a password.');
      const at = entry.local;
      if (view.getUint32(at, true) !== SIG_LOCAL) throw new Error('Damaged Excel file (ZIP entry).');
      const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
      const data = bytes.subarray(start, start + entry.size);
      if (entry.method === 0) return data;
      if (entry.method === 8) return pipe(data, new DecompressionStream('deflate-raw'));
      throw new Error(`Unsupported compression in the Excel file (method ${entry.method}).`);
    },
  };
}

/** @type {Uint32Array | null} */
let crcTable = null;
/** @param {Uint8Array} bytes */
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds a ZIP archive (entries deflated).
 * @param {{ name: string, data: Uint8Array | string }[]} files
 * @returns {Promise<Blob>}
 */
export async function createZip(files) {
  const encoder = new TextEncoder();
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  /** @type {Uint8Array[]} */
  const parts = [];
  /** @type {Uint8Array[]} */
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const raw = typeof file.data === 'string' ? encoder.encode(file.data) : file.data;
    const packed = await pipe(raw, new CompressionStream('deflate-raw'));
    const crc = crc32(raw);
    const header = (/** @type {number} */ size, /** @type {boolean} */ isCentral) => {
      const h = new Uint8Array(size);
      const v = new DataView(h.buffer);
      let p = 0;
      v.setUint32(p, isCentral ? SIG_CENTRAL : SIG_LOCAL, true);
      p += 4;
      if (isCentral) {
        v.setUint16(p, 20, true); // version made by
        p += 2;
      }
      v.setUint16(p, 20, true); // version needed
      v.setUint16(p + 2, 0x0800, true); // UTF-8 names
      v.setUint16(p + 4, 8, true); // deflate
      v.setUint16(p + 6, time, true);
      v.setUint16(p + 8, date, true);
      v.setUint32(p + 10, crc, true);
      v.setUint32(p + 14, packed.length, true);
      v.setUint32(p + 18, raw.length, true);
      v.setUint16(p + 22, name.length, true);
      if (isCentral) v.setUint32(p + 36, offset, true); // local header offset (byte 42)
      h.set(name, size - name.length);
      return h;
    };
    const local = header(30 + name.length, false);
    central.push(header(46 + name.length, true));
    parts.push(local, packed);
    offset += local.length + packed.length;
  }
  const centralSize = central.reduce((sum, c) => sum + c.length, 0);
  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  v.setUint32(0, SIG_END, true);
  v.setUint16(8, files.length, true);
  v.setUint16(10, files.length, true);
  v.setUint32(12, centralSize, true);
  v.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end].map(p => /** @type {BlobPart} */ (p)), {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
