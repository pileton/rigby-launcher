import { drawDom } from './dom-snapshot'
import { clamp, getGlassEngine, surfaceColorOf } from './engine'
import { GATHER, leanPage, warmLean, type PageLean } from './glass-gather'
import { COVER_ZONE, defaultStyle, duration, lightStyle, makeParticles, newFront, particleAt, rimLumps, waveFront, type Palette, type Rect, type RGB, type WaveStyle, type WaveType } from './glass-wave-model'
import { WaveRenderer, type DotBuffer } from './glass-wave-renderer'

export type SweepFrom = 'top' | 'bottom' | 'left' | 'right' | 'center'
const FROM: SweepFrom[] = ['top', 'bottom', 'left', 'right', 'center']
export type SweepLook = 'wave' | 'band'
export type SweepWave = Partial<Omit<WaveStyle, 'type' | 'palette' | 'cornerRadius'>>

export const SWEEP = {
  look: 'wave' as SweepLook,
  wave: {} as SweepWave,
  letGo: 240,
  from: 'top' as SweepFrom,
  colors: null as readonly string[] | null,
  edge: 0,
  tones: 1,
  soft: 0,
  dusk: 0,
  wake: 600,
  line: 30,
  dots: 0.5,
  linger: 0.5,
  drag: 0.2,
  dragCurve: 3,
  dragHaze: 1,
  warm: 3000,
  gather: 1500,
  hold: 1.35,
  strike: 1.8,
  sink: 0,
  beat: 0,
  snap: 700,
  ripple: 1,
  rippleRun: 900,
  release: 1200,
  run: 1700,
  ramp: 140,
  peek: 0.08,
  tight: 15,
  curve: 0.4,
  alpha: 1.1,
  brightness: 1.8,
  dim: 1.8,
  swell: 0.3,
  palette: {
    a: [0.3868, 0.4775, 0.9051],
    b: [0.3987, 0.2431, 0.0931],
    c: [0.5, 0.5, 0.5],
    d: [0.4333, 0.0268, 0.7671],
  },
}

export const SWEEP_CSS = `
html[data-sweep] { view-transition-name: root !important; }
html[data-sweep] [data-sweep-unnamed] { view-transition-name: none !important; }
html[data-sweep] [data-glass-gather] { view-transition-name: sweep-lean !important; }
html[data-sweep] [data-sweep-band] { view-transition-name: sweep-band !important; }
html[data-sweep] [data-sweep-kept] { view-transition-name: sweep-keep !important; }
@keyframes sweep-hold { from { opacity: 1; } to { opacity: 1; } }
html[data-sweep]::view-transition { pointer-events: none; }
html[data-sweep]::view-transition-group(*) { animation: sweep-hold 86400s linear both; }
html[data-sweep]::view-transition-image-pair(*) { isolation: auto; }
html[data-sweep]::view-transition-old(*),
html[data-sweep]::view-transition-new(*) { animation: none; mix-blend-mode: normal; opacity: 1; }
html[data-sweep]::view-transition-old(root) { z-index: 2; }
html[data-sweep]::view-transition-new(root) { z-index: 1; }
html[data-sweep]::view-transition-group(sweep-lean) { z-index: 2147483645; }
html[data-sweep]::view-transition-group(sweep-band) { z-index: 2147483646; }
html[data-sweep]::view-transition-group(sweep-keep) { z-index: 2147483647; }
html[data-sweep]::view-transition-old(sweep-lean),
html[data-sweep]::view-transition-old(sweep-band),
html[data-sweep]::view-transition-old(sweep-keep) { display: none; }
html[data-sweep]::view-transition-old(sweep-keep):only-child { display: block; }
`

const FREEZE = 200
const INPUT = ['pointerdown', 'wheel', 'keydown'] as const

const VERTEX = `
attribute vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`

