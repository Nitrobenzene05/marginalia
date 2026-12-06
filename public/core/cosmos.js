const gradeColors = [
  [232 / 255, 122 / 255, 136 / 255],
  [230 / 255, 188 / 255, 122 / 255],
  [156 / 255, 212 / 255, 1],
  [1, 247 / 255, 230 / 255],
];
const ice = [92 / 255, 168 / 255, 1];
const gradeKinds = ['grade-0', 'grade-1', 'grade-2', 'grade-3'];
const feedbackEnds = [.400, .380, .575, .555];
const particleCounts = [16, 12, 9, 23];
const tau = 2 * Math.PI;
const clamp = (value, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, value));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);

function ease(t, x1 = .22, x2 = .36) {
  let low = 0, high = 1;
  for (let i = 0; i < 10; i++) {
    const u = (low + high) / 2;
    const x = 3 * u * (1 - u) * ((1 - u) * x1 + u * x2) + u ** 3;
    if (x < t) low = u;
    else high = u;
  }
  return t === 0 || t === 1 ? t : 1 - (1 - (low + high) / 2) ** 3;
}

const version = '#version 300 es\nprecision highp float;\n';
const screenVertex = version + /* glsl */`
out vec2 vUV;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUV = vec2(p.x, 1. - p.y);
  gl_Position = vec4(2. * p - 1., 0., 1.);
}`;
const atmosphere = version + /* glsl */`
in vec2 vUV;
out vec4 frag;
uniform vec2 uSize;
uniform vec2 uShift;
uniform float uTime, uReveal, uFlash, uFull;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(ign(i), ign(i + vec2(1,0)), f.x),
             mix(ign(i + vec2(0,1)), ign(i + vec2(1,1)), f.x), f.y);
}
void main() {
  vec2 uv = vUV;
  float y = uv.y;
  vec3 color = mix(vec3(7,10,19), vec3(12,18,34), exp(-4. * length((uv - vec2(.47, -.08)) * vec2(1.1,.8))));
  color = mix(color, vec3(4,6,12), smoothstep(.17,.75,length((uv - vec2(.5,.37)) * vec2(1.,.76)))) / 255.;
  vec2 beamUV = uv - uShift / uSize;
  float axis = .47 + tan(radians(6.)) * (beamUV.y + .08) * uSize.y / uSize.x;
  float width = mix(.07,.23,clamp((beamUV.y + .08) / .98,0.,1.));
  float trans = pow(clamp(1. - abs(beamUV.x-axis)/width,0.,1.),2.4);
  float depth = mix(.38,1.,smoothstep(0.,.25,y)) * (1. - smoothstep(.31,.90,y));
  float haze = 0.;
  if (uFull > .5) {
    vec2 drift = vec2(uTime * .010,0.);
    haze = .056 * (.60 * noise(beamUV * 2.2 - drift) + .40 * noise(beamUV * 4.8 + drift) - .5);
  }
  vec3 beam = mix(vec3(242,246,255),vec3(200,220,255),smoothstep(0.,.57,y)) / 255.;
  beam = mix(beam,vec3(1.,.97,.90),uFlash);
  color = mix(color,beam,trans * depth * (.13 + haze + .08 * uFlash));
  float large = clamp((uSize.y - 800.) / 280.,0.,1.);
  vec2 poolSize = vec2(mix(540.,680.,large) + 40. * uReveal, mix(84.,104.,large) + 8. * uReveal);
  float pool = length((uv - vec2(.5,mix(.86,.87,large))) * uSize / (poolSize * .5));
  color = mix(color,vec3(88,142,232)/255., .04 * (1. - smoothstep(.1,1.,pool)));
  color = mix(color,vec3(130,178,255)/255., .073 * (1. - smoothstep(0.,.58,pool)));
  color += .75 * (ign(gl_FragCoord.xy) - ign(gl_FragCoord.yx + 17.)) / 255.;
  frag = vec4(color,1.);
}`;

