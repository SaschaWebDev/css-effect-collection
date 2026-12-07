/**
 * Chromatic aberration on scroll: a WebGL overlay that mirrors DOM elements.
 *
 * Every element marked `data-gl="image|title|price|heading|meta"` stays in the DOM
 * (layout, links, hover, a11y) but is painted invisible. A textured plane is drawn
 * in its place in a fixed, click-through WebGL canvas. The planes' shaders bend
 * them and pull the R and B channels apart in proportion to the scroll velocity.
 *
 * Port of the technique used on shutabug.com's list view (three.js / R3F there,
 * framework-free here).
 */
import * as THREE from 'three';

type Kind = 'image' | 'title' | 'price' | 'heading' | 'meta';

interface Item {
  el: HTMLElement;
  kind: Kind;
  /** the row the element belongs to: rows reveal and hover together */
  row: HTMLElement;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  texture: THREE.Texture | null;
  loading: boolean;
  /** document-space rect */
  top: number;
  left: number;
  w: number;
  h: number;
  /** vertical padding (px) around text, so the descenders and the shear have room */
  pad: number;
  hover: number;
}

/** Tunables, exposed so the demo panel can play with them. */
export const config = {
  /** multiplies the uniform the shaders see */
  strength: 1,
  /** px/s that counts as "full speed" (velocity 1) */
  maxSpeed: 2000,
  /** smoothing per second while speeding up / slowing down */
  rise: 14,
  fall: 4,
};

/** reveal timing per kind: delay after the row's turn and duration, in seconds */
const TIMING: Record<Kind, { after: number; takes: number }> = {
  heading: { after: 0, takes: 0.75 },
  image: { after: 0, takes: 0.9 },
  title: { after: 0.08, takes: 0.65 },
  price: { after: 0.15, takes: 0.6 },
  meta: { after: 0.2, takes: 0.6 },
};

const ROW_STAGGER = 0.13;

// ───────────────────────────────── shaders ─────────────────────────────────

const COMMON = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float outExpo(float t) { return t >= 1.0 ? 1.0 : 1.0 - pow(2.0, -10.0 * t); }
`;

const IMAGE_VERT = /* glsl */ `
  uniform float uVelocity;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position;
    // the scroll's speed bows the picture along its width
    p.y += sin(uv.x * 3.14159265) * uVelocity * 0.09;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const IMAGE_FRAG = /* glsl */ `
  uniform sampler2D uTex;
  uniform float uProgress;
  uniform float uHover;
  uniform float uVelocity;
  uniform float uReady;
  uniform float uTime;
  uniform float uParallax;
  uniform vec2 uSize;
  uniform vec2 uImage;
  varying vec2 vUv;
  ${COMMON}
  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    float e = outExpo(p);

    // uncovered upwards, along an edge that drifts as it climbs
    float edge = p * 1.4 - 0.2;
    float n = (noise(vUv * vec2(5.0, 3.0) + vec2(0.0, uTime * 0.35)) - 0.5) * 0.24;
    float shown = smoothstep(0.0, 0.12, edge + n - vUv.y);

    // cover-fit the picture into its box, settling out of a close zoom
    float rs = uSize.x / uSize.y;
    float ri = uImage.x / max(uImage.y, 1.0);
    vec2 fit = rs < ri ? vec2(rs / ri, 1.0) : vec2(1.0, ri / rs);
    float zoom = mix(1.4, 1.1, e) + uHover * 0.08;
    vec2 uv = (vUv - 0.5) * fit / zoom + 0.5;
    uv.y += uParallax * 0.03;

    // ★ the effect: sample R above, B below, G in place
    float split = uVelocity * 0.028 + uHover * 0.0025;
    vec3 c = vec3(
      texture2D(uTex, uv + vec2(0.0, split)).r,
      texture2D(uTex, uv).g,
      texture2D(uTex, uv - vec2(0.0, split)).b
    );
    gl_FragColor = vec4(c, shown * uReady);
    #include <colorspace_fragment>
  }
`;

