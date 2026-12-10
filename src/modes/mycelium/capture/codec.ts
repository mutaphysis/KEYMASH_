// A capture's state as JSON (capture/, scripts/capture.ts): plain data as it is, and what JSON can't hold tagged —
// typed arrays (base64), Maps, Sets, NaN and the infinities, undefined. An object met twice is written once and
// referred to after, so what was one object (a ground's climate, the text the renderer's climate follows) is one
// object again when decoded: the renderer and the director compare some of them by identity. Anything else (a class
// instance, a function, a GL object) throws with where it was found: a snapshot holds plain data only.

type Tagged =
  | { $n: string }
  | { $u: 1 }
  | { $ta: string; b: string }
  | { $map: unknown[] }
  | { $set: unknown[] }
  | { $o: [string, unknown][] }
  | { $id: number; $v: unknown }
  | { $ref: number };

const TYPED = {
  Float32Array,
  Float64Array,
  Int8Array,
  Int16Array,
  Int32Array,
  Uint8Array,
  Uint8ClampedArray,
  Uint16Array,
  Uint32Array,
} as const;
type TypedName = keyof typeof TYPED;
type Typed = InstanceType<(typeof TYPED)[TypedName]>;

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const plain = (v: object) => {
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

/** `value` as JSON-safe data (stringify it as it comes) */
export function encode(value: unknown): unknown {
  // first: how often each object is met
  const seen = new Map<object, number>();
  const count = (v: unknown): void => {
    if (typeof v !== 'object' || v === null) return;
    const n = seen.get(v) ?? 0;
    seen.set(v, n + 1);
    if (n) return;
    if (Array.isArray(v) || v instanceof Set) for (const x of v) count(x);
    else if (v instanceof Map)
      for (const [k, x] of v) {
        count(k);
        count(x);
      }
    else if (!ArrayBuffer.isView(v)) for (const x of Object.values(v)) count(x);
  };
  count(value);
  const ids = new Map<object, number>();
  const write = (v: unknown, path: string): unknown => {
    if (v === undefined) return { $u: 1 };
    if (typeof v === 'number') return Number.isFinite(v) ? v : { $n: String(v) };
    if (typeof v === 'string' || typeof v === 'boolean' || v === null) return v;
    if (typeof v !== 'object') throw new Error(`capture codec: a ${typeof v} at ${path}`);
    const id = ids.get(v);
    if (id !== undefined) return { $ref: id };
    let out: unknown;
    const shared = (seen.get(v) ?? 0) > 1 ? ids.size : -1;
    if (shared >= 0) ids.set(v, shared);
    if (Array.isArray(v)) out = v.map((x, i) => write(x, `${path}.${i}`));
    else if (v instanceof Map) out = { $map: [...v].map(([k, x], i) => [write(k, `${path}.key${i}`), write(x, `${path}.${String(k)}`)]) };
    else if (v instanceof Set) out = { $set: [...v].map((x, i) => write(x, `${path}.${i}`)) };
    else if (ArrayBuffer.isView(v)) {
      const name = v.constructor.name;
      if (!(name in TYPED)) throw new Error(`capture codec: a ${name} at ${path}`);
      out = { $ta: name, b: toBase64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
    } else if (plain(v)) {
      const entries = Object.entries(v).map(([k, x]): [string, unknown] => [k, write(x, `${path}.${k}`)]);
      out = entries.some(([k]) => k.startsWith('$')) ? { $o: entries } : Object.fromEntries(entries);
    } else throw new Error(`capture codec: a ${v.constructor?.name ?? 'object'} at ${path}`);
    return shared >= 0 ? { $id: shared, $v: out } : out;
  };
  return write(value, '$');
}

/** encode's data back as it was */
export function decode<T>(data: unknown): T {
  const ids = new Map<number, unknown>();
  const read = (d: unknown): unknown => {
    if (typeof d !== 'object' || d === null) return d;
    if (Array.isArray(d)) return d.map(read);
    const t = d as Tagged;
    if ('$ref' in t) return ids.get(t.$ref);
    if ('$id' in t) {
      // made empty and named first, filled after: what refers back to it while it fills gets it
      const v = t.$v as Tagged | unknown[];
      const into = Array.isArray(v) ? [] : '$map' in v ? new Map() : '$set' in v ? new Set() : '$ta' in v || '$n' in v ? null : {};
      if (into === null) {
        const done = read(v);
        ids.set(t.$id, done);
        return done;
      }
      ids.set(t.$id, into);
      return fill(into, v);
    }
    return fill(Array.isArray(t) ? [] : '$map' in t ? new Map() : '$set' in t ? new Set() : {}, t);
  };
  const fill = (into: unknown, d: unknown): unknown => {
    if (Array.isArray(d)) {
      for (const x of d) (into as unknown[]).push(read(x));
      return into;
    }
    const t = d as Tagged;
    if ('$n' in t) return Number(t.$n);
    if ('$u' in t) return undefined;
    if ('$ta' in t) {
      const bytes = fromBase64(t.b);
      const C = TYPED[t.$ta as TypedName];
      return new C(bytes.buffer as ArrayBuffer, 0, bytes.byteLength / C.BYTES_PER_ELEMENT) as Typed;
    }
    if ('$map' in t) {
      for (const [k, x] of t.$map as [unknown, unknown][]) (into as Map<unknown, unknown>).set(read(k), read(x));
      return into;
    }
    if ('$set' in t) {
      for (const x of t.$set) (into as Set<unknown>).add(read(x));
      return into;
    }
    const o = into as Record<string, unknown>;
    for (const [k, x] of '$o' in t ? t.$o : Object.entries(t)) o[k] = read(x);
    return o;
  };
  return read(data) as T;
}