const FRAGMENT = `
precision mediump float;
uniform vec2  uRes;
uniform float uTime;
uniform float uProgress;
uniform float uAlpha;
uniform float uTight;
uniform vec2  uTravel;
uniform float uFrom;
uniform vec2  uOrigin;
uniform float uEdge;
uniform float uWake;
uniform float uLine;
uniform float uDots;
uniform float uDpr;
uniform float uLinger;
uniform vec4  uUnder;
uniform float uUnderR;
uniform float uUnderA;
uniform float uDusk;
uniform float uTones;
uniform float uStops;
uniform vec3  uC0;
uniform vec3  uC1;
uniform vec3  uC2;
uniform vec3  uC3;
uniform float uHue;
uniform float uBrightness;
uniform float uSwell;
uniform float uCurve;
uniform float uCenter;
uniform vec3  uPalA;
uniform vec3  uPalB;
uniform vec3  uPalC;
uniform vec3  uPalD;

#define PI 3.14159265359

vec3 pal(float t) {
  if (uStops < 0.5) return uPalA + uPalB * cos(2.0 * PI * (uPalC * t + uPalD));
  float f = fract(t) * 4.0;
  float k = smoothstep(0.0, 1.0, fract(f));
  if (f < 1.0) return mix(uC0, uC1, k);
  if (f < 2.0) return mix(uC1, uC2, k);
  if (f < 3.0) return mix(uC2, uC3, k);
  return mix(uC3, uC0, k);
}

vec4 dusked(vec4 c) {
  if (uDusk <= 0.0) return c;
  vec2 at = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float near = exp(-distance(at, uOrigin) / (0.45 * min(uRes.x, uRes.y)));
  return vec4(c.rgb, c.a + (1.0 - c.a) * uDusk * (1.0 - near));
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 s = vec2(uv.x, 1.0 - uv.y);
  float clear = 1.0;
  if (uUnder.z > 0.0) {
    vec2 q = abs(s * uRes - uUnder.xy) - uUnder.zw + uUnderR;
    float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uUnderR;
    clear = mix(1.0, smoothstep(-0.5 * uDpr, 0.5 * uDpr, edge), uUnderA);
  }
  float pos = uTravel.x + uProgress * (uTravel.y - uTravel.x);
  float cross = s.x;
  float unit = uRes.y;
  float d;
  if (uFrom > 3.5) {
    d = distance(s * uRes, uOrigin) / uRes.y - pos;
  } else {
    bool sideways = uFrom > 1.5;
    float axis = sideways ? s.x : s.y;
    if (sideways) cross = s.y;
    if (mod(uFrom, 2.0) > 0.5) axis = 1.0 - axis;
    float shape = sideways ? uRes.x / uRes.y : uRes.y / uRes.x;
    if (sideways) unit = uRes.x;

    float c = (cross - uCenter) / 0.5;
    float cc = clamp(c, -1.0, 1.0);
    d = axis - pos + uCurve * cc * cc;
    float bend = 2.0 * uCurve * cc / 0.5 * (1.0 - smoothstep(1.0, 1.5, abs(c))) * shape;
    d /= sqrt(1.0 + bend * bend);
  }
  if (uWake > 0.5 && uStops > 0.5) {
    float far = d * unit;
    vec2 at = s * uRes;
    float turn = uFrom > 3.5 ? atan(at.y - uOrigin.y, at.x - uOrigin.x) / (2.0 * PI) : cross;
    float uneven = 1.0 + uTones * (sin(turn * 2.0 * PI * 3.0 + uTime * 0.6) * 0.18 + sin(turn * 2.0 * PI * 7.0 - uTime * 0.4) * 0.08);
    float b = max(-far, 0.0) / (uWake * uneven);
    float a = max(far, 0.0) / (uWake * 0.3);
    vec3 wakeCol = b < 0.07 ? mix(uC3, uC2, b / 0.07) : b < 0.22 ? mix(uC2, uC1, (b - 0.07) / 0.15) : mix(uC1, uC0, clamp((b - 0.22) / 0.4, 0.0, 1.0));
    float wakeA = step(far, 0.0) * min(0.9 * exp(-b * 4.5) + 0.35 * (1.0 - smoothstep(0.35, 1.0, b)), 1.0);
    float hazeA = step(0.0, far) * 0.45 * exp(-a * a * 1.6);
    vec3 rgb = uC0 * 0.45 * hazeA + wakeCol * wakeA;
    float alpha = hazeA + wakeA;

    vec2 cell = floor(at / (16.0 * uDpr));
    float h = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
    vec2 spot = (cell + 0.2 + 0.6 * vec2(fract(h * 17.0), fract(h * 71.0))) * 16.0 * uDpr;
    float speck = step(1.0 - uDots * 0.35, h) * (1.0 - smoothstep(0.5 * uDpr, 1.5 * uDpr, distance(at, spot)));
    speck *= (0.5 + 0.5 * sin(uTime * 3.0 + h * 40.0)) * step(far, 0.0) * (1.0 - smoothstep(0.1, 1.0, b));
    rgb = rgb * (1.0 - speck) + vec3(speck);
    alpha = alpha * (1.0 - speck) + speck;

    float behindIt = max(-d, 0.0);
    float inset = min(min(at.x, uRes.x - at.x), min(at.y, uRes.y - at.y)) / max(uEdge, 1.0);
    float age = clamp(behindIt / uLinger, 0.0, 1.0);
    vec3 rimCol = age < 0.12 ? mix(uC3, uC2, age / 0.12) : age < 0.4 ? mix(uC2, uC1, (age - 0.12) / 0.28) : mix(uC1, uC0, (age - 0.4) / 0.6);
    rimCol = mix(rimCol, uC0, clamp(inset * 0.6, 0.0, 1.0));
    float rimA = exp(-inset * inset) * smoothstep(0.0, 0.04, behindIt) * (1.0 - smoothstep(0.55, 1.0, age)) * step(0.5, uEdge);
    rgb = rgb * (1.0 - rimA) + rimCol * rimA;
    alpha = alpha * (1.0 - rimA) + rimA;

    float line = 0.85 * exp(-far * far / (uLine * uLine));
    rgb = rgb * (1.0 - line) + mix(uC3, vec3(1.0), 0.6) * line;
    alpha = alpha * (1.0 - line) + line;

    float k = min(uAlpha, 1.0);
    gl_FragColor = dusked(vec4(rgb * uBrightness * k, alpha * k) * clear);
    return;
  }

  float band = exp(-d * d * uTight);

  float slope = -2.0 * d * uTight * band;
  vec3 N = normalize(vec3(0.0, -slope * 0.18, 1.0));

  float behind = max(-d, 0.0);
  float trail = smoothstep(0.0, 0.08, behind) * (1.0 - smoothstep(0.12, 0.65, behind)) * 0.10;
  float halo = exp(-d * d * 2.5) * 0.05 * 4.0 * uProgress * (1.0 - uProgress);
  vec2 px = s * uRes;
  float inset = min(min(px.x, uRes.x - px.x), min(px.y, uRes.y - px.y)) / max(uEdge, 1.0);
  float rim = exp(-inset * inset) * smoothstep(0.0, 0.12, behind) * step(0.5, uEdge);
  float intensity = clamp(max(band, trail) + halo * (1.0 - band) + rim, 0.0, 1.0);

  float ripple = sin(cross * 12.0 + uv.y * 3.0 + uTime * 0.40) * 0.015;
  float t = N.y * 0.08 + uv.y * 0.90 + cross * 0.16 + ripple + uHue + uTime * 0.04;
  float along = uFrom > 3.5 ? atan(s.y * uRes.y - uOrigin.y, s.x * uRes.x - uOrigin.x) / (2.0 * PI) : cross;
  t += uTones * (d * 2.4 + sin(along * 2.0 * PI * 2.0 + uTime * 0.30) * 0.14 + sin(along * 2.0 * PI * 5.0 - uTime * 0.22) * 0.06);
  float near = mix(0.18, 0.05, clamp(uTones, 0.0, 1.0));
  vec3 col = (pal(t) * 0.50 + pal(t - near) * 0.25 + pal(t + near) * 0.25) * uBrightness;

  vec3 H = normalize(normalize(vec3(0.35, 0.55, 0.9)) + vec3(0.0, 0.0, 1.0));
  float fresnel = pow(1.0 - clamp(N.z, 0.0, 1.0), 3.0);
  float spec = pow(clamp(dot(N, H), 0.0, 1.0), 80.0);

  float entry = mix(0.2, 1.0, 4.0 * uProgress * (1.0 - uProgress));
  float bodyA = intensity * uAlpha * entry;
  float high = band * uAlpha * entry * uSwell;
  vec3 emit = (col * fresnel * 0.55 + vec3(spec) * 1.1) * high;
  gl_FragColor = dusked(vec4(col * bodyA + emit, min(bodyA + (fresnel * 0.4 + spec * 0.9) * high, 1.0)) * clear);
}`

type Band = {
  canvas: HTMLCanvasElement
  gl: WebGLRenderingContext
  at: Record<string, WebGLUniformLocation | null>
  hue: number
  born: number
}

let band: Band | null | undefined