const TEXT_VERT = /* glsl */ `
  uniform float uVelocity;
  uniform float uHover;
  uniform vec2 uSize;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position;
    // the scroll leans the line (a shear), the pointer steps it 10px along
    p.x += p.y * uVelocity * 0.3 * (uSize.y / uSize.x);
    p.x += uHover * 10.0 / uSize.x;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const TEXT_FRAG = /* glsl */ `
  uniform sampler2D uTex;
  uniform float uProgress;
  uniform float uVelocity;
  uniform float uReady;
  uniform vec2 uSize;
  varying vec2 vUv;
  ${COMMON}
  void main() {
    float e = outExpo(clamp(uProgress, 0.0, 1.0));

    // the words rise out from under their line
    vec2 uv = vUv;
    uv.y += (1.0 - e) * 1.05;
    if (uv.y > 1.0) discard;

    // ★ the effect: horizontal split, ~4px at full speed
    float split = uVelocity * 4.0 / uSize.x;
    vec4 a = texture2D(uTex, uv + vec2(split, 0.0));
    vec4 b = texture2D(uTex, uv);
    vec4 d = texture2D(uTex, uv - vec2(split, 0.0));
    vec4 c = vec4(a.r, b.g, d.b, max(max(a.a, b.a), d.a));
    c.a *= uReady * smoothstep(0.0, 0.3, e);
    gl_FragColor = c;
    #include <colorspace_fragment>
  }