const perspective = /* glsl */`
uniform vec2 uSize;
uniform vec2 uCenter;
uniform float uScale;
vec4 project(vec3 p) {
  float w = 6.2 - p.z;
  vec2 focal = vec2(uSize.y / uSize.x, 1.) / tan(radians(14.));
  vec2 offset = vec2(2. * uCenter.x / uSize.x - 1., 1. - 2. * uCenter.y / uSize.y);
  return vec4(p.xy * focal + offset * w, 1.008032 * w - .2008032, w);
}`;
const cubeVertex = version + perspective + /* glsl */`
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
uniform vec3 uAngles;
out vec3 vNormal;
out vec3 vPosition;
out float vBevel;
vec3 orient(vec3 p) {
  vec3 c = cos(uAngles), s = sin(uAngles);
  p = vec3(c.y*p.x + s.y*p.z, p.y, c.y*p.z - s.y*p.x);
  p = vec3(p.x, c.x*p.y - s.x*p.z, s.x*p.y + c.x*p.z);
  return vec3(c.z*p.x - s.z*p.y, s.z*p.x + c.z*p.y, p.z);
}
void main() {
  vPosition = orient(aPosition) * uScale;
  vNormal = orient(aNormal);
  vec3 n = abs(aNormal);
  vBevel = 1. - max(n.x,max(n.y,n.z));
  gl_Position = project(vPosition);
}`;
const cubeFragment = version + /* glsl */`
in vec3 vNormal, vPosition;
in float vBevel;
out vec4 frag;
uniform vec3 uBounce;
uniform vec2 uLight;
void main() {
  vec3 n = normalize(vNormal);
  vec3 l = normalize(vec3(-.30,.80,.52));
  vec3 v = normalize(vec3(0.,0.,6.2) - vPosition);
  float fresnel = 1. - max(dot(n,v),0.);
  float diffuse = pow(dot(n,l) * .5 + .5, 1.45);
  vec3 cool = mix(vec3(.106,.133,.204),vec3(.580,.620,.700),smoothstep(.10,.60,diffuse));
  // Invert the tone curve for the display-referred ambient ramp.
  vec3 color = .14 * cool / (1.12 - cool);
  color += vec3(.918,.925,.937) * vec3(1.,.992,.973) * uLight.x * diffuse * smoothstep(.22,.78,diffuse);
  // A soft fill from the viewer keeps the lit faces reading as white, not grey.
  color += vec3(.92,.94,.97) * .22 * uLight.x * max(dot(n,v),0.) * smoothstep(.15,.55,diffuse);
  float specular = pow(max(dot(n,normalize(l+v)),0.), 20.);
  color += vec3(.910,.945,1.) * .38 * specular * smoothstep(0.,.12,vBevel);
  color += uBounce * (.30 + uLight.y) * max(-n.y,0.) * (.45 + .55 * fresnel);
  color += vec3(.722,.839,1.) * .26 * pow(fresnel,3.2) * (.35 + .65 * max(n.y,0.));
  frag = vec4(color / (color + .14) * 1.12,1.);
}`;

const ringVertex = version + perspective + /* glsl */`
out vec2 vPlane;
uniform float uRadius, uExtent;
const vec2 corners[6] = vec2[6](
  vec2(-1,-1),vec2(1,-1),vec2(-1,1),vec2(-1,1),vec2(1,-1),vec2(1,1)
);
void main() {
  vPlane = corners[gl_VertexID] * uExtent;
  float a = radians(68.);
  vec2 p = vPlane * uRadius;
  gl_Position = project(vec3(p.x,p.y*cos(a)-.18*uScale,p.y*sin(a)));
}`;
const ringFragment = version + /* glsl */`
in vec2 vPlane;
out vec4 frag;
uniform float uDpr, uRevealGlow;
uniform vec2 uRipple;
uniform vec3 uRippleColor;
float stroke(float d,float px,float width) {
  return 1. - smoothstep(width - .5,width + .5,abs(d) / px);
}
void main() {
  float r = length(vPlane);
  float px = max(length(vec2(dFdx(r),dFdy(r))) * uDpr, .0001);
  float sector = abs(fract(atan(vPlane.y,vPlane.x) * 1.909859 + .5) - .5);
  float gap = smoothstep(.05,.058,sector);
  float angleLight = clamp(.53 - .36 * vPlane.y - .16 * vPlane.x,0.,1.);
  float a = stroke(r - 1.45,px,.55) * (mix(.06,.25,angleLight) + uRevealGlow);
  float b = stroke(r - 2.05,px,.55) * gap * .10;
  float c = (1. - smoothstep(0.,4.,abs(r - 2.8) / px)) * .05;
  float d = stroke(r - uRipple.x,px,.55) * uRipple.y;
  if (uRippleColor.r > .99) d += stroke(r - uRipple.x + .32,px,.55) * uRipple.y * .56;
  frag = vec4((vec3(200,220,255)*a + vec3(141,187,255)*b + vec3(106,155,232)*c)/255. + uRippleColor*d, a+b+c+d);
}`;