function bandOf(): Band | null {
  if (band !== undefined) return band
  band = null
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, depth: false, stencil: false })
  if (!gl) return null
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    return shader
  }
  const vs = compile(gl.VERTEX_SHADER, VERTEX)
  const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT)
  const program = gl.createProgram()
  if (!vs || !fs || !program) return null
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[sweep] the band shader failed to compile', gl.getShaderInfoLog(fs))
    return null
  }
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const attr = gl.getAttribLocation(program, 'a')
  gl.enableVertexAttribArray(attr)
  gl.vertexAttribPointer(attr, 2, gl.FLOAT, false, 0, 0)
  const at: Band['at'] = {}
  for (const name of ['uRes', 'uTime', 'uProgress', 'uAlpha', 'uTight', 'uTravel', 'uHue', 'uBrightness', 'uSwell', 'uCurve', 'uCenter', 'uFrom', 'uOrigin', 'uEdge', 'uWake', 'uLine', 'uDots', 'uDpr', 'uLinger', 'uUnder', 'uUnderR', 'uUnderA', 'uDusk', 'uTones', 'uStops', 'uC0', 'uC1', 'uC2', 'uC3', 'uPalA', 'uPalB', 'uPalC', 'uPalD']) at[name] = gl.getUniformLocation(program, name)
  canvas.setAttribute('aria-hidden', 'true')
  canvas.setAttribute('data-glass-skip', '')
  canvas.setAttribute('data-sweep-band', '')
  canvas.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483000;pointer-events:none;margin:0'
  canvas.addEventListener('webglcontextlost', () => {
    canvas.remove()
    band = undefined
  })
  bringCss()
  band = { canvas, gl, at, hue: Math.random() * 0.4, born: performance.now() }
  return band
}

function bringCss() {
  if (document.querySelector('style[data-sweep-css]')) return
  const css = document.createElement('style')
  css.setAttribute('data-sweep-css', '')
  css.textContent = SWEEP_CSS
  document.head.appendChild(css)
}

function unname(marked: Set<Element>) {
  const walk = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT)
  let el = walk.nextNode() as Element | null
  while (el) {
    let shown = true
    if (!marked.has(el) && !el.hasAttribute('data-glass-gather') && !el.hasAttribute('data-sweep-band')) {
      const style = getComputedStyle(el)
      const name = style.getPropertyValue('view-transition-name')
      if (name && name !== 'none') {
        el.setAttribute('data-sweep-unnamed', '')
        marked.add(el)
      }
      shown = style.display !== 'none'
    }
    el = (shown ? walk.nextNode() : past(walk)) as Element | null
  }
}
function past(walk: TreeWalker) {
  do {
    if (walk.nextSibling()) return walk.currentNode
  } while (walk.parentNode())
  return null
}
function rename(marked: Set<Element>) {
  for (const el of marked) el.removeAttribute('data-sweep-unnamed')
  marked.clear()
}

type Wave = { canvas: HTMLCanvasElement; renderer: WaveRenderer; pictures: [HTMLCanvasElement, HTMLCanvasElement]; cut: [CSSStyleRule, CSSStyleRule] | null }
let wave: Wave | null | undefined

const PHONE = 393 * 852
const MOST = 9_000_000
const AT_ONCE: SweepWave = { anticipation: 0, pull: 0, inhale: 0, gatherGlow: 0, gatherDots: 0 }

function waveOf(): Wave | null {
  if (wave !== undefined) return wave
  wave = null
  const canvas = document.createElement('canvas')
  const renderer = new WaveRenderer(canvas, { alpha: true })
  if (!renderer.ok) return null
  canvas.setAttribute('aria-hidden', 'true')
  canvas.setAttribute('data-glass-skip', '')
  canvas.setAttribute('data-sweep-band', '')
  canvas.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483000;pointer-events:none;margin:0'
  const picture = () => {
    const made = document.createElement('canvas')
    made.setAttribute('aria-hidden', 'true')
    made.setAttribute('data-glass-skip', '')
    made.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none'
    return made
  }
  const made: Wave = { canvas, renderer, pictures: [picture(), picture()], cut: null }
  canvas.addEventListener('webglcontextlost', () => {
    canvas.remove()
    for (const p of made.pictures) p.remove()
    wave = undefined
  })
  bringCss()
  try {
    const css = document.createElement('style')
    css.setAttribute('data-sweep-cut', '')
    document.head.appendChild(css)
    const sheet = css.sheet
    if (sheet) {
      sheet.insertRule('html[data-sweep]::view-transition-old(root) {}', 0)
      sheet.insertRule('html[data-sweep]::view-transition-new(sweep-lean) {}', 1)
      made.cut = [sheet.cssRules[0] as CSSStyleRule, sheet.cssRules[1] as CSSStyleRule]
    }
  } catch {}
  wave = made
  return made
}

const rgb255 = (hex: string): RGB => {
  const [r, g, b] = rgb(hex)
  return [r * 255, g * 255, b * 255]
}
const blend = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

function paletteOf(colors: readonly string[] | null, pal: (typeof SWEEP)['palette']): Palette {
  if (colors) {
    const [deep, vivid, light, pale] = [0, 1, 2, 3].map((i) => rgb255(colors[i % colors.length]))
    return { colors: [vivid, light, deep, pale, vivid, blend(light, pale, 0.5), blend(vivid, deep, 0.5)], ahead: pale, behind: deep }
  }
  const at = (t: number): RGB => [0, 1, 2].map((i) => clamp(pal.a[i] + pal.b[i] * Math.cos(2 * Math.PI * (pal.c[i] * t + pal.d[i]))) * 255) as RGB
  return { colors: [0, 1, 2, 3, 4, 5, 6].map((i) => at(i / 7)), ahead: blend(at(0.2), [255, 255, 255], 0.45), behind: blend(at(0.7), [0, 0, 0], 0.3) }
}

let swatch: CanvasRenderingContext2D | null = null
function onLight(css: string): boolean {
  if (!swatch) {
    const made = document.createElement('canvas')
    made.width = made.height = 1
    swatch = made.getContext('2d', { willReadFrequently: true })
  }
  if (!swatch) return false
  swatch.clearRect(0, 0, 1, 1)
  swatch.fillStyle = css
  swatch.fillRect(0, 0, 1, 1)
  const [r, g, b] = swatch.getImageData(0, 0, 1, 1).data
  const lin = (x: number) => ((x /= 255) <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) > 0.3
}

type WaveTurn = Pick<SweepOptions, 'keep' | 'under' | 'span' | 'above' | 'work' | 'change'> & {
  point: { x: number; y: number }
  S: typeof SWEEP
  from: SweepFrom
  colors: readonly string[] | null
  taken: Pulled | null
  engine: NonNullable<ReturnType<typeof getGlassEngine>>
  w: Wave
}

