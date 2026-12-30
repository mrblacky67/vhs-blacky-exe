"use strict";
/* The tape, on the GPU. A port of endomura-tape/tape.py + play.py: same order of steps, same numbers.
   TapeData  unpacks the measured reference (821 frames, 240 lines each)
   TapeState one frame of tape: where every line sits, what colour it has, how the screen is lit
   TapeGL    draws a picture through that state */
(() => {
const H = 480, OV = 0.03, LINES = 240;

class TapeData {
  static async load(b64, meta) {
    const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const raw = new Uint8Array(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
    const n = meta.n, m = n * LINES, dx = new Int16Array(m), t = [0, 1, 2].map(() => new Uint8Array(m)), ln = new Int8Array(m);
    for (let f = 0; f < n; f++) {                       // stored as differences along the lines
      let a = 0, r = 0, g = 0, b = 0, l = 0;
      for (let i = f * LINES, e = i + LINES; i < e; i++) {
        a += (raw[i] | raw[m + i] << 8) << 16 >> 16; dx[i] = a;
        t[0][i] = r = r + raw[2 * m + i] & 255; t[1][i] = g = g + raw[3 * m + i] & 255; t[2][i] = b = b + raw[4 * m + i] & 255;
        l = l + raw[5 * m + i] << 24 >> 24; ln[i] = l;
      }
    }
    return Object.assign(new TapeData(), { n, meta, dx, t, ln });
  }
}

const rng = seed => { let a = seed >>> 0; const u = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  u.normal = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(6.28318530718 * u()); return u; };
const smoothLines = (R, s) => {                         // white noise per line, blurred by s lines
  const r = Math.max(1, Math.floor(s * 3)), k = [], n = H + 2 * r, a = new Float32Array(n), o = new Float32Array(H); let sum = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-i * i / (2 * s * s)); k.push(v); sum += v; }
  for (let i = 0; i < n; i++) a[i] = R.normal();
  for (let y = 0; y < H; y++) { let v = 0; for (let i = 0; i <= 2 * r; i++) v += a[y + i] * k[i]; o[y] = v / sum; }
  return o;
};

/* opt: k screen colour, rainbow, bend, shake, bright (multipliers); roll; black: picture is empty; lit: light a black picture */
function tapeState(data, ref, W, seed, opt) {
  const j = Math.min(data.n, Math.max(3, Math.round(ref))) - 1, M = data.meta, o = j * LINES, R = rng(seed), rows = new Float32Array(H * 2 * 4);
  const n3 = smoothLines(R, 3), n8 = smoothLines(R, 0.8), n2 = smoothLines(R, 2), ph = R() * 6, roll = M.roll[j], sc = W / 480 / 4 * opt.bend;
  if (opt.still) { n3.fill(0); n8.fill(0); n2.fill(0); }                  // for tests: no dice
  for (let y = 0; y < H; y++) {
    const q = y * 239 / (H - 1), a = Math.floor(q), b = Math.min(239, a + 1), w = q - a, near = Math.round(q), i = y * 4, c = (H + y) * 4;
    const d = Math.max(-420, Math.min(420, data.dx[o + near] * sc));
    rows[i] = d + n3[y] * 0.5 + 1.3 * Math.sin(y / H * 5 + (opt.still ? 0 : ph));
    rows[i + 1] = roll < 255 && near >= roll ? -opt.roll * H * Math.min(1, opt.bend) : 0;
    rows[i + 2] = (data.ln[o + a] * (1 - w) + data.ln[o + b] * w) / 1800 * opt.rainbow;
    rows[i + 3] = n8[y] * 0.004;
    for (let e = 0; e < 3; e++) rows[c + e] = 1 + ((data.t[e][o + a] * (1 - w) + data.t[e][o + b] * w) / 255 - 1) * Math.min(1, opt.rainbow);
    rows[c + 3] = 1 + 0.8 * n2[y];
  }
  const specks = []; for (let i = 0, n = Math.min(6, Math.floor(-Math.log(1 - R()) * 2.2)); i < n; i++) specks.push([R(), R(), 1.2 + 3 * R(), R() * 3.14, 0.45 + 0.55 * R(), R() < 0.45 ? 1 : 0]);
  const s = opt.shake; if (opt.still) specks.length = 0;
  return { rows, specks, scr: M.scr[j], k: opt.k, gain: M.gain[j] * opt.bright, soft: M.soft[j], peak: M.peak[j], harsh: M.harsh[j], zoom: 0.925 * M.zoom[j] * (opt.zoom || 1),
    cx: 0.5 + R.normal() * 0.0045 * s, cy: 0.5 + R.normal() * 0.0055 * s, tilt: R.normal() * 0.16 * s, noise: [R(), R(), R(), R()], lit: opt.black ? opt.lit : 0, amp: opt.still ? 0 : 1, dark: opt.dark || 0, ghost: opt.ghost === undefined ? 0.16 : opt.ghost };
}

const VS = `#version 300 es
void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}`;
const HEAD = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
uniform vec2 S;            // size of the target
const float H=480.;const vec3 Y=vec3(.299,.587,.114);
`;
const FS = {
src: `uniform sampler2D cur,prv;uniform float ghost,lit;uniform vec3 scr;uniform int rot;out vec4 o;
vec2 R(vec2 u){return rot==1?vec2(u.y,1.-u.x):rot==2?1.-u:rot==3?vec2(1.-u.y,u.x):u;}
vec3 a(sampler2D t,vec2 u){vec2 e=.25/S;return .25*(texture(t,R(u+e)).rgb+texture(t,R(u-e)).rgb+texture(t,R(u+vec2(e.x,-e.y))).rgb+texture(t,R(u+vec2(-e.x,e.y))).rgb);}
void main(){vec2 u=gl_FragCoord.xy/S;vec3 g=a(cur,u);if(ghost>0.)g=mix(g,a(prv,u),ghost);g=1.-(1.-g)*(1.-lit*scr);o=vec4(g,dot(g,Y));}`,
warp: `uniform sampler2D t,rows;uniform float zoom,cx,cy,gain;layout(location=0) out vec4 o;layout(location=1) out vec4 m;
void main(){float W=S.x,x=gl_FragCoord.x-.5,y=gl_FragCoord.y-.5;vec4 r=texelFetch(rows,ivec2(int(y),0),0);float z=zoom*(1.+2.*${OV});
float X=(x-r.x-W*.5)/z+cx*W,V=(y+r.y-H*.5)/z+cy*H;float live=(X>=1.&&X<=W-2.&&V*2.+.5>=0.&&V*2.+.5<=2.*H-1.)?1.:0.;
vec2 u=vec2((X+.5)/W,(V*2.+1.)/(2.*H));u=clamp(u,vec2(.5/W,.5/960.),vec2(1.-.5/W,1.-.5/960.));float e=1./960.;
vec4 c=.45*texture(t,u)+.24*(texture(t,u+vec2(0,e))+texture(t,u-vec2(0,e)))+.035*(texture(t,u+vec2(0,2.*e))+texture(t,u-vec2(0,2.*e)));
float a=X/W,b=V/H;a=clamp(a,0.,1.);b=clamp(b,0.,1.);
float g=1.+.55*(.62*exp(-((a-.62)*(a-.62)/.09+(b-.55)*(b-.55)/.13))-.62*clamp(((a-.5)*(a-.5)+(b-.5)*(b-.5))*1.9,0.,1.)-.10);
o=vec4(max(vec3(0.),(.012+.86*c.rgb)*g*gain),(.03+.97*c.a)*g*gain);
float q=(a-.62)/.80,w=(b-.55)/.72;m=vec4(live,clamp((q*q+w*w)*1.25-.12,0.,1.)*.75,0.,1.);}`,
blur: `uniform sampler2D t;uniform vec2 dir;uniform float sig;out vec4 o;
void main(){vec2 u=gl_FragCoord.xy/S;vec4 s=texture(t,u);float w=1.;int n=int(ceil(sig*2.6));for(int i=1;i<=n;i++){float k=exp(-float(i*i)/(2.*sig*sig));vec2 d=dir*float(i)/S;s+=k*(texture(t,u+d)+texture(t,u-d));w+=2.*k;}o=s/w;}`,
paint: `uniform sampler2D t,m;uniform vec3 scr;uniform float k,keep;out vec4 o;
vec3 lut(vec3 i,vec3 d,vec3 p,vec3 h,float x){return x<.10?mix(i*.55,i,x/.10):x<.52?mix(i,d,(x-.10)/.42):x<.90?mix(d,p,(x-.52)/.38):x<1.25?mix(p,h,(x-.90)/.35):mix(h,h*.3+.7,clamp((x-1.25)/.35,0.,1.));}
float sat(vec2 u){vec3 c=texture(t,u).rgb;float a=max(c.r,max(c.g,c.b)),b=min(c.r,min(c.g,c.b));return clamp(((a-b)/(a+.03)-.22)/.26,0.,1.);}
void main(){vec2 u=gl_FragCoord.xy/S,e=1./S;vec4 c=texture(t,u);float L=max(c.a,0.),rim=texture(m,u).g;
vec3 a=lut(scr*.22,scr*.66,min(scr,1.),min(scr*.5+.46,1.),L),nb=lut(vec3(28,22,22)/255.,vec3(110,96,88)/255.,vec3(188,168,150)/255.,vec3(230,214,196)/255.,L*.92);a+=(nb-a)*rim;
float own=.34*sat(u)+.165*(sat(u+vec2(2.5*e.x,0))+sat(u-vec2(2.5*e.x,0))+sat(u+vec2(0,1.5*e.y))+sat(u-vec2(0,1.5*e.y)));float kk=k*(1.-own*keep);
a=a*kk+c.rgb*(1.-kk)*(1.-.35*rim);o=vec4(dot(a,Y),dot(a,vec3(.5959,-.2746,-.3213)),dot(a,vec3(.2115,-.5227,.3112)),L);}`,
multi: `uniform sampler2D t;uniform vec2 dir;uniform vec3 sg;uniform float lag;uniform int first;out vec4 o;
void main(){vec2 u=gl_FragCoord.xy/S;vec4 s=vec4(0.),w=vec4(0.);float mx=max(sg.x,max(sg.y,sg.z));int n=int(ceil(mx*2.6));vec4 q=1./(2.*vec4(sg.x*sg.x,sg.y*sg.y,sg.z*sg.z,sg.z*sg.z));
for(int i=-n;i<=n;i++){vec2 d=dir*float(i)/S;vec4 k=exp(-float(i*i)*q);vec4 a=texture(t,u+d),b=lag>0.?texture(t,u+d-vec2(lag/S.x,0)):a;vec4 v=first==1?vec4(a.x,a.x,b.y,b.z):a;s+=k*v;w+=k;}o=s/w;}`,
join: `uniform sampler2D t,b,m,rows,noise;uniform float peak,harsh,dark,amp;uniform vec4 off;out vec4 o;
void main(){vec2 p=gl_FragCoord.xy,u=p/S,e=1./S;int r=int(p.y);vec4 a=texture(t,u),q=texture(b,u),R=texelFetch(rows,ivec2(r,0),0);float y=a.x,L=a.w,h1=y-q.x,h2=y-q.y;vec2 c=q.zw;
if(harsh>0.){float w=textureLod(t,u,6.).x;y=y*(1.-.55*harsh)+.55*harsh*w*.72+harsh*(1.5*h1+1.5*h2);}
y+=peak*(.55*h1+.42*h2);
vec4 n=amp*texture(noise,p/512.+off.xy);vec2 cn=amp*texture(noise,vec2(p.x/14.,p.y/3.)/512.+off.zw).ba;
y+=(n.x*.007+R.w)*(1.+1.6*harsh);float dk=clamp(1.-y*3.2,0.,1.);c+=cn*(.008+.05*dark*dk);y+=dark*dk*n.y*.05;
vec3 v=vec3(y+.9563*c.x+.6210*c.y,y-.2721*c.x-.6474*c.y,y-1.1070*c.x+1.7046*c.y);
vec3 T=.56*texelFetch(rows,ivec2(r,1),0).rgb+.22*(texelFetch(rows,ivec2(max(r-1,0),1),0).rgb+texelFetch(rows,ivec2(min(r+1,479),1),0).rgb);T=clamp(T/max(T.r,max(T.g,T.b)),0.,1.);
float g=clamp((1.-min(T.r,min(T.g,T.b)))*1.18,0.,1.),l=0.,w=0.;for(int i=-4;i<=4;i++){float k=exp(-float(i*i)*4./32.);l+=k*texture(t,u+vec2(float(i)*2.*e.x,0)).w;w+=k;}
v=v*(1.-g)+g*(.82-.16*(1.-g))*T*clamp(.30+.70*l/w,.24,1.10);v=max(v+R.z*1.3*(.3+v),0.);
float ed=0.;w=0.;for(int i=-3;i<=3;i++){float k=exp(-float(i*i)/2.4);ed+=k*texelFetch(m,ivec2(clamp(int(p.x)+i,0,int(S.x)-1),r),0).x;w+=k;}ed/=w;
o=vec4(v*ed+(vec3(.012,.008,.030)*texelFetch(rows,ivec2(r,1),0).a+cn.x*.004)*(1.-ed),1.);}`,
glow: `uniform sampler2D t;out vec4 o;void main(){vec2 u=gl_FragCoord.xy/S,e=.25/S;vec3 s=vec3(0.);for(int i=0;i<4;i++){vec3 c=texture(t,u+vec2(i%2==0?-e.x:e.x,i<2?-e.y:e.y)).rgb;s+=clamp(dot(c,Y)-.5,0.,1.)*c;}o=vec4(s*.25,1.);}`,
film: `uniform sampler2D t,g;uniform float tilt,W;uniform vec2 full;uniform vec4 sp[6];uniform vec2 sq[6];uniform int ns;out vec4 o;
vec3 bs(vec2 p){vec2 z=vec2(W,H);p-=.5;vec2 f=fract(p),i=floor(p),f2=f*f,f3=f2*f,a=(1.-f)*(1.-f)*(1.-f)/6.,b=(4.-6.*f2+3.*f3)/6.,c=(1.+3.*f+3.*f2-3.*f3)/6.,d=f3/6.;
vec2 s0=a+b,s1=c+d,p0=(i-.5+b/s0)/z,p1=(i+1.5+d/s1)/z;return (texture(t,vec2(p0.x,p0.y)).rgb*s0.x+texture(t,vec2(p1.x,p0.y)).rgb*s1.x)*s0.y+(texture(t,vec2(p0.x,p1.y)).rgb*s0.x+texture(t,vec2(p1.x,p1.y)).rgb*s1.x)*s1.y;}
void main(){vec2 f=vec2(gl_FragCoord.x,S.y-gl_FragCoord.y),q=(f/S-.5)*full;float c=cos(tilt),s=sin(tilt),m=1.-2.*(.012+abs(s)*.62);q*=m;q=vec2(q.x*c-q.y*s,q.x*s+q.y*c);vec2 u=q/full+.5;
vec3 v=bs(u*vec2(W,H))+.275*texture(g,u).rgb;v=mix(v,.80+(1.-exp(-(v-.80)/.20))*.20,step(.80,v));
vec2 px=f/S*full;for(int i=0;i<ns;i++){vec2 d=px-sp[i].xy*full;float a=sp[i].w;d=vec2(d.x*cos(a)+d.y*sin(a),(d.y*cos(a)-d.x*sin(a))/sq[i].x);float k=1.-smoothstep(sp[i].z-.6,sp[i].z+.6,length(d));v=mix(v,sq[i].y>.5?vec3(.93,.94,.90):vec3(.03),k);}
o=vec4(clamp(v,0.,1.),1.);}`,
copy: `uniform sampler2D cur;uniform int rot;out vec4 o;vec2 R(vec2 u){return rot==1?vec2(u.y,1.-u.x):rot==2?1.-u:rot==3?vec2(1.-u.y,u.x):u;}
void main(){o=vec4(texture(cur,R(vec2(gl_FragCoord.x,S.y-gl_FragCoord.y)/S)).rgb,1.);}`
};

class TapeGL {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("webgl");
    if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) throw new Error("float");
    this.canvas = canvas; this.prog = {}; this.W = 0;
    const vs = this.shader(gl.VERTEX_SHADER, VS);
    for (const k in FS) {
      const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, this.shader(gl.FRAGMENT_SHADER, HEAD + FS[k])); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(k + ": " + gl.getProgramInfoLog(p));
      const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i), nm = a.name.replace("[0]", ""); u[nm] = { at: gl.getUniformLocation(p, a.name), type: a.type }; }
      this.prog[k] = { p, u };
    }
    gl.bindVertexArray(gl.createVertexArray());
    this.cur = this.tex(); this.prv = this.tex(); this.rows = this.tex(gl.NEAREST); this.noise = this.makeNoise();
    for (const t of [this.cur, this.prv]) { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
  }
  shader(type, src) { const gl = this.gl, s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  tex(f) { const gl = this.gl, t = gl.createTexture(); f = f || gl.LINEAR; gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, f], [gl.TEXTURE_MAG_FILTER, f], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; }
  makeNoise() {                                          // x,y: two grains, z,w: colour noise; all repeat after 512
    const gl = this.gl, N = 512, R = rng(77), out = new Float32Array(N * N * 4);
    const field = (sx, sy, amp) => { let a = Float32Array.from({ length: N * N }, () => R.normal());
      for (const [s, dx, dy] of [[sx, 1, 0], [sy, 0, 1]]) { const r = Math.ceil(s * 3), k = [], b = new Float32Array(N * N); let sum = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-i * i / (2 * s * s)); k.push(v); sum += v; }
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * a[(y + i * dy & N - 1) * N + (x + i * dx & N - 1)]; b[y * N + x] = v / sum; } a = b; } return a.map(v => v * amp); };
    [field(1.6, 0.6, 2.2), field(1.1, 0.5, 1), field(0.35, 0.35, 1), field(0.35, 0.35, 1)].forEach((f, c) => { for (let i = 0; i < N * N; i++) out[i * 4 + c] = f[i]; });
    const t = this.tex(); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, N, N, 0, gl.RGBA, gl.FLOAT, out); return t;
  }
  size(w, h) {                                           // w,h: real size of the video; the canvas may be smaller
    const W = Math.max(160, Math.round(H * w / h / 2) * 2); this.full = [w, h]; if (W === this.W) return; this.W = W; const gl = this.gl;
    if (this.rt) for (const r of Object.values(this.rt)) { r.t.forEach(t => gl.deleteTexture(t)); gl.deleteFramebuffer(r.f); }
    const mk = (a, b, n = 1, mip) => { const t = [], f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      for (let i = 0; i < n; i++) { const x = this.tex(); gl.texStorage2D(gl.TEXTURE_2D, mip ? 8 : 1, gl.RGBA16F, a, b); if (mip) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0); t.push(x); }
      gl.drawBuffers(t.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); return { t, f, w: a, h: b }; };
    const q = Math.round(W / 4); this.rt = { a: mk(W, 960), b: mk(W, H, 2), c: mk(W, H), d: mk(W, H, 1, true), e: mk(W, H), f: mk(W, H), o: mk(W, H), g: mk(q, 120), h: mk(q, 120) };
  }
  run(name, to, un) {
    const gl = this.gl, { p, u } = this.prog[name]; gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); const w = to ? to.w : this.canvas.width, h = to ? to.h : this.canvas.height; gl.viewport(0, 0, w, h);
    let unit = 0; un.S = [w, h];
    for (const k in un) { const a = u[k]; if (!a) continue; const v = un[k];
      switch (a.type) { case gl.SAMPLER_2D: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(a.at, unit++); break; case gl.INT: gl.uniform1i(a.at, v); break; case gl.FLOAT: gl.uniform1f(a.at, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(a.at, v); break; case gl.FLOAT_VEC3: gl.uniform3fv(a.at, v); break; case gl.FLOAT_VEC4: gl.uniform4fv(a.at, v); break; } }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /* a new picture; keep: the one before it stays as the ghost on the slow screen */
  picture(src, keep = true) { const gl = this.gl; if (keep) [this.cur, this.prv] = [this.prv, this.cur]; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.cur); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); this.fresh = !this.had; this.had = true; }
  forget() { this.had = false; }
  forgetGhost() { this.fresh = true; }                   // after a jump the last picture is not the one before
  plain(rot = 0) { this.run("copy", null, { cur: this.cur, rot }); }
  draw(s, rot = 0) {
    const gl = this.gl, r = this.rt; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.rows); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, H, 2, 0, gl.RGBA, gl.FLOAT, s.rows);
    this.run("src", r.a, { cur: this.cur, prv: this.prv, ghost: this.fresh ? 0 : s.ghost, lit: s.lit, scr: s.scr, rot });
    this.run("warp", r.b, { t: r.a.t[0], rows: this.rows, zoom: s.zoom, cx: s.cx, cy: s.cy, gain: s.gain });
    this.run("blur", r.c, { t: r.b.t[0], dir: [1, 0], sig: s.soft }); this.run("blur", r.e, { t: r.c.t[0], dir: [0, 1], sig: Math.max(0.3, s.soft * 0.42) });
    this.run("paint", r.d, { t: r.e.t[0], m: r.b.t[1], scr: s.scr, k: s.k, keep: 1 }); if (s.harsh > 0) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, r.d.t[0]); gl.generateMipmap(gl.TEXTURE_2D); }
    this.run("multi", r.f, { t: r.d.t[0], dir: [1, 0], sg: [2.2, 7, 9], lag: 5, first: 1 }); this.run("multi", r.e, { t: r.f.t[0], dir: [0, 1], sg: [1.1, 3.5, 1], lag: 0, first: 0 });
    this.run("join", r.o, { t: r.d.t[0], b: r.e.t[0], m: r.b.t[1], rows: this.rows, noise: this.noise, peak: s.peak, harsh: s.harsh, dark: s.dark, amp: s.amp, off: s.noise });
    this.run("glow", r.g, { t: r.o.t[0] }); this.run("blur", r.h, { t: r.g.t[0], dir: [1, 0], sig: 9 }); this.run("blur", r.g, { t: r.h.t[0], dir: [0, 1], sig: 5 });
    const sp = new Float32Array(24), sq = new Float32Array(12); s.specks.forEach((a, i) => { sp.set([a[0], a[1], a[2], a[3]], i * 4); sq.set([a[4], a[5]], i * 2); });
    this.run("film", null, { t: r.o.t[0], g: r.g.t[0], tilt: s.tilt * Math.PI / 180, W: this.W, full: this.full, sp, sq, ns: s.specks.length });
  }
}
Object.assign(globalThis, { TapeData, TapeGL, tapeState, tapeRandom: rng });
})();
