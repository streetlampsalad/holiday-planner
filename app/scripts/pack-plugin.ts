// Packs plugin/ into the file the Claude desktop app takes (specs/0007, AI-15).
// Run after changing anything under plugin/:  node scripts/pack-plugin.ts
// The same source always gives the same bytes, so a test can tell when the file has fallen behind.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';

const FILES = ['.claude-plugin/plugin.json', '.mcp.json'];
const DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

export const packed = fileURLToPath(new URL('../../dist/holiday-planner.plugin', import.meta.url));

/** A zip that stores each file as it is, with no compression. */
export function pack(): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const name of FILES) {
    // A Windows checkout may have rewritten the line ends.
    const data = Buffer.from(readFileSync(new URL(`../../plugin/${name}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n'));
    const path = Buffer.from(name);
    // What both headers say about the file: version needed, flags, method, time, date, CRC, sizes, name length.
    const about = Buffer.alloc(26);
    about.writeUInt16LE(20, 0);
    about.writeUInt16LE(DATE, 8);
    about.writeUInt32LE(crc32(data), 10);
    about.writeUInt32LE(data.length, 14);
    about.writeUInt32LE(data.length, 18);
    about.writeUInt16LE(path.length, 22);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    about.copy(entry, 6);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, path);
    const header = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), about, path, data]);
    local.push(header);
    offset += header.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(FILES.length, 8);
  end.writeUInt16LE(FILES.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(packed, pack());