function turnBehindWave({ point, keep, under, span, above, work, change, S, from, colors, taken, engine, w }: WaveTurn) {
  playing = true
  const pressed = keep instanceof HTMLElement ? keep : null
  const focused = pressed?.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null
  if (pressed) pressed.inert = true
  const giveBack = () => {
    if (!pressed || !pressed.inert) return
    pressed.inert = false
    if (focused?.isConnected && document.activeElement === document.body) focused.focus({ preventScroll: true })
  }
  const { canvas, renderer, pictures } = w
  const root = document.documentElement
  const W = innerWidth
  const H = innerHeight

  const held = taken?.lean.canvas.isConnected ? taken : null
  const plain = !held
  let lean: PageLean | null = held ? held.lean : plain ? null : leanAround(point, span, keep, above)
  const leanFrom = held?.gather ?? 0
  const hazeFrom = held?.haze ?? 0
  const sunk = sinking(keep, point, S.sink, leanFrom)
  const after = () => (S.beat > 0 ? wait(S.beat) : undefined)

  const ring = from === 'center'
  const type: WaveType = ring ? 'center' : from === 'left' || from === 'right' ? 'horizontal' : 'vertical'
  const flipX = from === 'right'
  const flipY = from === 'top'
  const k = clamp(Math.sqrt((W * H) / PHONE), 0.6, 2.2)
  const vw = W / k
  const vh = H / k
  const base = defaultStyle(type)
  const into = base as unknown as Record<string, number>
  for (const [key, v] of Object.entries({ ...(ring && !plain ? AT_ONCE : null), ...S.wave })) if (typeof v === 'number' && Number.isFinite(v)) into[key] = v
  base.palette = paletteOf(colors, S.palette)
  base.cornerRadius = 0
  base.hairlineWidth /= Math.sqrt(k)
  base.particleSize /= Math.sqrt(k)
  const light = onLight(surfaceColorOf(document.body))
  const style = light ? lightStyle(base) : base
  const total = duration(style)
  const particles = makeParticles(style)
  const dots: DotBuffer = { data: new Float32Array(particles.length * 3), count: 0 }
  const front = newFront()
  const spot = { x: 0, y: 0, a: 0 }

  const over = ring && under?.isConnected ? under.getBoundingClientRect() : null
  const px = flipX ? W - point.x : point.x
  const py = flipY ? H - point.y : point.y
  let css: Rect
  if (ring) css = over && over.width > 0 ? { x: over.left, y: over.top, w: over.width, h: over.height } : { x: px - 29 * k, y: py - 29 * k, w: 58 * k, h: 58 * k }
  else if (type === 'horizontal') {
    const long = H - 48 * k
    css = { x: -20 * k, y: (H - long) / 2, w: 40 * k, h: long }
  } else {
    const long = W - 48 * k
    css = { x: (W - long) / 2, y: H - 20 * k, w: long, h: 40 * k }
  }
  const src: Rect = { x: css.x / k, y: css.y / k, w: css.w / k, h: css.h / k }

  const bs = Math.min(2, devicePixelRatio || 1, Math.sqrt(MOST / (W * H)))
  const PW = Math.max(1, Math.round(W * bs))
  const PH = Math.max(1, Math.round(H * bs))
  const skip = (el: Element) => el.hasAttribute('data-glass-skip') || el === keep
  const take = (which: 0 | 1, slot: 'content' | 'revealed') => {
    const picture = pictures[which]
    if (!picture.isConnected) document.body.appendChild(picture)
    if (picture.width !== PW || picture.height !== PH) {
      picture.width = PW
      picture.height = PH
    }
    const ctx = picture.getContext('2d')
    if (!ctx) return false
    ctx.setTransform(flipX ? -bs : bs, 0, 0, flipY ? -bs : bs, flipX ? PW : 0, flipY ? PH : 0)
    ctx.globalAlpha = 1
    ctx.fillStyle = surfaceColorOf(document.body)
    ctx.fillRect(0, 0, W, H)
    drawDom(ctx, document.body, { origin: { left: 0, top: 0 }, region: { left: 0, top: 0, right: W, bottom: H }, skip })
    renderer.setScreen(picture, vw, vh, style.blur, slot)
    return true
  }
  canvas.width = PW
  canvas.height = PH
  canvas.style.width = `${W}px`
  canvas.style.height = `${H}px`
  canvas.style.transform = flipX || flipY ? `scale(${flipX ? -1 : 1}, ${flipY ? -1 : 1})` : ''
  renderer.clear()

  const ahead = (dx = 0, dy = 0) => {
    const l = front.radius - COVER_ZONE
    if (l <= 0) return 'none'
    const points: string[] = []
    const add = (x: number, y: number) => points.push(`${(x - dx).toFixed(1)}px ${(y - dy).toFixed(1)}px`)
    for (const [x, y] of [[-0.02, -0.02], [1.02, -0.02], [1.02, 1.02], [-0.02, 1.02], [-0.02, -0.02]]) add(x * W, y * H)
    const cs = Math.cos(front.tilt)
    const sn = Math.sin(front.tilt)
    for (let i = 0; i <= 56; i++) {
      const turn = (i / 56) * Math.PI * 2
      const qx = ((Math.cos(turn) >= 0 ? front.spine : -front.spine) + l * Math.cos(turn)) / front.squash
      const qy = l * Math.sin(turn)
      const x = (front.ox + cs * qx - sn * qy) * k
      const y = (front.oy + sn * qx + cs * qy) * k
      add(flipX ? W - x : x, flipY ? H - y : y)
    }
    return `polygon(evenodd, ${points.join(', ')})`
  }
  const release = COVER_ZONE + style.swell + 12

  let phase: 'waiting' | 'snap' | 'turn' | 'run' = 'waiting'
  const began = performance.now()
  let readyAt = 0
  let snapFrom = 0
  let runAt = 0
  let breakFrom = 1
  let now = { gather: leanFrom, haze: hazeFrom }
  let two = false

  let transition: ViewTransition | null = null
  let keptFade: Animation | null = null
  const unnamed = new Set<Element>()
  const uncut = () => {
    for (const rule of w.cut ?? []) rule.style.clipPath = ''
  }
  const leave = () => {
    const early = !!transition && !front.hasCleared
    transition?.skipTransition()
    lean?.end()
    lean = null
    giveBack()
    if (early && two) {
      two = false
      take(1, 'content')
    }
  }
  const release_ = (event: Event) => {
    leave()
    if (event instanceof PointerEvent && event.isPrimary && event.button === 0) handOn(event)
  }
  const settle = () => {
    transition = null
    keptFade?.cancel()
    keptFade = null
    uncut()
    for (const type of INPUT) removeEventListener(type, release_, true)
    root.removeAttribute('data-sweep')
    rename(unnamed)
    keep?.removeAttribute('data-sweep-kept')
    if (phase === 'run') leave()
  }
  const run = () => {
    runAt = performance.now()
    breakFrom = now.gather
    phase = 'run'
  }
  const alone = (changed: Promise<unknown>) =>
    changed.catch(() => {}).then(() => {
      leave()
      two = false
      take(0, 'content')
      requestAnimationFrame(run)
    })
  const turn = () => {
    phase = 'turn'
    lean?.still()
    take(0, 'content')
    document.body.appendChild(canvas)
    unname(unnamed)
    root.setAttribute('data-sweep', '')
    if (over) keep?.setAttribute('data-sweep-kept', '')
    let changed: Promise<unknown> = Promise.resolve()
    let late = false
    const vt = document.startViewTransition(async () => {
      changed = Promise.resolve().then(change)
      late = !(await Promise.race([changed.then(() => true, () => true), wait(FREEZE).then(() => false)]))
      if (!late) {
        two = take(1, 'revealed')
        unname(unnamed)
      }
    })
    transition = vt
    vt.finished.catch(() => {}).then(settle)
    vt.ready.then(
      () => {
        if (late) {
          vt.skipTransition()
          void alone(changed)
          return
        }
        if (over) {
          try {
            keptFade = root.animate({ opacity: [1, 0] }, { duration: 1000, fill: 'both', easing: 'linear', pseudoElement: '::view-transition-old(sweep-keep)' })
            keptFade.pause()
          } catch {}
        }
        for (const type of INPUT) addEventListener(type, release_, { capture: true, passive: true })
        run()
      },
      () => void alone(changed),
    )
  }

  const finish = () => {
    lean?.end()
    lean = null
    sunk.end()
    transition?.skipTransition()
    uncut()
    if (!renderer.lost) renderer.clear()
    canvas.remove()
    playing = false
    giveBack()
  }
  Promise.all([work, wait(plain ? 0 : S.gather)]).then(after).then(
    () => {
      readyAt = performance.now()
      snapFrom = now.gather
      phase = 'snap'
    },
    finish,
  )

  const farthest = over ? Math.max(...[over.left, over.right].flatMap((x) => [over.top, over.bottom].map((y) => Math.hypot(x - (over.left + over.width / 2), y - (over.top + over.height / 2))))) : 0

  engine.drive(() => {
    if (!playing) return false
    const time = performance.now()
    let { gather, haze } = now
    if (plain && phase === 'snap') {
      turn()
      return true
    }
    if (plain && phase === 'waiting') return true
    if (phase === 'waiting' || phase === 'snap') {
      const pull = clamp((time - began) / (S.gather + S.beat))
      gather = leanFrom + Math.max(0, S.hold - leanFrom) * ease(pull) * pull
      haze = hazeFrom
      if (phase === 'snap') {
        const top = Math.max(S.strike, snapFrom)
        const length = top > 0 ? S.snap * (1 - snapFrom / top) : 0
        const blow = length > 0 ? clamp((time - readyAt) / length) : 1
        gather = snapFrom + (top - snapFrom) * land(blow)
        haze = hazeFrom + (1 - hazeFrom) * ease(blow)
        if (blow >= 1) {
          now = { gather, haze }
          lean?.lean(gather, haze)
          sunk.to(gather)
          turn()
          return true
        }
      }
    } else if (phase === 'run') {
      if (renderer.lost) {
        finish()
        return false
      }
      const since = time - runAt
      const p = clamp(since / (total * 1000))
      const go = Math.max(0, 1 - Math.max(0, since - style.anticipation * 1000) / Math.max(1, S.letGo)) ** 2
      gather = breakFrom * go
      haze = Math.min(1, breakFrom) * go
      if (p >= 1) {
        finish()
        return false
      }
      waveFront(p, src, vw, vh, style, null, front)
      if (transition) {
        if (front.hasCleared) leave()
        else if (w.cut) {
          w.cut[0].style.clipPath = ahead()
          const box = lean?.canvas.getBoundingClientRect()
          w.cut[1].style.clipPath = box ? ahead(box.left, box.top) : ''
        }
        if (keptFade) keptFade.currentTime = ease(clamp((front.radius * k - farthest - 24) / (0.3 * H))) * 1000
      }
      let count = 0
      for (const particle of particles) {
        particleAt(particle, front, src, style, spot)
        if (spot.a <= 0.002) continue
        dots.data[count * 3] = spot.x
        dots.data[count * 3 + 1] = spot.y
        dots.data[count * 3 + 2] = Math.floor(particle.size * 10) + Math.min(spot.a, 0.999)
        count++
      }
      dots.count = count
      renderer.setSize(vw, vh)
      renderer.setBlur(style.blur)
      renderer.render(front, style, rimLumps(p * total, vw, vh, 0, style.rimPulse), dots, { floor: 0, gain: 1, round: true, same: !two, light, release: two ? release : 0 })
    }
    now = { gather, haze }
    lean?.lean(gather, haze)
    sunk.to(gather)
    return true
  })
  return true
}