`;

// ───────────────────────────── text → texture ──────────────────────────────

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const isMedia = (k: Kind) => k === 'image';

function canvasTexture(canvas: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return t;
}

/** Draws the element's text into a canvas with the element's own computed font. */
function rasterizeText(item: Item, canvas: HTMLCanvasElement) {
  const cs = getComputedStyle(item.el);
  const root = getComputedStyle(document.documentElement);
  const color = root.getPropertyValue(item.kind === 'meta' ? '--dim' : '--ink').trim() || '#fff';
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, item.w);
  const h = Math.max(1, item.h + item.pad * 2);
  canvas.width = Math.ceil(w * dpr);
  canvas.height = Math.ceil(h * dpr);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  if ('letterSpacing' in ctx && cs.letterSpacing !== 'normal') {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = cs.letterSpacing;
  }
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';

  let text = (item.el.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (cs.textTransform === 'uppercase') text = text.toUpperCase();
  // small tolerance: canvas and DOM round sub-pixel widths differently
  const fits = (s: string) => ctx.measureText(s).width <= w + 2;

  // wrap like the DOM does (one line when nowrap), ellipsize the last line
  const maxLines = cs.whiteSpace === 'nowrap' || cs.whiteSpace === 'pre' ? 1 : 99;
  const lines: string[] = [];
  if (maxLines === 1) lines.push(text);
  else {
    let line = '';
    for (const word of text.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (!line || fits(next)) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
  }
  let last = lines[lines.length - 1] ?? '';
  if (!fits(last)) {
    while (last.length > 1 && !fits(`${last}…`)) last = last.slice(0, -1);
    last = `${last.trimEnd()}…`;
  }
  lines[lines.length - 1] = last;

  const size = parseFloat(cs.fontSize) || 16;
  const lh = parseFloat(cs.lineHeight) || size * 1.2;
  const y0 = item.pad + item.h / 2 - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => ctx.fillText(l, 0, y0 + i * lh));
}

/** Re-draws a text texture (after resize / font load), reallocating if the size changed. */
function refreshText(item: Item) {
  const tex = item.texture;
  if (!(tex instanceof THREE.CanvasTexture)) return;
  const canvas = tex.image as HTMLCanvasElement;
  const before = [canvas.width, canvas.height];
  rasterizeText(item, canvas);
  if (canvas.width === before[0] && canvas.height === before[1]) {
    tex.needsUpdate = true;
    return;
  }
  const next = canvasTexture(canvas);
  item.mesh.material.uniforms.uTex.value = next;
  item.texture = next;
  tex.dispose();
}

// ───────────────────────────────── setup ───────────────────────────────────

export interface Handle {
  /** smoothed velocity, -1…1, for readouts */
  readonly velocity: number;
  destroy(): void;
}

export function mountChromaticScroll(list: HTMLElement): Handle | null {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  } catch {
    return null; // no WebGL: the plain DOM list stays visible
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.className = 'gl-overlay';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);

  const scene = new THREE.Scene();
  // orthographic camera in CSS pixels, origin at the viewport centre
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
  camera.position.z = 100;

  const geometry = new THREE.PlaneGeometry(1, 1, 24, 10);
  const items: Item[] = [];

  for (const el of Array.from(list.querySelectorAll<HTMLElement>('[data-gl]'))) {
    const kind = el.dataset.gl as Kind;
    if (!(kind in TIMING)) continue;
    const media = isMedia(kind);
    const material = new THREE.ShaderMaterial({
      vertexShader: media ? IMAGE_VERT : TEXT_VERT,
      fragmentShader: media ? IMAGE_FRAG : TEXT_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTex: { value: null },
        uProgress: { value: 0 },
        uHover: { value: 0 },
        uVelocity: { value: 0 },
        uReady: { value: 0 },
        uTime: { value: 0 },
        uParallax: { value: 0 },
        uSize: { value: new THREE.Vector2(1, 1) },
        uImage: { value: new THREE.Vector2(1, 1) },
      },
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    items.push({
      el,
      kind,
      row: el.closest<HTMLElement>('[data-reveal]') ?? el,
      mesh,
      texture: null,
      loading: false,
      top: 0,
      left: 0,
      w: 0,
      h: 0,
      pad: 0,
      hover: 0,
    });
  }

  let vw = 0;
  let vh = 0;
  const resize = () => {
    vw = document.documentElement.clientWidth;
    vh = window.innerHeight;
    renderer.setSize(vw, vh, false);
    camera.left = -vw / 2;
    camera.right = vw / 2;
    camera.top = vh / 2;
    camera.bottom = -vh / 2;
    camera.updateProjectionMatrix();
  };

  const measure = () => {
    const sy = window.scrollY;
    for (const it of items) {
      const r = it.el.getBoundingClientRect();
      it.top = r.top + sy;
      it.left = r.left;
      it.w = r.width;
      it.h = r.height;
      it.pad = isMedia(it.kind) ? 0 : Math.ceil(0.35 * parseFloat(getComputedStyle(it.el).fontSize));
    }
  };

  resize();
  measure();

  let fontsReady = false;
  document.fonts.ready.then(() => {
    fontsReady = true;
    measure();
    items.forEach(refreshText);
  });

  const ro = new ResizeObserver(() => {
    resize();
    measure();
    items.forEach(refreshText);
  });
  ro.observe(list);
  window.addEventListener('resize', resize);

  // hover: whichever row the pointer is over
  let hoverRow: HTMLElement | null = null;
  const onOver = (e: PointerEvent) => {
    hoverRow = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-reveal]') ?? null;
  };
  const onLeave = () => (hoverRow = null);
  list.addEventListener('pointerover', onOver);
  list.addEventListener('pointerleave', onLeave);

  const imageLoader = new THREE.TextureLoader();
  const load = (it: Item) => {
    it.loading = true;
    const u = it.mesh.material.uniforms;
    if (it.kind === 'image') {
      const src = it.el.dataset.src;
      if (!src) return;
      imageLoader.load(src, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        const img = tex.image as HTMLImageElement;
        u.uImage.value.set(img.width, img.height);
        u.uTex.value = tex;
        it.texture = tex;
      });
      return;
    }
    const c = document.createElement('canvas');
    rasterizeText(it, c);
    const tex = canvasTexture(c);
    u.uTex.value = tex;
    it.texture = tex;
  };

  // ─── per-frame state ───
  const trail: { at: number; top: number }[] = [];
  let velocity = 0;
  const rowStart = new Map<HTMLElement, number>(); // row → time its reveal starts
  const rowSeen = new Map<HTMLElement, number>(); // row → first time it was on screen
  let lastStart = -Infinity;
  const t0 = performance.now();
  let last = t0;
  let raf = 0;

  const frame = () => {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const time = (now - t0) / 1000;
    const sy = window.scrollY;

    // ── 1. scroll velocity: px/s over the last ~100ms, normalised to -1…1 ──
    trail.push({ at: now, top: sy });
    while (trail.length > 2 && now - trail[0].at > 100) trail.shift();
    const span = Math.max(now - trail[0].at, 16);
    const pxPerSec = ((sy - trail[0].top) / span) * 1000;
    const target = reduced.matches ? 0 : Math.max(-1, Math.min(1, pxPerSec / config.maxSpeed));
    // ── 2. asymmetric smoothing: snaps on fast, eases off slowly ──
    const rate = Math.abs(target) > Math.abs(velocity) ? config.rise : config.fall;
    velocity = lerp(velocity, target, Math.min(1, dt * rate));
    const v = velocity * config.strength;

    // ── 3. stagger the reveal of rows as they come on screen, top first ──
    const onScreen = new Map<HTMLElement, { at: number; ready: boolean }>();
    for (const it of items) {
      if (rowStart.has(it.row)) continue;
      const y = it.top - sy;
      const visible = y < vh * 0.94 && y + it.h > 0;
      const prev = onScreen.get(it.row);
      if (visible || prev)
        onScreen.set(it.row, {
          at: Math.min(prev?.at ?? y, y),
          ready: (prev?.ready ?? true) && !!it.texture,
        });
    }
    for (const [row, { ready }] of [...onScreen].sort((a, b) => a[1].at - b[1].at)) {
      if (!rowSeen.has(row)) rowSeen.set(row, time);
      // wait for textures, but never more than 1.2s
      const waiting = time - (rowSeen.get(row) ?? time) < 1.2;
      if (!ready && waiting) break;
      const start = Math.max(time + 0.02, lastStart + ROW_STAGGER);
      lastStart = start;
      rowStart.set(row, start);
    }

    // ── 4. place every plane over its element and feed the shaders ──
    for (const it of items) {
      const y = it.top - sy;
      if (!it.loading && y + it.h > -vh && y < vh * 2 && (fontsReady || isMedia(it.kind))) load(it);

      const { mesh } = it;
      mesh.visible = !!it.texture && y + it.h + it.pad > -40 && y - it.pad < vh + 40;
      if (!mesh.visible) continue;

      const h = it.h + it.pad * 2;
      mesh.position.set(it.left + it.w / 2 - vw / 2, vh / 2 - (y + it.h / 2), 0);
      mesh.scale.set(it.w, h, 1);

      const u = mesh.material.uniforms;
      u.uSize.value.set(it.w, h);
      const start = rowStart.get(it.row);
      const { after, takes } = TIMING[it.kind];
      u.uProgress.value = reduced.matches
        ? 1
        : start === undefined
          ? 0
          : Math.max(0, Math.min(1, (time - start - after) / takes));
      u.uReady.value = lerp(u.uReady.value, it.texture ? 1 : 0, 0.18);
      it.hover = lerp(it.hover, hoverRow === it.row && !reduced.matches ? 1 : 0, 0.1);
      u.uHover.value = it.kind === 'meta' ? 0 : it.hover;
      u.uVelocity.value = v;
      u.uTime.value = time;
      u.uParallax.value = reduced.matches ? 0 : ((y + it.h / 2) / vh - 0.5) * 2;
    }

    renderer.render(scene, camera);
  };

  // only hide the DOM copies once the overlay is actually running
  document.documentElement.dataset.motion = '';
  raf = requestAnimationFrame(frame);

  return {
    get velocity() {
      return velocity;
    },
    destroy() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', resize);
      list.removeEventListener('pointerover', onOver);
      list.removeEventListener('pointerleave', onLeave);
      for (const it of items) {
        it.mesh.material.dispose();
        it.texture?.dispose();
      }
      geometry.dispose();
      renderer.dispose();
      canvas.remove();
      delete document.documentElement.dataset.motion;
    },
  };
}
