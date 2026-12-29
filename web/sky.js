// What is drawn: the city, the walks, and the ring of grain at the end of one. Points are metres, east and north.
import { corners, distance } from './core.js';

export const PALE = '#f5ecc2', BLUE = '#007190'; // Sanzo Wada's combination #208
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ramp = (t, from, len) => { const k = clamp((t - from) / len); return k * k * (3 - 2 * k); };

const RING = `#version 300 es
precision highp float; uniform vec2 size; uniform float light; uniform float px; uniform vec2 from; uniform float grow; out vec4 o_;
float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}
vec3 lab(vec3 c) {
    c = pow(c, vec3(2.2));
    vec3 lms = vec3(dot(c, vec3(0.4122, 0.5363, 0.0514)), dot(c, vec3(0.2119, 0.6807, 0.1074)), dot(c, vec3(0.0883, 0.2817, 0.6300)));
    lms = pow(max(lms, vec3(0.0)), vec3(1.0/3.0));
    return vec3(dot(lms, vec3(0.2105, 0.7936, -0.0041)), dot(lms, vec3(1.9780, -2.4286, 0.4506)), dot(lms, vec3(0.0259, 0.7828, -0.8087)));
}
vec3 rgb(vec3 c) {
    vec3 lms = vec3(c.x + 0.3963 * c.y + 0.2158 * c.z, c.x - 0.1056 * c.y - 0.0639 * c.z, c.x - 0.0895 * c.y - 1.2915 * c.z);
    lms = lms * lms * lms;
    vec3 o = vec3(dot(lms, vec3(4.0767, -3.3077, 0.2310)), dot(lms, vec3(-1.2684, 2.6098, -0.3413)), dot(lms, vec3(-0.0042, -0.7034, 1.7076)));
    return pow(clamp(o, 0.0, 1.0), vec3(1.0/2.2));
}

const vec3 list[6] = vec3[6](
        vec3(0.0), vec3(0.0, 0.443, 0.565), vec3(0.035, 0.569, 0.592),
        vec3(0.961, 0.925, 0.761), vec3(0.0, 0.443, 0.565), vec3(0.0)
    );
    const float at[6] = float[6]( 0.0, 0.30, 0.56, 0.66, 0.76, 0.95 );
    
vec3 pick(float place) {
    vec3 c = vec3(0.0);
    for (int i = 0; i < 5; i++) {
        if (place >= at[i] && place < at[i + 1]) {
            float k = smoothstep(0.0, 1.0, (place - at[i]) / (at[i + 1] - at[i]));
            c = mix(lab(list[i]), lab(list[i + 1]), k);
        }
    }
        return c;
}
void main() {
    vec2 position = vec2(gl_FragCoord.x / px, size.y - gl_FragCoord.y / px);
    float place = 0.66 + (length(position - from) / size.y - grow) / 0.42;
    place += (hash(floor(position / 1.5) + 3.0) - 0.5) * 0.42; // the grain moves which color a spot takes, and keeps still
    o_ = vec4(rgb(pick(place)) * light, 1.0);
}
`;

let made; // one WebGL canvas, made when first needed
export const ring = () => (made === undefined ? (made = makeRing()) : made);
function makeRing() {
  const canvas = document.createElement('canvas'), g = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false });
  if (!g) return null;
  canvas.addEventListener('webglcontextlost', () => { made = undefined; }); // iOS takes it back while the app is away
  const p = g.createProgram();
  for (const [kind, text] of [[g.VERTEX_SHADER, '#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0,1);}'], [g.FRAGMENT_SHADER, RING]]) {
    const s = g.createShader(kind); g.shaderSource(s, text); g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) { console.error(g.getShaderInfoLog(s)); return null; }
    g.attachShader(p, s);
  }
  g.linkProgram(p); g.useProgram(p);
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  const a = g.getAttribLocation(p, 'a'); g.enableVertexAttribArray(a); g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0);
  const u = n => g.getUniformLocation(p, n), at = { size: u('size'), light: u('light'), from: u('from'), grow: u('grow'), px: u('px') };
  return (c, w, h, { strength, from, grow, px }) => {
    const W = Math.round(w * px), H = Math.round(h * px);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    g.viewport(0, 0, W, H);
    g.uniform2f(at.size, w, h); g.uniform1f(at.light, strength);
    g.uniform2f(at.from, from[0], from[1]); g.uniform1f(at.grow, grow); g.uniform1f(at.px, px);
    g.drawArrays(g.TRIANGLES, 0, 3);
    c.drawImage(canvas, 0, 0, w, h);
  };
}