const ease = (t: number) => t * t * (3 - 2 * t)
const land = (t: number) => 1 - (1 - t) ** 3
const rgb = (hex: string) => {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16) || 0
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] as const
}
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

function handOn(press: PointerEvent) {
  const onClick = (event: MouseEvent) => {
    stop()
    if (event.target !== document.documentElement) return
    const target = document.elementFromPoint(press.clientX, press.clientY)
    if (!(target instanceof HTMLElement) || target === document.documentElement) return
    event.stopImmediatePropagation()
    target.closest<HTMLElement>('a[href], button, input, select, textarea, summary, [tabindex]')?.focus({ preventScroll: true })
    target.click()
  }
  const timer = setTimeout(() => stop(), 1500)
  const stop = () => {
    clearTimeout(timer)
    removeEventListener('click', onClick, true)
  }
  addEventListener('click', onClick, true)
}

function veilOf({ zone, along, lag, center, sideways, far }: { zone: number; along: number; lag: number; center: number; sideways: boolean; far: boolean }) {
  const coarse = 4
  const across = 96
  const crest = lag + zone
  const rows = Math.ceil((crest + zone + 1.5 * along) / coarse)
  const length = rows * coarse
  const canvas = document.createElement('canvas')
  canvas.width = sideways ? rows : across
  canvas.height = sideways ? across : rows
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const picture = ctx.createImageData(canvas.width, canvas.height)
  for (let i = 0; i < across; i++) {
    const cc = clamp(((i + 0.5) / across - center) / 0.5, -1, 1)
    const front = crest - lag * cc * cc
    for (let j = 0; j < rows; j++) {
      const t = clamp(((j + 0.5) * coarse - front + zone) / (2 * zone))
      const row = far ? rows - 1 - j : j
      picture.data[(sideways ? i * canvas.width + row : row * canvas.width + i) * 4 + 3] = Math.round(255 * t * t * (3 - 2 * t))
    }
  }
  ctx.putImageData(picture, 0, 0)
  const url = canvas.toDataURL('image/png')
  const read = new Image()
  read.src = url
  read.decode?.().catch(() => {})
  return { url, length, crest, read }
}

let playing = false

const canSweep = () => typeof document !== 'undefined' && !document.hidden && typeof document.startViewTransition === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches

const leanAround = (at: { x: number; y: number }, span: number | undefined, keep: Element | undefined, above?: number) =>
  leanPage(at, { span: span ?? Math.min(innerWidth, innerHeight), keep, soft: roomOf(keep), above, skip: keep && ((element) => element === keep) })

