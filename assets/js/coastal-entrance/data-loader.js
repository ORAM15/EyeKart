// data-loader.js — Coastal entrance data loading.
//
// Loads the packed dune keys defined by DESIGN.md section 5 and
// tools/coastal/pack.py (the format definition):
//   dunes.bin(.gz): 64-byte header, magic "SPXDUN1", version 1,
//     u16 W/H/keys, f32 cell/loop/bay/h0, u16 mrows/mcols, then per key
//     H*W uint16 heights (mm above h0, row-major, axis 0 = across-coast,
//     row 0 = sea edge), then per key-pair mrows*mcols int8 movement maps
//     (half-cell units along the across-coast axis, + toward the sea).
//   The 1.25x dune exaggeration is NOT baked into the keys; the renderer
//   applies it (see render.wgsl / coastal.js uniforms).
//
// Also provides generateSyntheticDunes(): a small, clearly-marked
// synthetic fixture (a few dune-like ridges + a shoreline) in the exact
// same in-memory layout, so the renderer can be developed and tested
// before the real offline dune generation lands. Synthetic data is NEVER
// shipped as real data; coastal.js reports which source is in use.
//
// Clean-room note: everything here is our own code, written from the
// design doc and the pack.py format docstring. No reference-repo code.

export const DUNE = Object.freeze({
  MAGIC: 'SPXDUN1',
  VERSION: 1,
  HEADER_BYTES: 64,
  W: 352,          // along-coast cells
  H: 400,          // across-coast cells (row 0 = sea edge)
  KEYS: 32,        // height keys per 40 s loop
  CELL: 0.75,      // metres per cell
  LOOP_T: 40,      // seconds per loop
  BAY_D: 60,       // metres per bay (camera retreat per loop)
  BLOCK: 8,        // cells per movement-map block
  MROWS: 50,       // H / BLOCK
  MCOLS: 44,       // W / BLOCK
  H0: -4.0,        // height offset, metres (stored = round((h - H0) * 1000))
  EXAGGERATION: 1.25, // dune height exaggeration, applied in the renderer
});

// ---------------------------------------------------------------------------
// Packed-data parsing
// ---------------------------------------------------------------------------

export function parseDunesBin(buffer) {
  if (!(buffer instanceof ArrayBuffer)) {
    throw new Error('parseDunesBin: expected an ArrayBuffer');
  }
  if (buffer.byteLength < DUNE.HEADER_BYTES) {
    throw new Error(`parseDunesBin: file too small (${buffer.byteLength} bytes)`);
  }
  const view = new DataView(buffer);
  let magic = '';
  for (let i = 0; i < 7; i++) magic += String.fromCharCode(view.getUint8(i));
  if (magic !== DUNE.MAGIC) {
    throw new Error(`parseDunesBin: bad magic ${JSON.stringify(magic)} (expected ${DUNE.MAGIC})`);
  }
  const version = view.getUint8(7);
  if (version !== DUNE.VERSION) {
    throw new Error(`parseDunesBin: unsupported version ${version}`);
  }
  const W = view.getUint16(8, true);
  const H = view.getUint16(10, true);
  const keys = view.getUint16(12, true);
  const cell = view.getFloat32(14, true);
  const loop = view.getFloat32(18, true);
  const bay = view.getFloat32(22, true);
  const h0 = view.getFloat32(26, true);
  const mrows = view.getUint16(30, true);
  const mcols = view.getUint16(32, true);
  if (W !== DUNE.W || H !== DUNE.H || keys !== DUNE.KEYS) {
    throw new Error(
      `parseDunesBin: unexpected grid ${W}x${H}x${keys} (expected ${DUNE.W}x${DUNE.H}x${DUNE.KEYS})`,
    );
  }
  const cellsPerKey = W * H;
  const bytesPerKey = cellsPerKey * 2;
  const movePerPair = mrows * mcols;
  const need = DUNE.HEADER_BYTES + keys * bytesPerKey + keys * movePerPair;
  if (buffer.byteLength < need) {
    throw new Error(`parseDunesBin: truncated file (${buffer.byteLength} < ${need} bytes)`);
  }
  const heights = [];
  for (let k = 0; k < keys; k++) {
    heights.push(new Uint16Array(buffer, DUNE.HEADER_BYTES + k * bytesPerKey, cellsPerKey));
  }
  const moves = [];
  const moveBase = DUNE.HEADER_BYTES + keys * bytesPerKey;
  for (let k = 0; k < keys; k++) {
    moves.push(new Int8Array(buffer, moveBase + k * movePerPair, movePerPair));
  }
  return {
    source: 'real',
    W, H, keys, cell, loop, bay, h0, mrows, mcols,
    heights, moves,
  };
}