const pointVertex = version + /* glsl */`
layout(location=0) in vec4 aPoint;
uniform vec2 uSize;
uniform float uDpr;
out float vAlpha;
flat out int vIndex;
void main() {
  gl_Position = vec4(2. * aPoint.x / uSize.x - 1., 1. - 2. * aPoint.y / uSize.y, 0., 1.);
  gl_PointSize = max(1.,aPoint.z * uDpr);
  vAlpha = aPoint.w;
  vIndex = gl_VertexID;
}`;
const pointFragment = version + /* glsl */`
in float vAlpha;
out vec4 frag;
uniform vec3 uColor;
uniform int uDustCount;
flat in int vIndex;
void main() {
  float falloff = 1. - smoothstep(.06,.50,length(gl_PointCoord-.5));
  vec3 color = vIndex < uDustCount ? vec3(.80,.89,1.) : uColor;
  frag = vec4(color,falloff*vAlpha);
}`;

function roundedCube() {
  const radius = .055;
  const inner = .50 - radius;
  // Three angular subdivisions between the planar face and the shared 45° seam.
  const round = [0, 1, 2, 3].map(i => inner + radius * Math.tan(i * Math.PI / 12));
  const grid = [...round.slice().reverse().map(x => -x), 0, ...round];
  const edge = grid.length - 1;
  const vertices = [], indices = [];
  const shared = new Map();
  for (const sign of [-1, 1]) {
    for (let axis = 0; axis < 3; axis++) {
      const face = [];
      for (let v = 0; v <= edge; v++) {
        for (let u = 0; u <= edge; u++) {
          const cell = [];
          cell[axis] = sign < 0 ? 0 : edge;
          cell[(axis + 1) % 3] = sign < 0 ? edge - u : u;
          cell[(axis + 2) % 3] = v;
          const key = cell.join(',');
          if (!shared.has(key)) {
            const p = cell.map(i => grid[i]);
            const center = p.map(x => clamp(x, -inner, inner));
            const delta = p.map((x, i) => x - center[i]);
            const length = Math.hypot(...delta);
            const normal = delta.map(x => x / length);
            shared.set(key, vertices.length / 6);
            vertices.push(...center.map((x, i) => x + radius * normal[i]), ...normal);
          }
          face.push(shared.get(key));
        }
      }
      const stride = grid.length;
      for (let row = 0; row < edge; row++) {
        for (let col = 0; col < edge; col++) {
          const a = row * stride + col;
          const b = a + 1, c = a + stride + 1, d = a + stride;
          indices.push(face[a], face[b], face[c], face[a], face[c], face[d]);
        }
      }
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

function program(gl, vertex, fragment, names) {
  const shaders = [];
  const handle = gl.createProgram();
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(handle, shader);
    }
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(handle));
    return { handle, u: Object.fromEntries(names.split(' ').map(name => [name, gl.getUniformLocation(handle, name)])) };
  } catch (error) {
    gl.deleteProgram(handle);
    throw error;
  } finally {
    for (const shader of shaders) gl.deleteShader(shader);
  }
}

