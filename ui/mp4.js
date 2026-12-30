"use strict";
/* Reads MP4 and MOV files and writes MP4, without any library.
   openMp4(file)  -> { video: {codec, description, width, height, rot, timescale, samples[]}, ... }   only the index is read, pictures come later
   writeMp4(src, out) -> Blob: the new pictures, and every sound track copied byte for byte (its own timing, gaps and edit lists included) */
(() => {
const str = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
const fail = (code, msg) => Object.assign(new Error(msg || code), { code });
function* boxes(d, a, b) {
  while (a + 8 <= b) { let n = d.getUint32(a), h = 8; const t = str(d, a + 4); if (n === 1) { n = Number(d.getBigUint64(a + 8)); h = 16; } if (n === 0) n = b - a; if (n < h || a + n > b) return; yield { t, a, h: a + h, e: a + n }; a += n; }
}
const find = (d, a, b, ...path) => { let r = { h: a, e: b }; for (const p of path) { let f = null; for (const x of boxes(d, r.h, r.e)) if (x.t === p) { f = x; break; } if (!f) return null; r = f; } return r; };
const all = (d, a, b, t) => [...boxes(d, a, b)].filter(x => x.t === t);

async function openMp4(file) {
  let at = 0, moov = null, frag = false; const top = [];
  while (at + 8 <= file.size && top.length < 5000) {
    const d = new DataView(await file.slice(at, at + 16).arrayBuffer()); let n = d.getUint32(0); const t = str(d, 4); if (n === 1 && d.byteLength >= 16) n = Number(d.getBigUint64(8)); if (n === 0) n = file.size - at;
    if (n < 8 || !/^[\x20-\x7e\xa9]{4}$/.test(t)) break; top.push(t); if (t === "moof") frag = true; if (t === "moov") { if (n > 3e8) throw fail("format"); moov = await file.slice(at, at + n).arrayBuffer(); } if (moov && !frag && top.includes("mdat")) break; at += n;
  }
  if (!moov) throw fail("format"); if (frag) throw fail("fragment");
  const d = new DataView(moov), root = find(d, 0, d.byteLength, "moov"), mvhd = find(d, root.h, root.e, "mvhd"), v1 = d.getUint8(mvhd.h) === 1, movScale = d.getUint32(mvhd.h + (v1 ? 20 : 12));
  const tracks = all(d, root.h, root.e, "trak").map(k => readTrack(d, k, movScale)).filter(Boolean), video = tracks.find(t => t.kind === "vide" && t.samples.length), sound = tracks.filter(t => t.kind === "soun" && t.samples.length);
  if (!video) throw fail("novideo");
  return { file, moov, mvhd: new Uint8Array(moov.slice(mvhd.a, mvhd.e)), movScale, video, sound };
}
function readTrack(d, k, movScale) {
  const md = find(d, k.h, k.e, "mdia"), hd = md && find(d, md.h, md.e, "hdlr"), st = md && find(d, md.h, md.e, "minf", "stbl"); if (!st) return null; const kind = str(d, hd.h + 8); if (kind !== "vide" && kind !== "soun") return null;
  const mh = find(d, md.h, md.e, "mdhd"), timescale = d.getUint32(mh.h + (d.getUint8(mh.h) === 1 ? 20 : 12)), g = t => find(d, st.h, st.e, t), u = o => d.getUint32(o);
  const sz = g("stsz"), n = sz ? u(sz.h + 8) : 0, fixed = sz ? u(sz.h + 4) : 0, size = i => fixed || u(sz.h + 12 + i * 4), co = g("stco"), c6 = g("co64"), chunks = co ? u(co.h + 4) : c6 ? u(c6.h + 4) : 0, coff = i => co ? u(co.h + 8 + i * 4) : Number(d.getBigUint64(c6.h + 8 + i * 8));
  const dur = new Uint32Array(n), tt = g("stts"); for (let i = 0, s = 0, e = tt ? u(tt.h + 4) : 0; i < e; i++) for (let c = u(tt.h + 8 + i * 8), v = u(tt.h + 12 + i * 8); c-- && s < n;) dur[s++] = v;
  const off = new Int32Array(n), ct = g("ctts"); if (ct) for (let i = 0, s = 0, e = u(ct.h + 4); i < e; i++) for (let c = u(ct.h + 8 + i * 8), v = d.getInt32(ct.h + 12 + i * 8); c-- && s < n;) off[s++] = v;
  const ss = g("stss"), keys = ss ? new Set(Array.from({ length: u(ss.h + 4) }, (_, i) => u(ss.h + 8 + i * 4) - 1)) : null, sc = g("stsc"), se = u(sc.h + 4), samples = [], chunk = []; let s = 0, t = 0;
  for (let c = 0, r = 0; c < chunks && s < n; c++) { while (r + 1 < se && u(sc.h + 8 + (r + 1) * 12) <= c + 1) r++; let o = coff(c); const first = { offset: o, size: 0, time: t / timescale };
    for (let j = u(sc.h + 12 + r * 12); j-- && s < n; s++) { const z = size(s); if (kind === "vide") samples.push({ offset: o, size: z, dts: t, cts: t + off[s], dur: dur[s], key: !keys || keys.has(s) }); o += z; first.size += z; t += dur[s]; } chunk.push(first); }
  // edit list: which moment of the track is time zero, and how long nothing is shown before it
  let start = 0, wait = 0; const el = find(d, k.h, k.e, "edts", "elst"); if (el) { const v = d.getUint8(el.h), e = u(el.h + 4); for (let i = 0, o = el.h + 8; i < e; i++, o += v ? 20 : 12) { const len = v ? Number(d.getBigUint64(o)) : u(o), m = v ? Number(d.getBigInt64(o + 8)) : d.getInt32(o + 4); if (m < 0) wait += len / movScale; else { start = m; break; } } }
  const r = { kind, timescale, samples: kind === "vide" ? samples : chunk, chunks: chunk, a: k.a, e: k.e, start, wait }; if (kind === "soun") return r;
  const sd = g("stsd"), en = sd.h + 8, type = str(d, en + 4), ee = en + u(en), w = d.getUint16(en + 32), h = d.getUint16(en + 34), sub = t => { const b = find(d, en + 86, ee, t); return b && new Uint8Array(d.buffer.slice(b.h, b.e)); }, hx = v => v.toString(16).padStart(2, "0");
  let codec = null, description; if (/^avc[13]$/.test(type)) { description = sub("avcC"); codec = description && "avc1." + hx(description[1]) + hx(description[2]) + hx(description[3]); }
  else if (/^h(vc|ev)1$/.test(type)) { description = sub("hvcC"); if (description) { const c = description, p = c[1]; let f = (c[2] << 24 | c[3] << 16 | c[4] << 8 | c[5]) >>> 0, rv = 0; for (let i = 0; i < 32; i++) { rv = (rv << 1 | f & 1) >>> 0; f >>>= 1; } const cs = [...c.slice(6, 12)]; while (cs.length && !cs[cs.length - 1]) cs.pop(); codec = [type, ["", "A", "B", "C"][p >> 6] + (p & 31), rv.toString(16), (p & 32 ? "H" : "L") + c[12], ...cs.map(x => x.toString(16))].join("."); } }
  else if (type === "vp09") { const c = sub("vpcC"); codec = c && "vp09." + [c[4], c[5], c[6] >> 4].map(x => String(x).padStart(2, "0")).join("."); }
  else if (type === "av01") { const c = sub("av1C"); codec = c && `av01.${c[1] >> 5}.${String(c[1] & 31).padStart(2, "0")}${c[2] & 128 ? "H" : "M"}.${c[2] & 64 ? 10 : "08"}`; }
  const tk = find(d, k.h, k.e, "tkhd"), m = tk.h + (d.getUint8(tk.h) === 1 ? 52 : 40), a = d.getInt32(m), b = d.getInt32(m + 4); r.rot = b > 0 && !a ? 1 : a < 0 ? 2 : b < 0 && !a ? 3 : 0;
  Object.assign(r, { type, codec, description, codedW: w, codedH: h, width: r.rot % 2 ? h : w, height: r.rot % 2 ? w : h }); if (!codec) throw fail("codec", type);
  // pictures in the order they are shown
  const order = samples.map((s, i) => i).filter(i => samples[i].cts + samples[i].dur > start).sort((x, y) => samples[x].cts - samples[y].cts), z = Math.max(start, samples[order[0]].cts); r.shown = order.map((i, j) => { const s = samples[i], nx = order[j + 1] === undefined ? null : samples[order[j + 1]].cts; return { i, t: (s.cts - z) / timescale, ticks: Math.max(1, nx === null ? s.dur : nx - s.cts), us: Math.round(s.cts / timescale * 1e6) }; });
  r.first = wait + (z - start) / timescale; r.duration = r.shown[r.shown.length - 1].t + r.shown[r.shown.length - 1].ticks / timescale; r.fps = r.shown.length / r.duration; return r;
}

const u32 = (...v) => { const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint32(i * 4, x >>> 0)); return b; }, u16 = (...v) => { const b = new Uint8Array(v.length * 2), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint16(i * 2, x)); return b; }, chars = s => Uint8Array.from(s, c => c.charCodeAt(0));
const cat = a => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; }, box = (t, ...a) => { const b = cat(a); return cat([u32(b.length + 8), chars(t), b]); }, table = (t, rows, per) => { const b = new Uint8Array(8 + rows.length * per * 4), d = new DataView(b.buffer); d.setUint32(4, rows.length); let p = 8; for (const r of rows) for (const v of per === 1 ? [r] : r) { d.setUint32(p, v); p += 4; } return box(t, b); };