/** Fetch dunes.bin[.gz] and gunzip with DecompressionStream (main thread;
 *  workers were considered but CSP + simplicity favour the main thread for
 *  a one-off ~9 MB unpack). Returns the parsed pack. */
export async function loadDunes(url) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`loadDunes: ${url} -> HTTP ${res.status}`);
  let buf = await res.arrayBuffer();
  if (url.endsWith('.gz')) {
    const ds = new DecompressionStream('gzip');
    const stream = new Response(new Blob([buf]).stream().pipeThrough(ds));
    buf = await stream.arrayBuffer();
  }
  return parseDunesBin(buf);
}

// ---------------------------------------------------------------------------
// Synthetic fixture (clearly marked test data — never shipped as real data)
// ---------------------------------------------------------------------------

// Deterministic 2D value noise, our own tiny implementation.
function makeNoise(seed) {
  const hash = (x, y) => {
    let h = (x * 374761393 + y * 668265263 + seed * 974634211) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  };
  const smooth = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const a = hash(xi, yi), b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    const u = smooth(xf), v = smooth(yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/**
 * Build 32 synthetic height keys in the exact dunes.bin layout.
 * Terrain: sea bed sloping down toward row 0 (sea edge), a shoreline
 * around row ~205, then three dune ridge lines running along the coast
 * inland, with noise. Keys advance a 12 m along-coast drift over the
 * loop (0.375 m = 1 half-cell per key-pair, so the movement maps are
 * exactly consistent with the keys) plus a one-cycle-per-loop crest
 * breathing. Movement maps: +1 half-cell toward the sea in dune blocks,
 * 0 in the sea — matching the format's sign convention.
 */
export function generateSyntheticDunes() {
  const { W, H, KEYS, H0, MROWS, MCOLS } = DUNE;
  const noise = makeNoise(1337);
  const noise2 = makeNoise(777);
  // Mean shoreline row, varying gently along the coast so the waterline
  // is not a straight ruler line.
  const shoreRowAt = (c) => 205 + 6 * Math.sin(c * 0.02) + 3 * Math.sin(c * 0.057 + 1.3);
  const heights = [];
  const moves = [];
  // Ridge centre rows (inland of the shoreline) and crest heights.
  const ridges = [
    { row: 232, amp: 7.5, width: 16 },
    { row: 268, amp: 11.0, width: 22 },
    { row: 318, amp: 8.0, width: 26 },
  ];
  for (let k = 0; k < KEYS; k++) {
    const drift = (12 * k) / KEYS; // metres along +x, total 12 m per loop
    const breathe = 1 + 0.03 * Math.sin((2 * Math.PI * k) / KEYS);
    const key = new Uint16Array(W * H);
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const shoreRow = shoreRowAt(c);
        const x = c * DUNE.CELL + drift; // along-coast position, metres
        const z = (r - shoreRow) * DUNE.CELL; // across-coast, 0 at shoreline
        let h;
        if (z < 0) {
          // Sea bed: gentle slope down to about -3.5 m at the far edge,
          // with long low swells along the coast.
          h = -0.4 + 0.022 * z + 0.35 * Math.sin(x * 0.021 + 1.3) * Math.min(1, -z / 40);
        } else {
          // Beach: rises from the waterline, then dune ridges.
          h = 0.25 + 0.012 * z;
          for (const rg of ridges) {
            const dz = (r - rg.row) * DUNE.CELL;
            h += rg.amp * Math.exp(-(dz * dz) / (2 * rg.width * rg.width));
          }
          // Rolling dune texture: a few octaves of value noise.
          const n = noise(x * 0.045, r * 0.05) * 0.65
            + noise(x * 0.11 + 40, r * 0.13) * 0.35;
          h += (n - 0.5) * 2.4 * Math.min(1, z / 30);
          // Wind ripples across the wind (small, along-coast).
          h += 0.18 * Math.sin(x * 0.9 + noise2(x * 0.05, r * 0.02) * 6.0)
            * Math.min(1, z / 25);
          h *= breathe;
        }
        // Blend the two regimes smoothly across the shoreline.
        const t = Math.max(0, Math.min(1, (z + 3) / 6));
        if (z >= -3 && z < 3) {
          const sea = -0.4 + 0.022 * z;
          const land = 0.25 + 0.012 * z;
          h = sea * (1 - t) + land * t;
        }
        key[r * W + c] = Math.max(0, Math.min(65535, Math.round((h - H0) * 1000)));
      }
    }
    heights.push(key);
  }
  for (let k = 0; k < KEYS; k++) {
    const map = new Int8Array(MROWS * MCOLS);
    for (let br = 0; br < MROWS; br++) {
      for (let bc = 0; bc < MCOLS; bc++) {
        // Dune blocks (inland of the shoreline) move +1 half-cell toward
        // the sea per key-pair; sea blocks are still. The shoreline
        // varies along the coast, so use the mean shoreline row here.
        map[br * MCOLS + bc] = br * DUNE.BLOCK >= 205 - 4 ? 1 : 0;
      }
    }
    moves.push(map);
  }
  return {
    source: 'synthetic',
    W, H, keys: KEYS, cell: DUNE.CELL, loop: DUNE.LOOP_T, bay: DUNE.BAY_D,
    h0: H0, mrows: MROWS, mcols: MCOLS,
    heights, moves,
    note: 'SYNTHETIC TEST DATA — generated by generateSyntheticDunes() in data-loader.js; '
      + 'not real dune data and never to be shipped as such.',
  };
}

