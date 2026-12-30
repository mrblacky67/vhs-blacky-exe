"use strict";
(() => {
const $ = id => document.getElementById(id), view = $("view"), video = $("video"), sleep = ms => new Promise(r => setTimeout(r, ms));
const START = { color: 50, rainbow: 100, bend: 100, shake: 100, bright: 100, fast: 1, black: 1 }, set = { ...START, lang: "id" };
try { Object.assign(set, JSON.parse(localStorage.getItem("vhs-blacky") || "{}")); } catch {}
let tape = null, gl = null, src = null, edit = null, plan = [], seed = 1, turn = 1, thumbs = [], picked = -1, at = -1, shownDrawing = -1, busy = null, holding = false, name = "";

/* ---------- both languages */
const WORDS = {
  id: { on: "nyala", open: "Buka video", play: "Putar", stop: "Berhenti", loud: "Suara nyala", mute: "Suara mati", compare: "Tahan: aslinya", save: "Simpan", cancel: "Batal", color: "Warna layar", rainbow: "Pelangi", bend: "Sobekan", shake: "Geteran", bright: "Terang", fast: "Bagian cepet", none: "Nggak ada", one: "Satu", two: "Dua", black: "Layar hitam", lit: "Nyala redup", dead: "Tetap hitam", again: "Acak ulang", reset: "Balikin",
    note: "Kedipannya kuat. Kasih peringatan flash kalau hasilnya mau diupload.", hello: "Taruh video MP4 atau MOV\ndi layar, atau klik Buka video", demo: ["taruh videomu", "di sini"], rate: "gambar/dtk", shots: "shot", sec: "dtk", reading: "Membaca", looking: "Mencari cut dan gerakan", where: "Mau disimpan di mana?", title: "Simpan hasil VHS", saving: (p, s) => `Menyimpan ${p}%  sisa ${s} dtk`, done: s => `Selesai dalam ${s} dtk`, off: "Dibatalkan", saved: "Tersimpan.", show: "Lihat hasilnya di folder", unwritten: "Gagal menulis file", failed: "Gagal menyimpan",
    pick: "Klik satu shot buat ganti kerusakannya.", shot: (n, a, b) => `Shot ${n}, detik ${a} sampai ${b}`, other: "Ganti kerusakan", quick: "Cepet", clean: "Tanpa efek", old: "Butuh Edge atau Chrome versi baru", any: "Videonya nggak bisa dibuka",
    why: { format: "File ini bukan MP4 atau MOV", fragment: "MP4 ini terpotong-potong.\nExport ulang dulu dari editor", novideo: "Nggak ada gambar di file ini", codec: "Codec video ini nggak kebaca.\nExport ke H.264 dulu", big: "Videonya kebesaran", encode: "Komputer ini nggak bisa menulis H.264", webgl: "Kartu grafisnya nggak didukung" } },
  en: { on: "on", open: "Open video", play: "Play", stop: "Pause", loud: "Sound on", mute: "Sound off", compare: "Hold: original", save: "Save", cancel: "Cancel", color: "Screen colour", rainbow: "Rainbow", bend: "Tearing", shake: "Shake", bright: "Brightness", fast: "Fast parts", none: "None", one: "One", two: "Two", black: "Black screens", lit: "Lit", dead: "Stay black", again: "Shuffle", reset: "Reset",
    note: "It flashes hard. Add a flash warning if you post the result.", hello: "Drop an MP4 or MOV on the screen,\nor click Open video", demo: ["put your video", "right here"], rate: "drawings/s", shots: "shots", sec: "s", reading: "Reading", looking: "Finding cuts and movement", where: "Where should it go?", title: "Save the VHS video", saving: (p, s) => `Saving ${p}%  ${s} s left`, done: s => `Done in ${s} s`, off: "Cancelled", saved: "Saved.", show: "Show it in its folder", unwritten: "The file could not be written", failed: "Saving failed",
    pick: "Click a shot to change how it breaks.", shot: (n, a, b) => `Shot ${n}, ${a} s to ${b} s`, other: "Break it differently", quick: "Fast", clean: "No effect", old: "Needs a recent Edge or Chrome", any: "This video could not be opened",
    why: { format: "This is not an MP4 or MOV", fragment: "This MP4 is fragmented.\nExport it again from your editor", novideo: "There is no picture in this file", codec: "This video codec can't be read.\nExport to H.264 first", big: "This video is too big", encode: "This computer can't write H.264", webgl: "This graphics card is not supported" } } };
const tr = k => WORDS[set.lang][k];

/* ---------- the little display: letters drawn small and hard, then blown up */
const lcd = (() => {
  const c = document.querySelector("#lcd canvas"), g = c.getContext("2d", { willReadFrequently: true }); let text = "", part = -1;
  const draw = () => {
    const w = c.width = Math.max(60, Math.round(c.clientWidth / 1.5)), h = c.height = Math.round(c.clientHeight / 1.5); g.fillStyle = "#000"; g.font = "700 13px Consolas,monospace"; g.textBaseline = "middle"; const rows = text.split("\n"), mid = part >= 0 ? h / 2 - 3 : h / 2 + 0.5; rows.forEach((t, i) => g.fillText(t, 8, mid + (i - (rows.length - 1) / 2) * 14));
    if (part >= 0) g.fillRect(8, h - 9, Math.round((w - 16) * part), 4);
    const d = g.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) { const on = d.data[i + 3] > 105; d.data[i] = 31; d.data[i + 1] = 41; d.data[i + 2] = 10; d.data[i + 3] = on ? 235 : 0; } g.putImageData(d, 0, 0);
  };
  new ResizeObserver(draw).observe(c); return (t, p = -1) => { text = t; part = p; draw(); c.parentElement.setAttribute("aria-label", t.replace("\n", ", ")); };
})();
const dot = s => set.lang === "id" ? String(s).replace(".", ",") : String(s), secs = t => dot(t.toFixed(1));
const say = () => src ? lcd(`${dot(Math.round(edit.rate * 10) / 10)} ${tr("rate")}, ${plan.length} ${tr("shots")}\n${src.video.width}x${src.video.height}  ${secs(src.video.duration)} ${tr("sec")}`) : lcd(tr("hello"));

/* ---------- one drawing of the edit -> its state of tape */
const auto = () => edit ? Math.min(1.45, Math.max(0.95, 1.06 * Math.sqrt(0.34 / edit.mean))) : 1;
const segOf = i => plan.findIndex(s => i >= s.a && i <= s.b);
function stateOf(i, W) {
  const s = plan[segOf(i)], black = edit.light[edit.start[i]] < 0.02; if (s.kind === "off" || (black && !+set.black)) return null;
  return tapeState(tape, refOf(s, i, edit.rate), W, 7000 + i * 31 + seed * 977, { k: black ? 0.92 : set.color / 100, rainbow: set.rainbow / 100, bend: set.bend / 100, shake: set.shake / 100, bright: (black ? 0.84 : auto()) * set.bright / 100, zoom: 1.03, roll: 0.05, black, lit: 0.42, dark: 0.3 });
}

/* ---------- preview */
function fit() { const w = src ? src.video.width : 960, h = src ? src.video.height : 720, k = Math.min(1, 1440 / w); view.width = Math.round(w * k / 2) * 2; view.height = Math.round(h * k / 2) * 2; gl.size(w, h); }
function paint(fresh) {                                   // fresh: the video element holds a new picture
  if (!src || busy) return; const f = at, i = edit.drawOf[f]; if (fresh) { gl.picture(video, i !== shownDrawing); if (Math.abs(i - shownDrawing) > 1) gl.forgetGhost(); shownDrawing = i; }
  const s = holding ? null : stateOf(i, gl.W); s ? gl.draw(s) : gl.plain(); $("head").style.left = (edit.start[i] / edit.n * 100) + "%";
  const g = segOf(i); document.querySelectorAll(".shot").forEach((b, k) => b.classList.toggle("now", k === g));
}
const frameAt = t => { const a = src.video.shown; let lo = 0, hi = a.length - 1; t += 1e-3; while (lo < hi) { const m = lo + hi + 1 >> 1; a[m].t <= t ? lo = m : hi = m - 1; } return lo; };
function follow(_, m) { if (src && !busy) { at = frameAt(m.mediaTime - src.video.first); paint(true); } video.requestVideoFrameCallback(follow); }
const go = f => { video.currentTime = src.video.first + src.video.shown[Math.max(0, Math.min(edit.n - 1, f))].t + 0.002; };
const playing = () => { $("play").textContent = tr(video.paused ? "play" : "stop"); };
video.addEventListener("play", playing); video.addEventListener("pause", playing);

/* before there is a video: the screen itself asks for one, through the same tape */
const demo = (() => {
  const c = Object.assign(document.createElement("canvas"), { width: 960, height: 720 }), g = c.getContext("2d"), acts = [[47, 57], [58, 78], [380, 400], [95, 126], [560, 590], [790, 809], [206, 232]]; let n = 0, act = 0, j = 0;
  const tick = () => {
    if (src || busy || document.hidden || !gl) return; const lines = tr("demo"), L = lines[0].length; g.fillStyle = "#efece4"; g.fillRect(0, 0, 960, 720); g.fillStyle = "#141414"; g.font = "700 104px Consolas,monospace"; let left = Math.min(n, 40);
    lines.forEach((t, i) => { const s = t.slice(0, Math.max(0, left)); left -= t.length; [...s].forEach((ch, x) => g.fillText(ch, 88 + x * 58, 322 + i * 132 + [0, 5, -4, 7, -2, 3][(x + i) % 6])); }); if (n % 8 < 5) { const i = n <= L ? 0 : 1, x = Math.min(n <= L ? n : n - L, lines[i].length); g.fillRect(92 + x * 58, 322 + i * 132 - 74, 46, 84); }
    const [a, b] = acts[act]; gl.picture(c, true); gl.draw(tapeState(tape, a + j, gl.W, 100 + n, { k: 0.95, rainbow: 1, bend: 1, shake: 1, bright: 1, zoom: 1.03, roll: 0.05, lit: 0, dark: 0.3 })); n++; j += 2; if (a + j > b) { j = 0; act = (act + 1) % acts.length; } if (n > 110) n = 0;
  }; return () => { tick(); setInterval(tick, 1000 / 12); };
})();

/* ---------- pictures out of the file, in the order they are shown */
async function* pictures(s, stop) {
  const v = s.video, where = new Map(v.shown.map((x, i) => [x.us, i])), out = [], n = v.samples.length; let bad = null, wake = null, i = 0, done = false, flushed = false; const nudge = () => { if (wake) { wake(); wake = null; } };
  const conf = { codec: v.codec, codedWidth: v.codedW, codedHeight: v.codedH, ...(v.description ? { description: v.description } : {}) }; if (!(await VideoDecoder.isConfigSupported(conf)).supported) throw Object.assign(new Error(v.codec), { code: "codec" });
  const dec = new VideoDecoder({ output: f => { out.push(f); nudge(); }, error: e => { bad = e; nudge(); } }); dec.configure(conf);
  try {
    for (;;) {
      if (bad) throw bad; if (stop && stop.off) return;
      if (out.length) { const f = out.shift(), k = where.get(f.timestamp); if (k === undefined) f.close(); else yield { i: k, frame: f }; continue; }
      if (i < n && dec.decodeQueueSize < 10) {            // read a run of samples in one go
        let j = i, a = v.samples[i].offset, b = a; while (j < n && j - i < 12) { const q = v.samples[j]; if (q.offset < a || q.offset + q.size - a > 2.4e7) break; b = Math.max(b, q.offset + q.size); j++; } if (j === i) { b = a + v.samples[i].size; j++; }
        const buf = await s.file.slice(a, b).arrayBuffer(); for (; i < j; i++) { const q = v.samples[i]; dec.decode(new EncodedVideoChunk({ type: q.key ? "key" : "delta", timestamp: Math.round(q.cts / v.timescale * 1e6), duration: Math.round(q.dur / v.timescale * 1e6), data: new Uint8Array(buf, q.offset - a, q.size) })); } continue;
      }
      if (i >= n && !flushed) { flushed = true; dec.flush().then(() => { done = true; nudge(); }, e => { bad = e; nudge(); }); continue; }
      if (done && !out.length) return; await new Promise(r => { wake = r; setTimeout(nudge, 60); });
    }
  } finally { out.forEach(f => f.close()); if (dec.state !== "closed") dec.close(); }
}

const lock = on => { document.querySelectorAll(".key,.seg button,.panel input").forEach(b => { if (b.id !== "save") b.disabled = on || (!src && !["open", "reset"].includes(b.id) && !b.closest(".panel")) || (!src && b.id === "again"); }); $("save").disabled = !src; $("lamp").classList.toggle("on", on || !!src); };

async function load(file) {
  if (busy) return; busy = { off: false }; video.pause(); lock(true); lcd(tr("reading") + " " + file.name); const before = src;
  try {
    const s = await openMp4(file), v = s.video, w = 96, h = Math.max(16, Math.round(w * v.height / v.width / 2) * 2), c = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = c.getContext("2d", { willReadFrequently: true }), small = new Array(v.shown.length); let n = 0, told = 0;
    for await (const { i, frame } of pictures(s)) {
      g.save(); if (v.rot) { g.translate(w / 2, h / 2); g.rotate(v.rot * Math.PI / 2); const sw = v.rot % 2; g.drawImage(frame, -(sw ? h : w) / 2, -(sw ? w : h) / 2, sw ? h : w, sw ? w : h); } else g.drawImage(frame, 0, 0, w, h); g.restore(); frame.close(); small[i] = g.getImageData(0, 0, w, h).data; n++;
      if (performance.now() - told > 90) { told = performance.now(); lcd(tr("looking"), n / small.length); await sleep(0); }
    }
    if (!n) throw Object.assign(new Error("empty"), { code: "codec" }); for (let i = 0; i < small.length; i++) small[i] = small[i] || small[i - 1] || small.find(Boolean);
    src = s; name = file.name.replace(/\.[^.]+$/, ""); edit = readEdit(small, w, h, v.fps); thumbs = small; edit.tw = w; edit.th = h; seed = 1; turn = 1; picked = -1; at = 0; shownDrawing = -9; gl.forget(); replan(true); document.body.className = "has"; fit();
    if (video.src) URL.revokeObjectURL(video.src); video.src = URL.createObjectURL(file); busy = null; lock(false); say(); await video.play().catch(() => {}); playing();
  } catch (e) { console.error(e); busy = null; src = before; lock(false); lcd(tr("why")[e.code] || tr("any")); await sleep(4200); if (!busy) say(); }
}

/* ---------- shots */
function replan(fresh) { if (!src) return; if (fresh) plan = makePlan(edit, +set.fast, seed); drawShots(); }
function thumb(f) { const c = Object.assign(document.createElement("canvas"), { width: edit.tw, height: edit.th }); c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(thumbs[f]), edit.tw, edit.th), 0, 0); return c.toDataURL("image/jpeg", 0.8); }
const tintOf = s => { const c = TAPE_META.scr[Math.min(820, (s.from + s.to >> 1) - 1)]; return `rgb(${c.map(x => Math.round(x * 255)).join()})`; };
function drawShots() {
  const strip = $("strip"), end = i => i < edit.drawings ? edit.start[i] : edit.n; strip.replaceChildren(...plan.map((s, i) => { const b = document.createElement("button"), n = end(s.b + 1) - end(s.a); b.className = "shot " + s.kind + (i === picked ? " sel" : ""); b.style.flexGrow = n; b.style.setProperty("--c", tintOf(s));
    if (!s.img) s.img = thumb(Math.min(edit.n - 1, end(s.a) + Math.min(3, n >> 1))); b.style.backgroundImage = `url(${s.img})`; b.setAttribute("aria-label", "Shot " + (i + 1)); b.onclick = () => { picked = i === picked ? -1 : i; drawShots(); if (picked >= 0) { video.pause(); go(end(s.a) + (n >> 1)); } }; return b; }), Object.assign(document.createElement("i"), { id: "head" }));
  const box = $("about"); box.replaceChildren(); const s = plan[picked]; if (!s) { box.textContent = tr("pick"); return; }
  const t = f => secs(src.video.shown[Math.min(edit.n - 1, f)].t), say2 = document.createElement("span"); say2.textContent = tr("shot")(picked + 1, t(end(s.a)), t(end(s.b + 1))); box.append(say2);
  const key = (label, down, fn) => { const b = Object.assign(document.createElement("button"), { className: "key" + (down ? " down" : ""), textContent: label }); b.onclick = () => { fn(); drawShots(); paint(false); }; box.append(b); };
  key(tr("other"), false, () => { s.kind === "off" ? setKind(plan, picked, "calm", edit.rate, ++turn) : anotherPassage(plan, picked, edit.rate, ++turn); }); key(tr("quick"), s.kind === "fast", () => setKind(plan, picked, s.kind === "fast" ? "calm" : "fast", edit.rate, ++turn)); key(tr("clean"), s.kind === "off", () => setKind(plan, picked, s.kind === "off" ? "calm" : "off", edit.rate, ++turn));
}

