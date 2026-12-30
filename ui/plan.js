"use strict";
/* Reads the edit, then decides which passage of the measured tape plays where. No drawing here, only numbers. */
(() => {
/* quiet passages of the reference: first frame, last, what breaks, screen colour, how much happens (1-3) */
const CALM = [[3,12,"plain","green",1],[47,57,"flip","mint",3],[58,79,"top","mint",1],[95,126,"low","green",3],[151,164,"strip","amber",2],[165,180,"strip","yellow",2],[181,190,"low","lime",1],[206,252,"plain","green",1],[254,264,"strip","lime",2],[336,378,"plain","lime",1],
  [380,445,"strip","green",3],[446,463,"top","green",1],[464,481,"low","lime",1],[536,559,"low","amber",2],[560,597,"lean","green",3],[598,608,"lean","yellow",2],[611,617,"top","blue",1],[641,661,"top","lime",2],[682,697,"top","teal",1],[716,733,"top","dark",1],[734,753,"top","pale",1],[790,809,"curl","cyan",3],[810,821,"strip","green",3]];
/* its restless ones: another colour, size and break on every frame */
const FAST = [[482,530],[13,46],[125,150],[307,333],[754,789],[265,298]];
const RATE = 22.027, median = a => { const b = Float64Array.from(a).sort(); return b.length ? b[b.length >> 1] : 0; };

/* small: one RGBA picture of w*h per frame, in the order they are shown */
function readEdit(small, w, h, fps) {
  const n = small.length, px = w * h, d = new Float64Array(n), like = new Float64Array(n).fill(1), light = new Float64Array(n); let ph = null;
  for (let f = 0; f < n; f++) {
    const a = small[f], b = f ? small[f - 1] : null, hist = new Float64Array(64); let s = 0, l = 0;
    for (let i = 0; i < px * 4; i += 4) {
      if (b) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      l += a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114; hist[(a[i] >> 6) * 16 + (a[i + 1] >> 6) * 4 + (a[i + 2] >> 6)]++;
    }
    d[f] = s / px / 3; light[f] = l / px / 255;
    if (ph) { const m = px / 64; let ab = 0, aa = 0, bb = 0; for (let i = 0; i < 64; i++) { const x = hist[i] - m, y = ph[i] - m; ab += x * y; aa += x * x; bb += y * y; } like[f] = ab / Math.sqrt(aa * bb + 1e-9); }
    ph = hist;
  }
  // how many frames one drawing is held: count the frames that really change against the strongest change near them
  let real = 0, seen = 0;
  for (let f = 1; f < n; f++) { let top = 0; for (let i = Math.max(1, f - 4); i <= Math.min(n - 1, f + 4); i++) top = Math.max(top, Math.min(d[i], 25)); if (top < 1) continue; seen++; if (d[f] > 0.3 * Math.min(top, 14)) real++; }
  let hold = seen > 8 ? seen / Math.max(1, real) : 1; if (hold < 1.4) hold = 1; if (fps / hold > 32) hold = Math.max(hold, Math.round(fps / 30));
  const part = hold - Math.floor(hold), free = part > 0.25 && part < 0.75 ? [Math.floor(hold), Math.ceil(hold)] : [Math.round(hold)], start = [];
  if (free.length === 1 && free[0] === 1) for (let f = 0; f < n; f++) start.push(f);
  else {                                                 // split the frames into drawings so that the changes fall between them
    const lim = Math.ceil(hold) + 1, best = new Float64Array(n + 1).fill(-1e9), back = new Int32Array(n + 1), g = d.map(x => Math.log1p(x)); best[0] = 0;
    for (let e = 1; e <= n; e++) for (let len = 1; len <= lim && len <= e; len++) { const a = e - len; let c = best[a] + g[a] - (free.includes(len) ? 0 : 2.2); for (let i = a + 1; i < e; i++) c -= g[i]; if (c > best[e]) { best[e] = c; back[e] = a; } }
    for (let e = n; e > 0; e = back[e]) start.push(back[e]); start.reverse();
  }
  const drawOf = new Int32Array(n), m = start.length; start.forEach((a, i) => { for (let f = a; f < (i + 1 < m ? start[i + 1] : n); f++) drawOf[f] = i; });
  const cuts = [0];
  for (let i = 1; i < m; i++) {
    const f = start[i], near = []; for (let k = Math.max(1, i - 5); k <= Math.min(m - 1, i + 5); k++) if (k !== i) near.push(d[start[k]]);
    const usual = median(near), x = d[f], black = light[f] < 0.012 !== light[f - 1] < 0.012;
    if ((like[f] < 0.45 && x > 9 && x > 1.6 * usual) || (like[f] < 0.3 && x > 12 && x > 1.1 * usual) || (x > 30 && x > 2.4 * usual) || (black && x > 2)) cuts.push(i);
  }
  const lit = [...light].filter(x => x > 0.02);
  return { n, d, light, start, drawOf, cuts, drawings: m, rate: fps * m / n, fps, mean: lit.length ? lit.reduce((a, b) => a + b, 0) / lit.length : 0.3 };
}

/* -> [{a, b, kind: calm|fast|off, from, to}] over the drawings, a and b included */
function makePlan(edit, fast, seed) {
  const R = tapeRandom(seed * 7919 + 13), { cuts, drawings: m, rate, start, d } = edit, segs = [], long = Math.max(8, Math.round(rate * 2.6));
  cuts.forEach((a, i) => { const e = i + 1 < cuts.length ? cuts[i + 1] : m, parts = Math.max(1, Math.round((e - a) / long)); for (let p = 0; p < parts; p++) segs.push({ a: a + Math.round((e - a) * p / parts), b: a + Math.round((e - a) * (p + 1) / parts) - 1, kind: "calm" }); });
  if (fast) {                                            // the restless passages go where the edit itself cuts fastest, or moves most
    const quick = Math.max(3, Math.round(rate * 0.42)), spots = [], taken = [];
    for (let i = 0; i < segs.length;) { let j = i; while (j < segs.length && segs[j].b - segs[j].a + 1 <= quick) j++; if (j - i >= 4) spots.push({ i, j, w: 100 + j - i }); i = Math.max(j, i + 1); }
    segs.forEach((s, i) => { const n = s.b - s.a + 1; if (n >= rate * 0.5 && n <= rate * 2.8) { let v = 0; for (let k = s.a; k <= s.b; k++) v += Math.min(40, d[start[k]]); spots.push({ i, j: i + 1, w: v / n + (i > 0 ? 4 : 0) }); } });
    for (const s of spots.sort((a, b) => b.w - a.w)) { if (taken.length >= fast) break; if (taken.every(t => s.j + 1 < t.i || s.i > t.j + 1)) taken.push(s); }
    taken.sort((a, b) => b.i - a.i).forEach(s => segs.splice(s.i, s.j - s.i, { a: segs[s.i].a, b: segs[s.j - 1].b, kind: "fast" }));
  }
  let q = 0; const past = [];
  for (const s of segs) { if (s.kind === "fast") { [s.from, s.to] = FAST[(q++ + seed - 1) % FAST.length]; continue; } pick(s, rate, past, R); past.push(s.id); }
  return segs;
}
function pick(s, rate, past, R) {
  const need = (s.b - s.a) / rate * RATE, last = CALM[past[past.length - 1]]; let best = -1e9;
  CALM.forEach((c, i) => {
    let w = R() * 1.2; const ago = past.lastIndexOf(i); if (ago >= 0) w -= 3 / (past.length - ago) + (past.length - ago < 6 ? 2 : 0);
    if (c[1] - c[0] < need * 0.75) w -= 1.1;
    if (last) { if (last[2] === c[2]) w -= 1.2; if (last[3] === c[3]) w -= 0.6; if (last[4] === 1 && c[4] === 1) w -= 1; } else if (c[4] === 1) w -= 0.6;
    if (w > best) { best = w; s.id = i; }
  });
  [s.from, s.to] = CALM[s.id]; s.kind = "calm";
}
function anotherPassage(segs, i, rate, turn) {
  const s = segs[i]; if (s.kind === "fast") { const k = FAST.findIndex(f => f[0] === s.from); [s.from, s.to] = FAST[(k + 1) % FAST.length]; return; }
  pick(s, rate, [segs[i + 1], segs[i - 1], s].filter(x => x && x.id !== undefined).map(x => x.id), tapeRandom(turn * 104729 + i));
}
function setKind(segs, i, kind, rate, turn) {
  const s = segs[i]; if (kind === "fast") { s.kind = "fast"; [s.from, s.to] = FAST[turn % FAST.length]; delete s.id; } else if (kind === "calm") { s.kind = "calm"; anotherPassage(segs, i, rate, turn); } else s.kind = "off";
}
/* which frame of the reference drawing i carries; the first drawing of a shot takes the frame before its passage, as the reference jumps in too */
function refOf(s, i, rate) {
  const n = s.b - s.a + 1; let j = i - s.a; if (s.kind === "fast") return s.from + j % (s.to - s.from + 1); if (n >= 6 && j === 0) return s.from - 1;
  const k = n >= 6 ? n - 1 : n; if (n >= 6) j--; return Math.round(s.from + j * Math.min(RATE / rate, (s.to - s.from) / Math.max(1, k - 1)));
}
Object.assign(globalThis, { readEdit, makePlan, anotherPassage, setKind, refOf });
})();