function createRenderer(gl) {
  const { vertices, indices } = roundedCube();
  const sky = program(gl, screenVertex, atmosphere, 'uSize uShift uTime uReveal uFlash uFull');
  const cube = program(gl, cubeVertex, cubeFragment, 'uSize uCenter uScale uAngles uBounce uLight');
  const rings = program(gl, ringVertex, ringFragment, 'uSize uCenter uScale uRadius uExtent uDpr uRevealGlow uRipple uRippleColor');
  const points = program(gl, pointVertex, pointFragment, 'uSize uDpr uColor uDustCount');
  const cubeArray = gl.createVertexArray();
  gl.bindVertexArray(cubeArray);
  const mesh = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  const faces = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, faces);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  const pointArray = gl.createVertexArray();
  gl.bindVertexArray(pointArray);
  const stream = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, stream);
  gl.bufferData(gl.ARRAY_BUFFER, 48 * 16, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);

  return {
    draw(s) {
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.bindVertexArray(null);
      gl.useProgram(sky.handle);
      gl.uniform2f(sky.u.uSize, s.width, s.height);
      gl.uniform2f(sky.u.uShift, s.shiftX, s.shiftY);
      gl.uniform1f(sky.u.uTime, s.time);
      gl.uniform1f(sky.u.uReveal, s.reveal);
      gl.uniform1f(sky.u.uFlash, s.flash);
      gl.uniform1f(sky.u.uFull, s.tier === 2 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.useProgram(cube.handle);
      gl.uniform2f(cube.u.uSize, s.width, s.height);
      gl.uniform2f(cube.u.uCenter, s.x, s.y);
      gl.uniform1f(cube.u.uScale, s.scale);
      gl.uniform3f(cube.u.uAngles, s.tilt, s.turn, -.314);
      gl.uniform3fv(cube.u.uBounce, s.bounce);
      gl.uniform2f(cube.u.uLight, s.key, s.kick);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.bindVertexArray(cubeArray);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);

      gl.bindVertexArray(null);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(rings.handle);
      gl.uniform2f(rings.u.uSize, s.width, s.height);
      gl.uniform2f(rings.u.uCenter, s.x + s.shiftX, s.y + s.shiftY);
      gl.uniform1f(rings.u.uScale, s.scale);
      gl.uniform1f(rings.u.uRadius, .81 * s.scale);
      gl.uniform1f(rings.u.uExtent, Math.max(2.88, s.ripple + .12));
      gl.uniform1f(rings.u.uDpr, s.dpr);
      gl.uniform1f(rings.u.uRevealGlow, s.revealGlow);
      gl.uniform2f(rings.u.uRipple, s.ripple, s.rippleAlpha);
      gl.uniform3fv(rings.u.uRippleColor, s.color);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (s.count) {
        gl.disable(gl.DEPTH_TEST);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.useProgram(points.handle);
        gl.uniform2f(points.u.uSize, s.width, s.height);
        gl.uniform1f(points.u.uDpr, s.dpr);
        gl.uniform1i(points.u.uDustCount, s.dustCount);
        gl.uniform3fv(points.u.uColor, s.color);
        gl.bindVertexArray(pointArray);
        gl.bindBuffer(gl.ARRAY_BUFFER, stream);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, s.points, 0, s.count * 4);
        gl.drawArrays(gl.POINTS, 0, s.count);
      }
    },
    dispose() {
      for (const { handle } of [sky, cube, rings, points]) gl.deleteProgram(handle);
      for (const buffer of [mesh, faces, stream]) gl.deleteBuffer(buffer);
      for (const array of [cubeArray, pointArray]) gl.deleteVertexArray(array);
    },
  };
}