const roomOf = (keep: Element | undefined) => {
  if (!keep?.hasAttribute('data-sweep-keep')) return 0
  const style = getComputedStyle(keep)
  return Math.max(0, Math.min(parseFloat(style.paddingTop), parseFloat(style.paddingRight), parseFloat(style.paddingBottom), parseFloat(style.paddingLeft)) || 0)
}

function sinking(keep: Element | undefined, point: { x: number; y: number }, sink: number, from: number) {
  const el = sink > 0 && keep instanceof HTMLElement ? keep : null
  if (!el) return { to: (_gather: number) => {}, end: () => {} }
  const box = el.getBoundingClientRect()
  const was = { origin: el.style.transformOrigin, transform: el.style.transform }
  el.style.transformOrigin = `${point.x - box.left}px ${point.y - box.top}px`
  return {
    to: (gather: number) => void (el.style.transform = `scale(${(1 / (1 + sink * GATHER.pull * Math.max(0, gather - from))).toFixed(4)})`),
    end: () => {
      el.style.transformOrigin = was.origin
      el.style.transform = was.transform
    },
  }
}

type Pulled = { lean: PageLean; gather: number; haze: number }
let pulled: Pulled | null = null

export type SweepOptions = {
  at: { x: number; y: number }
  keep?: Element
  under?: Element | null
  span?: number
  above?: number
  from?: SweepFrom
  colors?: readonly string[] | null
  tune?: Partial<typeof SWEEP>
  work: Promise<unknown>
  change: () => unknown
}

