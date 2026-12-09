// A stand-in for the OpenStreetMap tile server, for browser tests only. It is started by
// playwright.config.ts and reached only through NEXT_PUBLIC_MAP_TILE_URL, which the e2e build points here,
// so the tests never call the real map servers. Every tile is the same plain 256×256 PNG.
import { createServer } from 'node:http';
import { deflateSync } from 'node:zlib';

const PORT = 3103;

// A 256×256 light-green PNG, built once (one filter byte plus RGB per pixel per row).
function plainTile() {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(256, 0); header.writeUInt32BE(256, 4); header[8] = 8; header[9] = 2; // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(256 * 3, Buffer.from([0xdc, 0xef, 0xd8]))]);
  const pixels = Buffer.concat(Array.from({ length: 256 }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}
const TILE = plainTile();

createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/__health') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); return; }
  if (req.method === 'GET' && /^\/\d+\/\d+\/\d+\.png$/.test(url.pathname)) {
    res.writeHead(200, { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    res.end(TILE);
    return;
  }
  res.writeHead(404); res.end();
}).listen(PORT, () => console.log(`fake tiles listening on ${PORT}`));
