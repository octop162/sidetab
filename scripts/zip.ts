/**
 * Pack dist/ into sidetab-<version>.zip, ready for the Chrome Web Store
 * (manifest.json at the top). The version comes from dist/manifest.json.
 * Written with node:zlib alone, so packaging needs no extra dependency.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const manifestPath = join(dist, 'manifest.json');

if (!existsSync(manifestPath)) {
  throw new Error('dist/manifest.json not found: run `npm run build` first');
}

const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
const version: unknown =
  typeof manifest === 'object' && manifest !== null ? Reflect.get(manifest, 'version') : undefined;
if (typeof version !== 'string') throw new Error('dist/manifest.json has no version');

/** Date and time in the MS-DOS format zip headers use. */
function dosDateTime(date: Date): { time: number; date: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((Math.max(date.getFullYear(), 1980) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

// Paths inside the zip use '/', whatever the OS.
const files = readdirSync(dist, { recursive: true, encoding: 'utf8' })
  .filter((path) => statSync(join(dist, path)).isFile())
  .map((path) => path.replaceAll('\\', '/'))
  .toSorted();

const UTF8_NAMES = 0x0800;
const STORE = 0;
const DEFLATE = 8;

const locals: Buffer[] = [];
const centrals: Buffer[] = [];
let offset = 0;

for (const name of files) {
  const fullPath = join(dist, name);
  const data = readFileSync(fullPath);
  const deflated = deflateRawSync(data, { level: 9 });
  // Keep the file as is when compression does not help (the PNG icons).
  const [method, body] = deflated.length < data.length ? [DEFLATE, deflated] : [STORE, data];
  const nameBytes = Buffer.from(name, 'utf8');
  const { time, date } = dosDateTime(statSync(fullPath).mtime);
  const crc = crc32(data);

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // version needed to extract
  local.writeUInt16LE(UTF8_NAMES, 6);
  local.writeUInt16LE(method, 8);
  local.writeUInt16LE(time, 10);
  local.writeUInt16LE(date, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  local.writeUInt16LE(0, 28); // extra field length
  locals.push(local, nameBytes, body);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4); // version made by
  central.writeUInt16LE(20, 6); // version needed to extract
  central.writeUInt16LE(UTF8_NAMES, 8);
  central.writeUInt16LE(method, 10);
  central.writeUInt16LE(time, 12);
  central.writeUInt16LE(date, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  // Extra field, comment, disk number, attributes: all zero.
  central.writeUInt32LE(offset, 42);
  centrals.push(central, nameBytes);

  offset += local.length + nameBytes.length + body.length;
}

const centralSize = centrals.reduce((n, buf) => n + buf.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8); // entries on this disk
end.writeUInt16LE(files.length, 10); // entries in total
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);

const outName = `sidetab-${version}.zip`;
const zip = Buffer.concat([...locals, ...centrals, end]);
writeFileSync(join(root, outName), zip);
process.stdout.write(`${outName}: ${files.length} files, ${zip.length} bytes\n`);