const fallback = `<svg class="cosmos-fallback" viewBox="-190 -90 380 180" aria-hidden="true">
  <defs>
    <linearGradient id="chamber-top" x2=".7" y2="1"><stop stop-color="#fffdf8"/><stop offset="1" stop-color="#e3ebf8"/></linearGradient>
    <linearGradient id="chamber-left" x2=".15" y2="1"><stop stop-color="#e6ebf3"/><stop offset="1" stop-color="#b9c3d3"/></linearGradient>
    <linearGradient id="chamber-right" x2=".2" y2="1"><stop stop-color="#30394f"/><stop offset="1" stop-color="#1d2437"/></linearGradient>
  </defs>
  <g fill="none" transform="translate(0 13)">
    <ellipse rx="185" ry="69" stroke="#6a9be8" opacity=".14"/>
    <ellipse rx="135" ry="50" stroke="#8dbbff" opacity=".24" stroke-dasharray="48 4"/>
    <ellipse rx="96" ry="36" stroke="#c8dcff" opacity=".27"/>
  </g>
  <g stroke-linejoin="round" stroke-width="1.5">
    <path d="M-62-23 -13-51Q-9-53-5-52L62-31Q65-30 62-27L15 4Q11 6 7 5L-62-19Q-66-21-62-23Z" fill="url(#chamber-top)" stroke="#e8f1ff"/>
    <path d="M-63-20 9 5 13 70Q13 74 9 73L-54 51Q-59 49-60 45Z" fill="url(#chamber-left)" stroke="#8b9ab3"/>
    <path d="M9 5 63-29 59 37Q59 42 55 45L13 73Z" fill="url(#chamber-right)" stroke="#56667f"/>
    <path d="M-58 47Q-57 50-53 51L10 73Q13 74 16 71L56 44" fill="none" stroke="#5ca8ff" opacity=".62"/>
  </g>
</svg>`;

function writePoint(points, index, x, y, size, alpha) {
  const at = index * 4;
  points[at] = x;
  points[at + 1] = y;
  points[at + 2] = size;
  points[at + 3] = alpha;
}

function dust(s, time, seeds) {
  for (let i = 0; i < 24; i++) {
    const [start, spread, phase, size, opacity, drift] = seeds[i];
    const front = i >= 18;
    const y = ((start * s.height - time * ((front ? 12 : 6) + 4 * drift)) % s.height + s.height) % s.height;
    const v = y / s.height;
    const width = mix(.07, .23, clamp((v + .08) / .98));
    const offset = spread * .92 + .07 * Math.sin(time * .23 + phase * tau);
    const axis = .47 * s.width + (y + .08 * s.height) * Math.tan(Math.PI / 30);
    const alpha = (front ? mix(.09, .18, opacity) : mix(.16, .30, opacity))
      * (1 - Math.abs(offset) ** 1.6) * smooth(clamp(v * 8)) * smooth(clamp((.90 - v) * 5));
    writePoint(s.points, i, axis + offset * width * s.width + s.shiftX, y + s.shiftY,
      front ? mix(3.5, 5, size) : mix(1.5, 2.5, size), alpha);
  }
}

function gradeParticles(s, event, age, target, seeds) {
  const { grade, x, y } = event;
  const elapsed = age - .055;
  if (elapsed < 0) return;
  const count = Math.min(particleCounts[grade], s.tier === 1 ? 10 : 24);
  for (let i = 0; i < count; i++) {
    const [, spread, phase, size, opacity, drift] = seeds[i];
    let px, py, width, alpha;
    if (grade < 2) {
      const p = clamp(elapsed / .325);
      if (p === 1) break;
      px = x + spread * (grade === 0 ? 29 * p : mix(48, 80, drift) * (1 - (1 - p) ** 2));
      py = y + (grade === 0 ? mix(60, 92, phase) * p * p : 10 * (phase - .5) * p);
      width = mix(2, grade === 0 ? 3.5 : 3, size);
      alpha = mix(.55, .94, opacity) * (1 - p) ** 1.4;
    } else {
      const duration = grade === 2 ? .320 : .350;
      const lag = i === 0 ? 0 : i * (grade === 2 ? .005 : .0016);
      if (elapsed < lag) continue;
      const p = clamp((elapsed - lag) / duration);
      if (p === 1) continue;
      const q = ease(p, grade === 2 ? .22 : .16, grade === 2 ? .36 : .30);
      const arc = (x <= target.x ? -1 : 1) * 38 * 4 * q * (1 - q);
      const spiral = phase * tau + q * 15;
      const flare = Math.sin(Math.PI * q) * (1 - q) * (i ? mix(14, 68, drift) : 0);
      px = mix(x, target.x, q) + (grade === 2 ? arc : Math.cos(spiral) * flare);
      py = mix(y, target.y, q) + (grade === 2 ? 0 : Math.sin(spiral) * flare * .6);
      width = i === 0 ? (grade === 2 ? 6 : 7) : mix(1.5, 3.5, size);
      alpha = (i === 0 ? .96 : mix(.26, .65, opacity)) * (1 - smooth(clamp((p - .84) / .16)));
    }
    writePoint(s.points, s.count++, px, py, width, alpha);
  }
}