// ---------------------------------------------------------------------------
// GPU upload
// ---------------------------------------------------------------------------

/** Upload a parsed pack to GPU textures. Returns { heightTex, moveTex }.
 *  heightTex: texture_2d_array<u32> r16uint [W, H, keys] (mm above h0).
 *  moveTex:   texture_2d_array<u32> r8uint  [mcols, mrows, keys], biased +33. */
export function uploadDunes(device, pack) {
  const heightTex = device.createTexture({
    label: 'coastal heights',
    size: [pack.W, pack.H, pack.keys],
    format: 'r16uint',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  for (let k = 0; k < pack.keys; k++) {
    device.queue.writeTexture(
      { texture: heightTex, origin: [0, 0, k] },
      pack.heights[k],
      { bytesPerRow: pack.W * 2, rowsPerImage: pack.H },
      [pack.W, pack.H, 1],
    );
  }
  const moveTex = device.createTexture({
    label: 'coastal movement maps',
    size: [pack.mcols, pack.mrows, pack.keys],
    format: 'r8uint',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  for (let k = 0; k < pack.keys; k++) {
    const biased = new Uint8Array(pack.mrows * pack.mcols);
    for (let i = 0; i < biased.length; i++) biased[i] = pack.moves[k][i] + 33;
    device.queue.writeTexture(
      { texture: moveTex, origin: [0, 0, k] },
      biased,
      { bytesPerRow: pack.mcols, rowsPerImage: pack.mrows },
      [pack.mcols, pack.mrows, 1],
    );
  }
  return { heightTex, moveTex };
}