export function sweepPage({ at: point, keep, under = keep, span, above, tune, work, change, ...own }: SweepOptions): boolean {
  const S = { ...SWEEP, ...tune }
  const from = own.from ?? S.from
  const given = own.colors !== undefined ? own.colors : S.colors
  const taken = pulled
  pulled = null
  const engine = canSweep() && !playing ? getGlassEngine() : null
  const w = engine && S.look === 'wave' ? waveOf() : null
  if (engine && w) return turnBehindWave({ point, keep, under, span, above, work, change, S, from, colors: given?.length ? given : null, taken, engine, w })
  const b = engine && bandOf()
  if (!engine || !b) {
    taken?.lean.end()
    return false
  }
  playing = true
  const pressed = keep instanceof HTMLElement ? keep : null
  const focused = pressed?.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null
  if (pressed) pressed.inert = true
  const { canvas, gl, at } = b
  const root = document.documentElement
  const W = innerWidth
  const H = innerHeight
  const dpr = Math.min(2, devicePixelRatio || 1)

  const held = taken?.lean.canvas.isConnected ? taken : null
  let lean: PageLean | null = held ? held.lean : leanAround(point, span, keep, above)
  const leanFrom = held?.gather ?? 0
  const hazeFrom = held?.haze ?? 0
  const sunk = sinking(keep, point, S.sink, leanFrom)
  const after = () => (S.beat > 0 ? wait(S.beat) : undefined)

  const colors = given?.length ? given : null
  const ring = from === 'center'
  const sideways = from === 'left' || from === 'right'
  const far = from === 'bottom' || from === 'right'
  const waked = S.wake > 0 && !!colors
  const linger = Math.max(0.2, S.linger)
  const tail = waked ? linger : Math.max(0.2, Math.sqrt(4.6 / S.tight))
  const reach = Math.hypot(Math.max(point.x, W - point.x), Math.max(point.y, H - point.y)) / H
  const travel = ring ? { start: 0, end: reach + tail } : { start: -0.2, end: 1 + tail + S.curve }
  const center = clamp(sideways ? point.y / H : point.x / W)
  const place = (across: number, along: number): [number, number] => {
    const a = far ? 1 - along : along
    return sideways ? [a * W, across * H] : [across * W, a * H]
  }
  const ahead = (k: number, dx = 0, dy = 0) => {
    const pos = travel.start + (travel.end - travel.start) * k
    const points: string[] = []
    const add = (x: number, y: number) => points.push(`${(x - dx).toFixed(1)}px ${(y - dy).toFixed(1)}px`)
    if (ring) {
      const corners = [[-0.02, -0.02], [1.02, -0.02], [1.02, 1.02], [-0.02, 1.02], [-0.02, -0.02]]
      for (const [x, y] of corners) add(x * W, y * H)
      for (let i = 0; i <= 48; i++) {
        const turn = (i / 48) * Math.PI * 2
        add(point.x + Math.cos(turn) * pos * H, point.y + Math.sin(turn) * pos * H)
      }
      return `polygon(evenodd, ${points.join(', ')})`
    }
    for (let i = 0; i <= 32; i++) {
      const u = -0.02 + (1.04 * i) / 32
      const cc = clamp((u - center) / 0.5, -1, 1)
      add(...place(u, pos - S.curve * cc * cc))
    }
    add(...place(1.02, pos + 3))
    add(...place(-0.02, pos + 3))
    return `polygon(${points.join(', ')})`
  }
  const along = sideways ? W : H
  const zone = ring ? 0 : (Math.max(0, S.soft) * 0.5 * along) / Math.sqrt(S.tight)
  const veil = zone > 0 ? veilOf({ zone, along, lag: S.curve * along, center, sideways, far }) : null
  const gone = ((ring ? reach : 1 + S.curve + zone / along) - travel.start) / (travel.end - travel.start)

  canvas.width = Math.round(W * dpr)
  canvas.height = Math.round(H * dpr)
  canvas.style.width = `${W}px`
  canvas.style.height = `${H}px`
  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.uniform2f(at.uRes, canvas.width, canvas.height)
  gl.uniform1f(at.uTight, S.tight)
  gl.uniform2f(at.uTravel, travel.start, travel.end)
  gl.uniform1f(at.uHue, b.hue)
  gl.uniform1f(at.uBrightness, root.getAttribute('data-theme') === 'dark' ? S.dim : S.brightness)
  gl.uniform1f(at.uSwell, S.swell)
  gl.uniform1f(at.uCurve, S.curve)
  gl.uniform1f(at.uCenter, center)
  gl.uniform1f(at.uFrom, FROM.indexOf(from))
  gl.uniform2f(at.uOrigin, point.x * dpr, point.y * dpr)
  gl.uniform1f(at.uEdge, S.edge * dpr)
  gl.uniform1f(at.uTones, S.tones)
  gl.uniform1f(at.uWake, S.wake * dpr)
  gl.uniform1f(at.uLine, Math.max(0.5, S.line) * dpr)
  gl.uniform1f(at.uDots, S.dots)
  gl.uniform1f(at.uDpr, dpr)
  gl.uniform1f(at.uLinger, linger)
  const over = ring && under ? under.getBoundingClientRect() : null
  const clear = () => {
    const box = under?.isConnected ? under.getBoundingClientRect() : null
    if (!under || !box || box.width <= 0) return
    const corner = Math.min(box.width / 2, box.height / 2, parseFloat(getComputedStyle(under).borderTopLeftRadius) || 0)
    gl.uniform4f(at.uUnder, (box.left + box.width / 2) * dpr, (box.top + box.height / 2) * dpr, (box.width / 2) * dpr, (box.height / 2) * dpr)
    gl.uniform1f(at.uUnderR, corner * dpr)
  }
  gl.uniform4f(at.uUnder, 0, 0, 0, 0)
  if (over) clear()
  const farthest = over ? Math.max(Math.hypot(over.left - point.x, over.top - point.y), Math.hypot(over.right - point.x, over.top - point.y), Math.hypot(over.left - point.x, over.bottom - point.y), Math.hypot(over.right - point.x, over.bottom - point.y)) : 0
  const passed = [(farthest + 24) / (travel.end * H), (farthest + 24) / (travel.end * H) + 0.3 / travel.end].map((v) => clamp(v, 0, 0.98))
  const kept = (progress: number) => 1 - ease(clamp((progress - passed[0]) / Math.max(0.001, passed[1] - passed[0])))
  gl.uniform1f(at.uStops, colors ? 1 : 0)
  if (colors) for (let i = 0; i < 4; i++) gl.uniform3f(at[`uC${i}`], ...rgb(colors[i % colors.length]))
  const { a, b: pb, c, d } = S.palette
  gl.uniform3f(at.uPalA, a[0], a[1], a[2])
  gl.uniform3f(at.uPalB, pb[0], pb[1], pb[2])
  gl.uniform3f(at.uPalC, c[0], c[1], c[2])
  gl.uniform3f(at.uPalD, d[0], d[1], d[2])
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  document.body.appendChild(canvas)

  const whole = S.hold >= S.strike
  let phase: 'waiting' | 'snap' | 'turn' | 'run' = 'waiting'
  const began = performance.now()
  let readyAt = 0
  let snapFrom = 0
  let runAt = 0
  let rampFrom = 1
  let breakFrom = 1
  let now = { gather: leanFrom, haze: hazeFrom, progress: 0, strength: 0 }

  let transition: ViewTransition | null = null
  let clips: Animation[] = []
  const unnamed = new Set<Element>()
  const leave = () => {
    transition?.skipTransition()
    lean?.end()
    lean = null
  }
  const release = (event: Event) => {
    leave()
    if (event instanceof PointerEvent && event.isPrimary && event.button === 0) handOn(event)
  }
  const settle = () => {
    transition = null
    for (const clip of clips) clip.cancel()
    clips = []
    for (const type of INPUT) removeEventListener(type, release, true)
    root.removeAttribute('data-sweep')
    rename(unnamed)
    keep?.removeAttribute('data-sweep-kept')
    if (phase === 'run') leave()
  }
  const run = () => {
    runAt = performance.now()
    rampFrom = now.strength
    breakFrom = now.gather
    phase = 'run'
  }
  const turn = () => {
    phase = 'turn'
    lean?.still()
    unname(unnamed)
    root.setAttribute('data-sweep', '')
    if (over) keep?.setAttribute('data-sweep-kept', '')
    let changed: Promise<unknown> = Promise.resolve()
    let late = false
    const vt = document.startViewTransition(async () => {
      changed = Promise.resolve().then(change)
      late = !(await Promise.race([changed.then(() => true, () => true), wait(FREEZE).then(() => false)]))
      if (!late) unname(unnamed)
    })
    transition = vt
    vt.finished.catch(() => {}).then(settle)
    vt.ready.then(
      () => {
        if (late) {
          vt.skipTransition()
          changed.catch(() => {}).then(() => {
            leave()
            requestAnimationFrame(run)
          })
          return
        }
        const clip = (pseudoElement: string, dx = 0, dy = 0) => {
          try {
            const animation = root.animate({ clipPath: [ahead(0, dx, dy), ahead(1, dx, dy)] }, { duration: 1000, fill: 'both', easing: 'linear', pseudoElement })
            animation.pause()
            clips.push(animation)
          } catch {}
        }
        const fade = (pseudoElement: string, dx = 0, dy = 0) => {
          if (!veil) return false
          try {
            const corner = (k: number) => {
              const a0 = (travel.start + (travel.end - travel.start) * k) * along - veil.crest
              const from0 = far ? along - a0 - veil.length : a0
              return sideways ? `${(from0 - dx).toFixed(1)}px ${-dy}px` : `${-dx}px ${(from0 - dy).toFixed(1)}px`
            }
            const size = sideways ? `${veil.length}px ${H}px` : `${W}px ${veil.length}px`
            const image = `url("${veil.url}")`
            const animation = root.animate(
              { maskImage: [image, image], maskSize: [size, size], maskRepeat: ['no-repeat', 'no-repeat'], maskPosition: [corner(0), corner(1)] },
              { duration: 1000, fill: 'both', easing: 'linear', pseudoElement },
            )
            animation.pause()
            clips.push(animation)
            return true
          } catch {
            return false
          }
        }
        const cut = (pseudoElement: string, dx = 0, dy = 0) => void (fade(pseudoElement, dx, dy) || clip(pseudoElement, dx, dy))
        cut('::view-transition-old(root)')
        const box = lean?.canvas.getBoundingClientRect()
        if (box) cut('::view-transition-new(sweep-lean)', box.left, box.top)
        if (over) {
          try {
            const fade = root.animate({ opacity: [1, 1, 0, 0], offset: [0, passed[0], passed[1], 1] }, { duration: 1000, fill: 'both', easing: 'linear', pseudoElement: '::view-transition-old(sweep-keep)' })
            fade.pause()
            clips.push(fade)
          } catch {}
        }
        for (const type of INPUT) addEventListener(type, release, { capture: true, passive: true })
        run()
      },
      () =>
        changed.catch(() => {}).then(() => {
          leave()
          run()
        }),
    )
  }

  const finish = () => {
    lean?.end()
    lean = null
    sunk.end()
    transition?.skipTransition()
    canvas.remove()
    playing = false
    if (pressed) {
      pressed.inert = false
      if (focused?.isConnected && document.activeElement === document.body) focused.focus({ preventScroll: true })
    }
  }
  Promise.all([work, wait(S.gather)]).then(after).then(
    () => {
      readyAt = performance.now()
      snapFrom = now.gather
      phase = 'snap'
    },
    finish,
  )

  engine.drive(() => {
    if (!playing) return false
    const time = performance.now()
    let { gather, haze, progress, strength } = now
    let crest = { along: 0, ring: 0 }
    if (phase === 'waiting' || phase === 'snap') {
      const pull = clamp((time - began) / (S.gather + S.beat))
      gather = leanFrom + Math.max(0, S.hold - leanFrom) * ease(pull) * pull
      haze = whole ? Math.max(hazeFrom, Math.min(1, gather)) : hazeFrom
      strength = (whole ? 1 : 0.55) * ease(pull)
      progress = S.peek * ease(pull)
      if (phase === 'snap') {
        const top = Math.max(S.strike, snapFrom)
        const length = top > 0 ? S.snap * (1 - snapFrom / top) : 0
        const k = length > 0 ? clamp((time - readyAt) / length) : 1
        gather = snapFrom + (top - snapFrom) * land(k)
        haze = hazeFrom + (1 - hazeFrom) * ease(k)
        strength = Math.max(strength, ease(k))
        if (k >= 1) turn()
      }
    } else if (phase === 'run') {
      const since = time - runAt
      const k = clamp(since / S.run)
      const go = Math.max(0, 1 - since / S.release) ** 2
      gather = breakFrom * go
      haze = Math.min(1, breakFrom) * go
      const r = S.rippleRun > 0 ? clamp(since / S.rippleRun) : 1
      crest = { along: GATHER.peek + (1 - GATHER.peek) * (1 - (1 - r) ** 2.4), ring: S.ripple * (1 - r) ** 1.2 * ease(clamp(since / S.ramp)) }
      progress = S.peek + (1 - S.peek) * (1 - (1 - k) ** 2.4)
      strength = (waked ? 1 - ease(clamp((k - 0.7) / 0.3)) : (1 - k) ** 1.2) * (rampFrom + (1 - rampFrom) * ease(clamp(since / S.ramp)))
      for (const clip of clips) clip.currentTime = clamp(progress) * 1000
      if (transition && progress >= gone) leave()
      if (k >= 1) {
        finish()
        return false
      }
    }
    now = { gather, haze, progress, strength }
    lean?.lean(gather, haze)
    sunk.to(gather)
    lean?.ripple(crest.along, crest.ring)
    gl.uniform1f(at.uTime, (time - b.born) / 1000)
    gl.uniform1f(at.uProgress, progress)
    gl.uniform1f(at.uAlpha, clamp(strength * S.alpha, 0, 1.5))
    gl.uniform1f(at.uUnderA, phase === 'run' ? kept(progress) : 1)
    gl.uniform1f(at.uDusk, clamp(S.dusk) * clamp(gather))
    if (over) clear()
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    return true
  })
  return true
}