export function mountCosmos(container, { reduced = false } = {}) {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const media = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const scene = doc.createElement('div');
  scene.className = 'cosmos';
  scene.innerHTML = fallback;
  container.append(scene);
  const review = container.closest?.('#review') || container;
  const seeds = Array.from({ length: 24 }, () => [
    Math.random(), Math.random() * 2 - 1, Math.random(), Math.random(), Math.random(), Math.random(),
  ]);
  const s = { points: new Float32Array(48 * 4), bounce: new Float32Array(3) };
  let requestedReduced = !!reduced;
  let staticMotion = requestedReduced || !!media?.matches || doc.documentElement.hasAttribute('data-reduce-motion');
  let tier = 2;
  let canvas, gl, renderer, frame, hideTimer, lossTimer;
  let width, height, left, top, dpr;
  let destroyed = false, blurred = false, manualPause = false;
  let lastTime, time = 0, turn = 34 * Math.PI / 180, slowFrames = 0;
  let revealed = false, reveal = 0, revealStart = 0, revealFrom = 0;
  let hover = -1, hoverStart = 0, hoverFrom = [...ice], bounce = [...ice];
  let pointerX = 0, pointerY = 0, shiftX = 0, shiftY = 0;
  let unveil, event;
  scene.toggleAttribute('data-reduced', staticMotion);

  function syncTier() {
    scene.dataset.tier = String(tier);
    scene.toggleAttribute('data-static', tier === 0);
    scene.toggleAttribute('data-webgl', !!renderer);
  }

  function stopLoop() {
    if (frame != null) win.cancelAnimationFrame(frame);
    frame = undefined;
    lastTime = undefined;
    slowFrames = 0;
  }

  function release() {
    win.clearTimeout(lossTimer);
    lossTimer = undefined;
    renderer?.dispose();
    const old = canvas;
    canvas = undefined;
    old?.remove();
    if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
    gl = renderer = undefined;
    syncTier();
  }

  function degrade() {
    stopLoop();
    release();
    tier--;
    if (tier) openContext();
    syncTier();
  }

  function openContext() {
    if (destroyed || !tier || doc.hidden || canvas) return;
    const next = doc.createElement('canvas');
    next.className = 'cosmos-gl';
    try {
      gl = next.getContext('webgl2', { alpha: false, antialias: tier === 2, powerPreference: 'default', preserveDrawingBuffer: false });
      if (!gl) throw new Error('WebGL2 unavailable');
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      if (tier === 2 && info && win.navigator?.hardwareConcurrency <= 4 &&
          /SwiftShader|llvmpipe|Microsoft Basic Render/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))) {
        release();
        tier = 1;
        openContext();
        return;
      }
      canvas = next;
      renderer = createRenderer(gl);
      scene.append(canvas);
      next.addEventListener('webglcontextlost', e => {
        if (canvas !== next) return;
        e.preventDefault();
        stopLoop();
        renderer = undefined;
        syncTier();
        lossTimer = win.setTimeout(() => {
          if (canvas !== next || renderer) return;
          tier = 0;
          release();
        }, 2000);
      });
      next.addEventListener('webglcontextrestored', () => {
        if (canvas !== next || destroyed) return;
        win.clearTimeout(lossTimer);
        lossTimer = undefined;
        try {
          renderer = createRenderer(gl);
          syncTier();
          resize();
          draw();
          resume();
        } catch {
          tier = 0;
          release();
        }
      });
      resize();
      syncTier();
    } catch {
      tier = 0;
      release();
    }
  }

  function resize() {
    const rect = container.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    left = rect.left;
    top = rect.top;
    dpr = tier === 2 ? Math.min(1.5, win.devicePixelRatio || 1) : 1;
    if (!renderer) return;
    const w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    gl.viewport(0, 0, w, h);
  }

  function pose(value) {
    const large = clamp((height - 800) / 280);
    const diameter = mix(mix(104, 132, large), mix(76, 102, large), value);
    return {
      y: height * (mix(.30, .33, large) - .16 * value),
      diameter,
      float: mix(4, 5, large) * (1 - .5 * value),
    };
  }

  function draw() {
    if (!renderer || doc.hidden) return;
    const still = staticMotion;
    const p = pose(reveal);
    const age = event ? time - event.start : 0;
    const grade = event?.grade ?? -1;
    const hit = grade === 2 ? .375 : .405;
    const lighten = grade >= 2 ? Math.max(0, 1 - (age - hit) / (grade === 2 ? .20 : .15)) : 0;
    const strike = grade >= 2 && age >= hit ? lighten : 0;
    const unveiling = unveil == null ? 1 : clamp((time - unveil) / .38);
    const red = grade === 0 ? Math.sin(Math.PI * clamp(age / .36)) ** 1.15 : 0;
    const rippleAge = grade < 2 ? age - .055 : age - hit;
    const ripple = rippleAge >= 0 && event ? clamp(rippleAge / (grade < 2 ? .3 : .16)) : 1;
    Object.assign(s, {
      width, height, dpr, tier, reveal, time: still ? 0 : time,
      x: width / 2, y: p.y + (still ? 0 : Math.sin(time * tau / 6.8) * p.float),
      scale: p.diameter / height * 2 * 6.2 * Math.tan(Math.PI * 14 / 180) / 1.62,
      tilt: .419 + (still ? 0 : .061 * Math.sin(time * tau / 17) + shiftY * .0105),
      turn: still ? 34 * Math.PI / 180 : turn + shiftX * .0105 + (unveil == null ? 0 : ease(unveiling) * 32 * Math.PI / 180),
      shiftX: still ? 0 : shiftX, shiftY: still ? 0 : shiftY,
      flash: grade === 3 ? strike : 0, key: 1.15 - .29 * red + (grade === 3 ? .33 * strike : 0),
      kick: grade === 2 ? .35 * strike : 0,
      revealGlow: .14 * Math.sin(Math.PI * unveiling),
      ripple: mix(2.05, grade >= 2 ? 3.9 : 3.0, ease(ripple)),
      rippleAlpha: (grade >= 2 ? .28 : .14) * (1 - ripple),
      color: grade >= 0 ? gradeColors[grade] : ice,
      dustCount: !still && tier === 2 ? 24 : 0,
    });
    s.bounce.set(still ? ice : bounce);
    s.count = s.dustCount;
    if (s.dustCount) dust(s, time, seeds);
    if (!still && event) {
      // The luminous trails meet the cube even while it is descending to the next word.
      gradeParticles(s, event, age, { x: s.x, y: s.y + p.diameter * .33 }, seeds);
    }
    renderer.draw(s);
  }

  function tick(now) {
    frame = undefined;
    if (!canAnimate()) return;
    const millis = lastTime == null ? 0 : now - lastTime;
    lastTime = now;
    slowFrames = millis > 28.5 ? slowFrames + 1 : 0;
    if (slowFrames >= 15) {
      degrade();
      if (!renderer) return;
    }
    const dt = Math.min(millis / 1000, .05);
    time += dt;
    const gradeAge = event ? time - event.start : 0;
    if (event && gradeAge > feedbackEnds[event.grade]) event = undefined;
    turn += .22 * dt * (event?.grade === 0 ? 1 - .60 * Math.sin(Math.PI * clamp(gradeAge / .36)) : 1);
    if (unveil != null && time - unveil >= .38) {
      turn += 32 * Math.PI / 180;
      unveil = undefined;
    }
    reveal = mix(revealFrom, Number(revealed), ease(clamp((time - revealStart) / .38)));
    const hoverColor = gradeColors[hover] || ice;
    const tint = smooth(clamp((time - hoverStart) / .14));
    for (let i = 0; i < 3; i++) bounce[i] = mix(hoverFrom[i], mix(ice[i], hoverColor[i], .18), tint);
    shiftX = mix(shiftX, pointerX, .06);
    shiftY = mix(shiftY, pointerY, .06);
    draw();
    resume();
  }

  function canAnimate() {
    return !!renderer && !destroyed && !doc.hidden && !staticMotion && !blurred && !manualPause;
  }
  function resume() {
    if (frame == null && canAnimate()) frame = win.requestAnimationFrame(tick);
  }
  function syncPause() {
    const paused = blurred || manualPause || doc.hidden;
    review.toggleAttribute('data-paused', paused);
    if (paused) stopLoop();
    else resume();
  }
  function onBlur() { blurred = true; pointerX = pointerY = 0; syncPause(); }
  function onFocus() { blurred = false; syncPause(); }
  function onVisibility() {
    win.clearTimeout(hideTimer);
    hideTimer = undefined;
    if (doc.hidden) {
      hideTimer = win.setTimeout(() => { if (doc.hidden && !destroyed) release(); }, 15000);
    } else {
      // A focus event can precede visibilitychange when returning to the tab.
      blurred = typeof doc.hasFocus === 'function' ? !doc.hasFocus() : false;
      if (!canvas) { openContext(); draw(); }
    }
    syncPause();
  }
  function onResize() { resize(); draw(); }
  function onPointer(e) {
    pointerX = clamp((e.clientX - left) / width * 2 - 1, -1, 1) * 10;
    pointerY = clamp((e.clientY - top) / height * 2 - 1, -1, 1) * 10;
  }
  function onLeave() { pointerX = pointerY = 0; }
  function syncReduced() {
    const next = requestedReduced || !!media?.matches || doc.documentElement.hasAttribute('data-reduce-motion');
    if (next === staticMotion) return;
    staticMotion = next;
    scene.toggleAttribute('data-reduced', staticMotion);
    if (next) {
      stopLoop();
      event = unveil = undefined;
      reveal = revealFrom = Number(revealed);
      draw();
    } else resume();
  }

  win.addEventListener('blur', onBlur);
  win.addEventListener('focus', onFocus);
  win.addEventListener('resize', onResize);
  win.addEventListener('pointermove', onPointer);
  doc.documentElement.addEventListener('pointerleave', onLeave);
  doc.addEventListener('visibilitychange', onVisibility);
  media?.addEventListener('change', syncReduced);
  openContext();
  if (!renderer) resize();
  draw();
  if (doc.hidden) onVisibility();
  else resume();

  return {
    setPaused(value) {
      if (destroyed) return;
      manualPause = !!value;
      syncPause();
    },
    setReduced(value) {
      if (destroyed) return;
      requestedReduced = !!value;
      syncReduced();
    },
    setRevealed(value) {
      if (destroyed || revealed === !!value) return;
      revealed = !!value;
      scene.classList.toggle('is-revealed', revealed);
      revealFrom = reveal;
      revealStart = time;
      if (staticMotion || !tier) {
        reveal = revealFrom = Number(revealed);
        draw();
      }
    },
    hoverGrade(g) {
      if (destroyed || !Number.isInteger(g) || g < -1 || g > 3 || g === hover) return;
      hover = g;
      hoverStart = time;
      hoverFrom = [...bounce];
    },
    pulse(kind, originPx) {
      const grade = gradeKinds.indexOf(kind);
      if (destroyed || (grade < 0 && kind !== 'reveal')) return false;
      if (staticMotion || !renderer) return true;
      if (kind === 'reveal') {
        if (unveil != null) turn += ease(clamp((time - unveil) / .38)) * 32 * Math.PI / 180;
        unveil = time;
      } else {
        event = { grade, start: time,
          x: Number.isFinite(originPx?.x) ? originPx.x - left : width / 2,
          y: Number.isFinite(originPx?.y) ? originPx.y - top : height * .85 };
      }
      return true;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      win.clearTimeout(hideTimer);
      win.removeEventListener('blur', onBlur);
      win.removeEventListener('focus', onFocus);
      win.removeEventListener('resize', onResize);
      win.removeEventListener('pointermove', onPointer);
      doc.documentElement.removeEventListener('pointerleave', onLeave);
      doc.removeEventListener('visibilitychange', onVisibility);
      media?.removeEventListener('change', syncReduced);
      review.toggleAttribute('data-paused', false);
      release();
      scene.remove();
    },
  };
}
