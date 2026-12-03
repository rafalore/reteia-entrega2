/**
 * test-fixtures.ts - Minimal XLSX builder for knowledge ingestion tests.
 *
 * Builds a valid (stored-entry, no compression) ZIP container with
 * xl/sharedStrings.xml + xl/worksheets/sheet1.xml so extractXlsxText can be
 * exercised end-to-end through the system `unzip` binary without shipping
 * binary fixtures or adding JSZip as a dependency. Only used by tests.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

/** crc32 - Standard IEEE CRC32 over a buffer. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** escapeXml - Minimal XML text-node escaping for fixture content. */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * buildStoredZip - Serialize entries into a ZIP with stored (uncompressed)
 * members. Enough for `unzip -p` to read them back.
 * @param entries - Map of archive path to UTF-8 content.
 * @returns The ZIP file bytes.
 */
export function buildStoredZip(entries: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, 'utf-8');
    const data = Buffer.from(content, 'utf-8');
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(0, 8); // method: stored
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0x21, 12); // date (1980-01-01)
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra len
    locals.push(local, nameBuf, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0, 8); // flags
    central.writeUInt16LE(0, 10); // method
    central.writeUInt16LE(0, 12); // time
    central.writeUInt16LE(0x21, 14); // date
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(0, 30); // extra + comment lens, disk start
    central.writeUInt16LE(0, 34); // internal attrs
    central.writeUInt32LE(0, 36); // external attrs
    central.writeUInt32LE(offset, 42); // local header offset
    centrals.push(Buffer.concat([central, nameBuf]));

    offset += 30 + nameBuf.length + data.length;
  }

  const cdStart = offset;
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(cdStart, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

/**
 * buildMinimalXlsx - Build a one-sheet XLSX where every cell is a shared
 * string (the layout real Excel files use for text-heavy sheets).
 * @param rows - Cell values per row.
 * @returns The .xlsx file bytes.
 */
export function buildMinimalXlsx(rows: string[][]): Buffer {
  const shared: string[] = [];
  const index = new Map<string, number>();
  const cellRef = (row: number, col: number) => {
    let letters = '';
    let c = col;
    do {
      letters = String.fromCharCode(65 + (c % 26)) + letters;
      c = Math.floor(c / 26) - 1;
    } while (c >= 0);
    return `${letters}${row}`;
  };
  const rowXml = rows
    .map((row, r) => {
      const cells = row
        .map((value, c) => {
          let i = index.get(value);
          if (i === undefined) {
            i = shared.length;
            shared.push(value);
            index.set(value, i);
          }
          return `<c r="${cellRef(r + 1, c)}" t="s"><v>${i}</v></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join('');

  return buildStoredZip({
    'xl/sharedStrings.xml':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">` +
      shared.map((s) => `<si><t>${escapeXml(s)}</t></si>`).join('') +
      `</sst>`,
    'xl/worksheets/sheet1.xml':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`,
  });
}