export function sweepFrom(control: Element, from: SweepFrom = SWEEP.from): Pick<SweepOptions, 'at' | 'keep' | 'under' | 'span' | 'above' | 'from'> {
  const box = control.getBoundingClientRect()
  const ended = from === 'center' && control.matches('[role="slider"]')
  const middle = { x: ended ? box.right - box.height / 2 : box.left + box.width / 2, y: box.top + box.height / 2 }
  let above = 0
  for (const marked of document.querySelectorAll('[data-sweep-above]')) above = Math.max(above, marked.getBoundingClientRect().bottom)
  const over = above < middle.y ? above : 0
  const at = from === 'top' ? { x: middle.x, y: over } : from === 'bottom' ? { x: middle.x, y: innerHeight } : from === 'left' ? { x: 0, y: middle.y } : from === 'right' ? { x: innerWidth, y: middle.y } : middle
  const reach = from === 'center' && above < middle.y ? (middle.y - above) / GATHER.reach : Infinity
  const under = (ended && control.querySelector('[data-glass-slide="disc"]')) || control
  return { at, keep: control.closest('[data-sweep-keep]') ?? control, under, span: Math.min(innerWidth, innerHeight, reach), above: over, from }
}

export function warmSweep(control?: Element, from: SweepFrom = SWEEP.from): () => void {
  if (typeof window === 'undefined') return () => {}
  let timer = 0
  let idle = 0
  let stopped = false
  const steps: (() => void)[] = [
    () => {
      if (!control?.isConnected) return
      const { at, keep, span, above } = sweepFrom(control, from)
      warmLean(at, { span: span ?? Math.min(innerWidth, innerHeight), keep, soft: roomOf(keep), above, skip: keep && ((element) => element === keep) })
    },
    () => void (SWEEP.look === 'wave' && waveOf() ? null : bandOf()),
  ]
  const next = () => {
    if (stopped) return
    const step = !playing && !pulled && canSweep() && getGlassEngine() ? steps.shift() : undefined
    if (!step) return
    try {
      step()
    } catch {}
    if (steps.length) later()
  }
  const later = () => {
    if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(next, { timeout: 2000 })
    else timer = window.setTimeout(next, 120)
  }
  later()
  return () => {
    stopped = true
    window.clearTimeout(timer)
    if (idle && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle)
  }
}

export function pullPage(slider: Element, from: SweepFrom = SWEEP.from): () => void {
  let down = false
  let watching = false
  let mine: Pulled | null = null
  let rest = () => {}
  let unwarm = () => {}
  const warming = typeof window !== 'undefined' && SWEEP.warm > 0 ? window.setTimeout(() => void (unwarm = warmSweep(slider, from)), SWEEP.warm) : 0
  const cool = () => {
    window.clearTimeout(warming)
    unwarm()
  }
  const drop = () => {
    if (mine && pulled === mine) {
      pulled = null
      mine.lean.end()
    }
    mine = null
  }
  const step = () => {
    if (mine && pulled !== mine) mine = null
    else {
      const along = clamp(Number(slider.getAttribute('aria-valuenow')) / 100 || 0)
      if (!mine && along > 0 && SWEEP.drag > 0) {
        const { at, keep, span, above } = sweepFrom(slider, from)
        const lean = leanAround(at, span, keep, above)
        if (lean) mine = pulled = { lean, gather: 0, haze: 0 }
        else down = false
      }
      if (mine && ((along <= 0 && !down) || !mine.lean.canvas.isConnected)) {
        drop()
        down = false
      }
      if (mine) {
        const k = along ** Math.max(0.05, SWEEP.dragCurve)
        mine.gather = SWEEP.drag * k
        mine.haze = SWEEP.dragHaze * k
        mine.lean.lean(mine.gather, mine.haze)
        return true
      }
      if (down) return true
    }
    return (watching = false)
  }
  const press = () => {
    down = true
    cool()
    if (watching || !canSweep() || playing) return
    const engine = getGlassEngine()
    if (!engine) return
    watching = true
    rest = engine.drive(step)
  }
  const lift = () => void (down = false)
  const on = ['pointerdown', 'keydown'] as const
  const off = ['pointerup', 'pointercancel', 'keyup', 'blur'] as const
  for (const type of on) slider.addEventListener(type, press)
  for (const type of off) slider.addEventListener(type, lift)
  return () => {
    for (const type of on) slider.removeEventListener(type, press)
    for (const type of off) slider.removeEventListener(type, lift)
    cool()
    rest()
    drop()
  }
}
