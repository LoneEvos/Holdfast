// The clear plastic strips of a cold room door, hanging from the rail in front of a picture. Food on hold is behind them; they part when a person decides.
// One hidden WebGL canvas draws every curtain, and only while something moves. Without WebGL the styles draw plain strips over the picture.
const MOST = 28;
const VERTEX = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0, 1); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D pic; uniform vec2 size, texels; uniform vec4 crop; uniform int count; uniform float wide; uniform vec2 strip[${MOST}];
out vec4 color;
void main() {
  vec2 at = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / size;
  float bend = 0., layers = 0., light = 0., shade = 1., pixel = 2. / (size.x * wide);
  for (int k = 0; k < count; k++) {
    int i = k * 2 < count ? k * 2 : (k * 2 - count) / 2 * 2 + 1; // every second strip hangs in front
    if (i >= count) continue;
    float f = float(i), swing = strip[i].y, u = (at.x - strip[i].x - swing * pow(at.y, 1.5)) / (.5 * wide);
    float on = 1. - smoothstep(1. - pixel, 1. + pixel, abs(u));
    if (on <= 0.) continue;
    float wave = sin(at.y * 7. + f * 2.4) * .5 + sin(at.y * 17. + f * 5.1) * .2, turn = clamp(swing * 7., -.6, .6);
    bend += on * wide * (-.17 * u + .10 * (fract(sin(f * 91.7) * 437.5) - .5) + .035 * wave);
    layers += on;
    shade *= 1. - on * .16 * smoothstep(.78, .97, abs(u));
    light += on * (.26 * exp(-pow((u - .34 - turn - .05 * wave) / .11, 2.)) + .13 * exp(-pow((u + .58 - turn) / .05, 2.))) * (.72 + .28 * sin(at.y * 5. + f));
    light += on * .34 * smoothstep(1. - 5. * pixel, 1. - 2. * pixel, abs(u));
  }
  vec2 to = crop.xy + (at + vec2(bend, 0)) * crop.zw;
  float blur = .0065 * min(layers, 2.);
  vec3 c = vec3(0);
  if (layers < .01) c = textureLod(pic, to, 0.).rgb;
  else {
    float level = max(log2(blur * texels.y * .55), 0.) * min(layers, 1.);
    for (int i = 0; i < 14; i++) { float a = float(i) * 2.39996, r = blur * sqrt((float(i) + .5) / 14.); c += textureLod(pic, to + r * vec2(cos(a) * crop.z * size.y / size.x, sin(a) * crop.w), level).rgb; }
    c /= 14.;
    c = mix(c, vec3(.84, .92, .94), min(.09 * layers, .3)) * mix(vec3(1), vec3(.93, .985, 1.), min(layers, 1.)) * shade + light * vec3(.92, .98, 1.) * .62;
  }
  color = vec4(c, 1);
}`;

let shared; // undefined: not tried yet. null: this browser cannot do it.
function painter() {
  if (shared !== undefined) return shared;
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl) return (shared = null);
  const program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, code);
    gl.compileShader(s);
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return (shared = null);
  gl.useProgram(program);
  const at = Object.fromEntries(["size", "texels", "crop", "count", "wide", "strip"].map((n) => [n, gl.getUniformLocation(program, n)]));
  const pictures = new Map(); // one texture for each picture, however many curtains show it
  const texture = (img) => {
    if (!pictures.has(img.currentSrc)) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
      pictures.set(img.currentSrc, t);
    }
    return pictures.get(img.currentSrc);
  };
  canvas.addEventListener("webglcontextlost", () => {
    shared = null;
    for (const c of document.querySelectorAll(".curtain.drawn")) c.classList.remove("drawn"); // back to the blurred picture
  });
  return (shared = { gl, canvas, at, texture });
}

const still = matchMedia("(prefers-reduced-motion: reduce)");

/** Hangs strips in front of the img inside box. strips: how many. open: starts parted. view: the part of the picture to show, from top to bottom. react: strips move out of the way of the pointer. */
export function hang(box, { strips = 7, open = false, react = false, view = [0, 1] } = {}) {
  const img = box.querySelector("img");
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  box.append(canvas);
  box.classList.add("curtain");
  box.classList.toggle("parted", open);
  const pen = canvas.getContext("2d");
  const n = Math.min(strips, MOST), wide = 1.24 / n;
  // Each strip slides on the rail (x, speed v) and swings below it (s, speed w), in parts of the width.
  const all = Array.from({ length: n }, (_, i) => ({ home: (i + 0.5) / n, x: 0, v: 0, s: 0, w: 0 }));
  let parted = open ? 1 : 0, seen = false, frame = 0, last = 0, hand = null;
  const goal = (b) => {
    if (!parted) return b.home;
    const packed = b.home < 0.5 ? b.home * 0.2 : 1 - (1 - b.home) * 0.2; // gathered at both sides
    return b.home + (packed - b.home) * parted;
  };
  const rest = () => all.forEach((b) => Object.assign(b, { x: goal(b), v: 0, s: 0, w: 0 }));
  rest();

  const draw = () => {
    const p = painter();
    if (!p || !img.complete || !img.naturalWidth || !canvas.width) return;
    const { gl, at } = p, W = canvas.width, H = canvas.height;
    if (p.canvas.width < W || p.canvas.height < H) Object.assign(p.canvas, { width: Math.max(p.canvas.width, W), height: Math.max(p.canvas.height, H) });
    gl.bindTexture(gl.TEXTURE_2D, p.texture(img));
    gl.viewport(0, 0, W, H);
    // Every width shows the same height of the picture. In a wide box the plain wall and shelf at its edges simply go on.
    const high = view[1] - view[0], across = (high * img.naturalHeight * W) / (img.naturalWidth * H);
    gl.uniform2f(at.size, W, H);
    gl.uniform2f(at.texels, img.naturalWidth, img.naturalHeight);
    gl.uniform4f(at.crop, (1 - across) / 2, view[0], across, high);
    gl.uniform1i(at.count, n);
    gl.uniform1f(at.wide, wide);
    gl.uniform2fv(at.strip, all.flatMap((b) => [b.x, b.s]));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (gl.isContextLost()) return;
    pen.drawImage(p.canvas, 0, p.canvas.height - H, W, H, 0, 0, W, H);
    box.classList.add("drawn");
  };

  const move = (dt) => {
    let energy = 0;
    for (const b of all) {
      // Strips near the gap go first and the others follow.
      const pull = 70 + 90 * (1 - Math.abs(b.home - 0.5) * 2), push = pull * (goal(b) - b.x) - 15 * b.v;
      b.v += push * dt;
      b.x += b.v * dt;
      let force = -42 * b.s - 2.6 * b.w - 0.55 * push; // the lower end stays behind, then swings past
      if (hand) {
        const gap = b.x + b.s - hand.x, near = Math.exp(-((gap / (1.5 * wide)) ** 2));
        force += near * (Math.sign(gap || 1) * 5 + hand.v * 5.5) * (0.35 + 0.65 * hand.y);
      }
      b.w += force * dt;
      b.s = Math.max(-0.16, Math.min(0.16, b.s + b.w * dt));
      energy += Math.abs(b.v) + Math.abs(b.w) + Math.abs(goal(b) - b.x) * 4 + Math.abs(b.s) * 2;
    }
    if (hand) hand.v *= 0.9;
    return energy;
  };
  const tick = (now) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    let energy = 0;
    for (let i = 0; i < 6; i++) energy = move(dt / 6);
    draw();
    frame = seen && energy > 0.004 ? requestAnimationFrame(tick) : 0;
  };
  const wake = () => {
    if (frame || !seen) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  new IntersectionObserver(([e]) => ((seen = e.isIntersecting), seen && wake())).observe(box);
  new ResizeObserver(() => {
    const d = Math.min(devicePixelRatio, 2);
    Object.assign(canvas, { width: Math.round(box.clientWidth * d), height: Math.round(box.clientHeight * d) });
    draw();
  }).observe(box);
  img.addEventListener("load", draw);

  if (react) {
    box.addEventListener("pointermove", (e) => {
      if (still.matches) return;
      const r = box.getBoundingClientRect(), x = (e.clientX - r.left) / r.width;
      const speed = hand ? ((x - hand.x) / Math.max(e.timeStamp - hand.t, 4)) * 1000 : 0;
      hand = { x, y: (e.clientY - r.top) / r.height, v: Math.max(-3, Math.min(3, speed)), t: e.timeStamp };
      wake();
    });
    for (const end of ["pointerleave", "pointercancel"]) box.addEventListener(end, () => ((hand = null), wake()));
  }

  return {
    box,
    /** Parts the strips or closes them again. */
    part(yes) {
      if (parted === (yes ? 1 : 0)) return;
      parted = yes ? 1 : 0;
      box.classList.toggle("parted", yes);
      still.matches ? (rest(), draw()) : wake();
    },
  };
}
