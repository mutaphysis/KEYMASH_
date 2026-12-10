// A PNG's text chunks: a capture's state rides in frame.png as a compressed iTXt chunk (UTF-8: any text is a
// program), which image viewers ignore and scripts/capture.ts reads back.
import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** each chunk: its type, its data */
function* chunks(png: Buffer): Generator<{ type: string; data: Buffer; at: number }> {
  if (!png.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG');
  for (let at = 8; at + 12 <= png.length;) {
    const len = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    yield { type, data: png.subarray(at + 8, at + 8 + len), at };
    at += 12 + len;
  }
}

/** `png` with `text` under `key` in a compressed iTXt chunk, before its end */
export function withText(png: Buffer, key: string, text: string): Buffer {
  const end = [...chunks(png)].find((c) => c.type === 'IEND');
  if (!end) throw new Error('PNG without IEND');
  // keyword, NUL, compressed, deflate, no language tag, no translated keyword, the text
  const data = Buffer.concat([Buffer.from(key, 'latin1'), Buffer.from([0, 1, 0, 0, 0]), deflateSync(Buffer.from(text, 'utf8'))]);
  const body = Buffer.concat([Buffer.from('iTXt', 'latin1'), data]);
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), 8 + data.length);
  return Buffer.concat([png.subarray(0, end.at), chunk, png.subarray(end.at)]);
}

/** the text under `key` in one of the PNG's iTXt chunks, or null */
export function textOf(png: Buffer, key: string): string | null {
  for (const c of chunks(png)) {
    if (c.type !== 'iTXt') continue;
    const nul = c.data.indexOf(0);
    if (c.data.toString('latin1', 0, nul) !== key) continue;
    const compressed = c.data[nul + 1] === 1;
    // past the language tag and the translated keyword (each NUL-ended)
    const lang = c.data.indexOf(0, nul + 3);
    const rest = c.data.subarray(c.data.indexOf(0, lang + 1) + 1);
    return (compressed ? inflateSync(rest) : rest).toString('utf8');
  }
  return null;
}