/** How wide a line is at a zoom, widening as the iPhone app's map does. k: pixels a metre. */
function thick(stops, k) {
  const zoom = Math.log2(k * 78271.5);
  if (zoom <= stops[0]) return stops[1];
  for (let i = 0; i < stops.length - 2; i += 2) if (zoom <= stops[i + 2]) {
    const q = (1.4 ** (zoom - stops[i]) - 1) / (1.4 ** (stops[i + 2] - stops[i]) - 1);
    return stops[i + 1] + (stops[i + 3] - stops[i + 1]) * q;
  }
  return stops[stops.length - 1];
}

/** view: { x, y, k, w, h, middle, px }. Streets by how near they lie to a walk, then the walked ones. */
export function drawCity(c, view, seen, streets, litPaths, litSeen = 1) {
  if (seen <= 0.004) return;
  const { x, y, k, w, middle, px } = view;
  c.save();
  c.setTransform(px * k, 0, 0, -px * k, px * (w / 2 - x * k), px * (middle + y * k));
  c.lineJoin = 'round'; c.lineCap = 'butt'; c.strokeStyle = BLUE;
  const small = thick([11, 0.4, 14, 0.9, 17, 3.5], k) * 1.25, wide = thick([10, 0.5, 14, 1.8, 17, 6], k) * 1.25;
  for (const s of streets) {
    c.globalAlpha = seen * (s.step - 0.6) / 7.4 * (s.faint ? 0.45 : 1);
    c.lineWidth = (s.wide ? wide : s.faint ? small * 0.8 : small) / k;
    c.stroke(s.path);
  }
  c.lineCap = 'round'; c.strokeStyle = PALE; c.globalAlpha = seen * 0.62 * litSeen; c.lineWidth = thick([11, 0.8, 14, 1.8, 17, 4], k) / k;
  for (const path of litPaths) c.stroke(path);
  c.restore();
}

export function fourPoints(c, x, y, r) {
  const w = r * 0.12 * Math.SQRT1_2;
  c.beginPath(); c.moveTo(x, y - r);
  c.quadraticCurveTo(x + w, y - w, x + r, y); c.quadraticCurveTo(x + w, y + w, x, y + r);
  c.quadraticCurveTo(x - w, y + w, x - r, y); c.quadraticCurveTo(x - w, y - w, x, y - r);
  c.fill();
}

/** A constellation on a plane, ready to draw */
export function onPlane(shape, plane) {
  return {
    lines: shape.lines.map((l) => {
      const p = l.places.map((c) => plane.point(c)), at = [0];
      for (let i = 1; i < p.length; i++) at.push(at[i - 1] + distance(p[i - 1], p[i]));
      return { p, at, length: at[at.length - 1], from: l.from, to: l.to };
    }),
    fills: (shape.fills || []).map((f) => ({ p: f.places.map((c) => plane.point(c)), at: f.at })),
    stars: shape.stars.map((s) => ({ p: plane.point(s.place), size: s.size, isLast: s.isLast, at: s.at })),
  };
}