/* ---------- the finished file */
const CODES = ["avc1.640033", "avc1.640034", "avc1.64002a", "avc1.640028", "avc1.4d0033", "avc1.4d0028", "avc1.42e033", "avc1.42e028", "avc1.42e01f"];
async function render(stop, tell) {
  const v = src.video, w = v.width & ~1, h = v.height & ~1, canvas = new OffscreenCanvas(w, h), out = new TapeGL(canvas), done = [], kept = []; out.size(v.width, v.height); let bad = null, info = null, conf = null;
  // the grain is half of the picture: ask for steady quality first, a bitrate only where that is not offered
  for (const bitrateMode of ["quantizer", "constant", "variable"]) for (const codec of CODES) for (const hardwareAcceleration of ["no-preference", "prefer-software"]) { if (conf) break; const c = { codec, width: w, height: h, bitrate: Math.round(Math.min(60e6, Math.max(6e6, w * h * v.fps * 0.85))), framerate: v.fps, bitrateMode, latencyMode: "quality", hardwareAcceleration, avc: { format: "avc" } }; try { if ((await VideoEncoder.isConfigSupported(c)).supported) conf = c; } catch {} }
  if (!conf) throw Object.assign(new Error("encoder"), { code: "encode" });
  const enc = new VideoEncoder({ output: (c, m) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); done.push({ data, key: c.type === "key" }); if (m && m.decoderConfig && m.decoderConfig.description) info = m.decoderConfig; }, error: e => { bad = e; } }); enc.configure(conf);
  let was = -1, state = null, last = -1e9; const n = v.shown.length, every = Math.max(1, Math.round(v.fps * 2));
  for await (const { i, frame } of pictures(src, stop)) {
    if (bad) { frame.close(); throw bad; } const k = edit.drawOf[i]; out.picture(frame, k !== was); if (k !== was) { state = stateOf(k, out.W); was = k; } state ? out.draw(state, v.rot) : out.plain(v.rot); const t = v.shown[i]; frame.close();
    const f = new VideoFrame(canvas, { timestamp: Math.round(t.t * 1e6), duration: Math.round(t.ticks / v.timescale * 1e6), alpha: "discard" }); enc.encode(f, { keyFrame: kept.length % every === 0, ...(conf.bitrateMode === "quantizer" ? { avc: { quantizer: 15 } } : {}) }); f.close(); kept.push({ ...t, i }); if (performance.now() - last > 120) { last = performance.now(); tell(kept.length / n); await sleep(0); }
    while (enc.encodeQueueSize > 6 && !bad) await sleep(4);
  }
  if (stop.off) { enc.close(); out.gl.getExtension("WEBGL_lose_context")?.loseContext(); return null; }
  await enc.flush(); if (bad) throw bad; enc.close(); out.gl.getExtension("WEBGL_lose_context")?.loseContext();
  kept.forEach((t, j) => { const nx = kept[j + 1]; if (nx) t.ticks = Math.round((nx.t - t.t) * v.timescale); }); const d = info.description, avcC = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  return writeMp4(src, { width: w, height: h, avcC: avcC.slice(), color: info.colorSpace, shown: kept, samples: done });
}
async function save() {
  if (busy) { busy.off = true; return; } if (!src) return;
  if (window.ipc) { lcd(tr("where")); const yes = await new Promise(r => { globalThis.vhsinPlace = r; window.ipc.postMessage("save:" + tr("title") + "\n" + name + " VHS.mp4"); }); if (!yes) { say(); return; } }   // the app asks first, then writes
  const was = !video.paused, stop = busy = { off: false }, t0 = performance.now(); video.pause(); lock(true); $("save").textContent = tr("cancel");
  try {
    const blob = await render(stop, p => { const left = (performance.now() - t0) / 1000 / Math.max(0.02, p) * (1 - p); lcd(tr("saving")(Math.round(p * 100), Math.ceil(left)), p); });
    if (blob) { globalThis.lastResult = blob; const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name + " VHS.mp4" }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 6e5); lcd(tr("done")(Math.max(1, Math.round((performance.now() - t0) / 1000))), 1); } else lcd(tr("off"));
  } catch (e) { console.error(e); lcd(tr("why")[e.code] || tr("failed")); }
  busy = null; $("save").textContent = tr("save"); lock(false); shownDrawing = -9; at >= 0 && go(at); await sleep(2600); if (!busy) { say(); if (was) video.play().catch(() => {}); }
}
globalThis.vhsinSaved = ok => { if (!ok) { lcd(tr("unwritten")); return; } const b = Object.assign(document.createElement("button"), { className: "key", textContent: tr("show") }); b.onclick = () => window.ipc.postMessage("show"); picked = -1; drawShots(); $("about").replaceChildren(tr("saved"), b); };   // the app calls this once the file is on disk