const MATRIX = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, "bt2020-ncl": 9 };
/* out: { width, height, avcC, color, shown:[{ticks}], samples:[{data:Uint8Array, key}] } */
async function writeMp4(src, out) {
  const v = src.video, ts = v.timescale, n = out.samples.length, ticks = (out.shown || v.shown).slice(0, n).map(s => s.ticks), total = ticks.reduce((a, b) => a + b, 0), mov = src.movScale, len = Math.round(total / ts * mov), w = out.width, h = out.height;
  const parts = []; let t = v.first; out.samples.forEach((s, i) => { parts.push({ time: t, size: s.data.length, data: s.data, k: 0, i }); t += ticks[i] / ts; });
  src.sound.forEach((a, k) => a.chunks.forEach((c, i) => parts.push({ time: c.time, size: c.size, from: c.offset, k: k + 1, i }))); parts.sort((a, b) => a.time - b.time || a.k - b.k || a.i - b.i);
  const offs = [new Array(n), ...src.sound.map(a => new Array(a.chunks.length))]; let at = 0; for (const p of parts) { offs[p.k][p.i] = at; at += p.size; }
  const runs = []; for (const x of ticks) { const l = runs[runs.length - 1]; if (l && l[1] === x) l[0]++; else runs.push([1, x]); }
  const mat = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000), ftyp = box("ftyp", chars("isom"), u32(512), chars("isomiso2avc1mp41"));
  const vid = base => { const stbl = box("stbl", box("stsd", u32(0, 1), box("avc1", u32(0), u16(0, 1), new Uint8Array(16), u16(w, h), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), box("avcC", out.avcC), box("colr", chars("nclx"), u16(1, 1, MATRIX[(out.color || {}).matrix] || 1), new Uint8Array([(out.color || {}).fullRange ? 128 : 0])))),
      table("stts", runs, 2), table("stss", out.samples.map((s, i) => s.key ? i + 1 : 0).filter(Boolean), 1), table("stsc", [[1, 1, 1]], 3), box("stsz", u32(0, 0, n), u32(...out.samples.map(s => s.data.length))), table("stco", offs[0].map(o => o + base), 1));
    const wait = Math.round(v.first * mov); return box("trak", box("tkhd", u32(3, 0, 0, 1, 0, len + wait, 0, 0, 0, 0), mat, u32(w * 65536, h * 65536)), ...(wait > 0 ? [box("edts", table("elst", [[wait, 0xffffffff, 0x10000], [len, 0, 0x10000]], 3))] : []),
      box("mdia", box("mdhd", u32(0, 0, 0, ts, total), u16(0x55c4, 0)), box("hdlr", u32(0, 0), chars("vide"), new Uint8Array(12), chars("VideoHandler\0")), box("minf", box("vmhd", u32(1, 0, 0)), box("dinf", box("dref", u32(0, 1), box("url ", u32(1)))), stbl))); };
  const aud = (a, k, base) => { const b = new Uint8Array(src.moov.slice(a.a, a.e)), d = new DataView(b.buffer), top = find(d, 0, b.length, "trak"), tk = find(d, top.h, top.e, "tkhd"), st = find(d, top.h, top.e, "mdia", "minf", "stbl"), co = find(d, st.h, st.e, "stco"), c6 = find(d, st.h, st.e, "co64");
    d.setUint32(tk.h + (d.getUint8(tk.h) === 1 ? 20 : 12), k + 2); offs[k + 1].forEach((o, i) => co ? d.setUint32(co.h + 8 + i * 4, o + base) : d.setBigUint64(c6.h + 8 + i * 8, BigInt(o + base))); return b; };
  const mv = src.mvhd.slice(); new DataView(mv.buffer).setUint32(mv.length - 4, src.sound.length + 2);
  const moov = base => box("moov", mv, vid(base), ...src.sound.map((a, k) => aud(a, k, base))), big = at > 4e9; if (big) throw fail("big"); const head = ftyp.length + moov(0).length + 8, bits = [ftyp, moov(head), u32(at + 8), chars("mdat")];
  for (const p of parts) bits.push(p.data || src.file.slice(p.from, p.from + p.size)); return new Blob(bits, { type: "video/mp4" });
}
Object.assign(globalThis, { openMp4, writeMp4 });
})();