/** drawn: how far along it is, 0 to 1. since: seconds since the star at a share of the way lit, or null for a still picture. */
export function drawShape(c, shape, at, drawn, since, seen = 1) {
  if (seen <= 0) return;
  c.save();
  c.lineCap = c.lineJoin = 'round'; c.strokeStyle = c.fillStyle = PALE; c.lineWidth = 1.8; c.globalAlpha = seen * 0.8;
  for (const l of shape.lines) {
    if (l.from >= drawn && drawn < 1) continue;
    const far = l.length * clamp((drawn - l.from) / (l.to - l.from || 1));
    c.beginPath();
    for (let i = 0; i < l.p.length; i++) {
      let p = l.p[i];
      if (l.at[i] > far && i) { const a = l.p[i - 1], q = (far - l.at[i - 1]) / (l.at[i] - l.at[i - 1]); p = [a[0] + (p[0] - a[0]) * q, a[1] + (p[1] - a[1]) * q]; }
      const s = at(p);
      if (i) c.lineTo(s[0], s[1]); else c.moveTo(s[0], s[1]);
      if (l.at[i] > far) break;
    }
    c.stroke();
  }
  if (shape.fills?.length) { // what is guessed is dotted
    c.save(); c.setLineDash([0.1, 7]); c.lineWidth = 2.6; c.globalAlpha = seen * 0.6;
    for (const f of shape.fills) if (f.at <= drawn) { c.beginPath(); f.p.forEach((p, i) => { const q = at(p); if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }); c.stroke(); }
    c.restore();
  }
  c.globalAlpha = seen;
  for (const s of shape.stars) {
    const t = since ? since(s.at) : 9;
    if (t <= 0 || drawn <= 0) continue;
    const [x, y] = at(s.p), grown = 1 - Math.exp(-9 * t) * Math.cos(13 * t); // past its size, then back to it
    if (s.isLast) {
      fourPoints(c, x, y, Math.max(0, 16 * grown + (since ? 14 * Math.exp(-3.2 * t) * Math.min(1, t * 8) : 0)));
      if (since && t < 1.1) {
        c.globalAlpha = seen * 0.7 * (1 - t / 1.1); c.lineWidth = 1.5;
        c.beginPath(); c.arc(x, y, 14 + 70 * (1 - Math.exp(-2.6 * t)), 0, 7); c.stroke(); c.globalAlpha = seen;
      }
    } else {
      const r = (2.2 + 2.4 * s.size) * grown * (1 + 0.8 * Math.exp(-5 * t));
      if (!since) { c.fillStyle = '#000'; c.beginPath(); c.arc(x, y, r + 2.5, 0, 7); c.fill(); c.fillStyle = PALE; }
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    }
  }
  c.restore();
}

export const TIMES = { new: { wait: 0.7, length: 3, after: 2.4 }, old: { wait: 0.25, length: 1.3, after: 0.5 } };
/** One frame of a walk drawing itself, t seconds in. A walk that has just ended sends a ring out of its last star. */
export function drawReveal(c, view, shape, at, isNew, t) {
  const { wait, length } = isNew ? TIMES.new : TIMES.old;
  const moment = (share) => wait + length * Math.acos(1 - 2 * clamp(share)) / Math.PI;
  const drawn = t <= wait ? 0 : t >= wait + length ? 1 : (1 - Math.cos(Math.PI * (t - wait) / length)) / 2;
  const s = t - wait - length, last = shape.stars.find((star) => star.isLast);
  if (isNew && last && s > 0 && s < 2.2) {
    ring()?.(c, view.w, view.h, { strength: 0.95 * ramp(s, 0, 0.25) * (1 - ramp(s, 0.7, 1.4)), from: at(last.p), grow: -0.12 + 0.62 * (1 - Math.exp(-1.25 * s)), px: view.px });
  }
  drawShape(c, shape, at, drawn, (share) => t - moment(share));
}

/** A walk's shape, small, for the calendar */
export function drawSmall(c, w, h, shape) {
  const all = shape.lines.flatMap((l) => l.p), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const [a, b, d, e] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], k = Math.min((w - 8) / Math.max(150, b - a), (h - 8) / Math.max(150, e - d));
  const at = ([x, y]) => [w / 2 + (x - (a + b) / 2) * k, h / 2 - (y - (d + e) / 2) * k];
  c.strokeStyle = c.fillStyle = PALE; c.lineWidth = 1.2; c.lineJoin = c.lineCap = 'round';
  for (const l of shape.lines) {
    c.beginPath();
    corners(l.p, 1 / k).forEach(([i], n) => { const s = at(l.p[i]); if (n) c.lineTo(s[0], s[1]); else c.moveTo(s[0], s[1]); });
    c.stroke();
  }
  c.setLineDash([0.1, 2.6]);
  for (const f of shape.fills) { c.beginPath(); f.p.forEach((p, i) => { const s = at(p); if (i) c.lineTo(s[0], s[1]); else c.moveTo(s[0], s[1]); }); c.stroke(); }
  const last = shape.stars.find((s) => s.isLast);
  if (last) fourPoints(c, ...at(last.p), 4);
}