/* ---------- hands on */
const remember = () => { try { localStorage.setItem("vhs-blacky", JSON.stringify(set)); } catch {} };
const SLIDERS = ["color", "rainbow", "bend", "shake", "bright"], show = () => { SLIDERS.forEach(k => { $(k).value = set[k]; document.querySelector(`label[for=${k}] output`).textContent = set[k] + "%"; }); ["fast", "black", "lang"].forEach(k => $(k).querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.value === String(set[k])))); };
SLIDERS.forEach(k => $(k).addEventListener("input", e => { set[k] = +e.target.value; show(); remember(); paint(false); }));
["fast", "black"].forEach(k => $(k).addEventListener("click", e => { if (!e.target.value) return; set[k] = +e.target.value; show(); remember(); if (k === "fast") { picked = -1; replan(true); say(); } paint(false); }));
function speak() { document.documentElement.lang = set.lang; document.querySelectorAll("[data-t]").forEach(e => { e.textContent = tr(e.dataset.t); }); playing(); $("mute").textContent = tr(video.muted ? "mute" : "loud"); if (src) drawShots(); say(); }
$("lang").onclick = e => { if (!e.target.value || busy) return; set.lang = e.target.value; show(); remember(); speak(); };
$("again").onclick = () => { seed++; picked = -1; replan(true); say(); paint(false); }; $("reset").onclick = () => { Object.assign(set, START); show(); remember(); if (src) { seed = 1; picked = -1; replan(true); say(); paint(false); } };
$("open").onclick = $("drop").onclick = e => { e.preventDefault(); $("file").click(); }; $("drop").onkeydown = e => { if (e.key === "Enter" || e.key === " ") $("file").click(); }; $("file").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) load(f); };
$("play").onclick = () => video.paused ? video.play() : video.pause(); $("mute").onclick = () => { video.muted = !video.muted; $("mute").textContent = tr(video.muted ? "mute" : "loud"); }; $("save").onclick = save;
const hold = on => { if (holding !== on) { holding = on; $("compare").classList.toggle("down", on); paint(false); } }; $("compare").addEventListener("pointerdown", () => hold(true)); addEventListener("pointerup", () => hold(false)); addEventListener("blur", () => hold(false));
addEventListener("keydown", e => { if (!src || busy || e.target.matches("input")) return; if (e.code === "Space") { e.preventDefault(); document.activeElement.blur(); $("play").click(); } if (e.code === "ArrowRight" || e.code === "ArrowLeft") { e.preventDefault(); video.pause(); const i = edit.drawOf[at] + (e.code === "ArrowRight" ? 1 : -1); if (i >= 0 && i < edit.drawings) go(edit.start[i]); } if (e.code === "KeyB") hold(true); }); addEventListener("keyup", e => { if (e.code === "KeyB") hold(false); });
let deep = 0; addEventListener("dragenter", e => { e.preventDefault(); deep++; document.body.classList.add("over"); }); addEventListener("dragleave", () => { if (--deep <= 0) { deep = 0; document.body.classList.remove("over"); } }); addEventListener("dragover", e => e.preventDefault()); addEventListener("drop", e => { e.preventDefault(); deep = 0; document.body.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f) load(f); });

(async () => {
  show(); lock(false); speak(); if (!globalThis.VideoDecoder || !globalThis.VideoEncoder) { lcd(tr("old")); $("open").disabled = true; return; }
  try { tape = await TapeData.load(TAPE_B64, TAPE_META); gl = new TapeGL(view); } catch (e) { console.error(e); lcd(tr("why").webgl); $("open").disabled = true; return; }
  gl.size(960, 720); video.requestVideoFrameCallback(follow); globalThis.vhsin = { load, save, render, get edit() { return edit; }, get plan() { return plan; }, set, stateOf, gl };
  if (globalThis.vhsinGiven) { const b = await (await fetch("given")).blob(); await load(new File([b], globalThis.vhsinGiven)); } demo();      // a video dropped on the program's icon
})();
})();
