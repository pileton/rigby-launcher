import { drawDom } from './dom-snapshot'
import { clamp, getGlassEngine, surfaceColorOf } from './engine'

export const GATHER = {
  span: 420,
  reach: 1.15,
  in: 360,
  release: 220,
  run: 1100,
  ramp: 140,
  ringIn: 120,
  peek: 0.08,
  tight: 28,
  pull: 0.16,
  falloff: 0.45,
  haze: 16,
  crest: 22,
  trough: 8,
  wake: 14,
  split: 2,
}

const RETAKE = 120

const VERTEX = `#version 300 es
in vec2 aPos;
out vec2 vUV;
void main() {
  vUV = aPos * 0.5 + 0.5;
  vUV.y = 1.0 - vUV.y;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 outColor;
uniform sampler2D uPage;
uniform vec2  uRes;
uniform float uDpr;
uniform vec2  uO;
uniform float uSpan;
uniform float uReach;
uniform float uScale;
uniform float uGather;
uniform float uHaze;
uniform float uFront;
uniform float uWidth;
uniform float uRing;
uniform vec2  uLean;
uniform vec4  uWave;
uniform float uSplit;
uniform vec4  uKeep;
uniform float uKeepR;
uniform float uKeepSoft;

vec4 page(vec2 p, float lod) {
  return textureLod(uPage, clamp(p / uRes, vec2(0.0), vec2(1.0)), lod);
}

vec4 soft(vec2 p, float r) {
  if (r < 0.4) return page(p, 0.0);
  float lod = max(0.0, log2(r * uDpr / 5.0));
  vec4 acc = page(p, lod);
  for (int i = 1; i < 16; i++) {
    float fi = float(i);
    float a = fi * 2.39996;
    acc += page(p + vec2(cos(a), sin(a)) * sqrt(fi / 16.0) * r, lod);
  }
  return acc / 16.0;
}

void main() {
  vec2 px = vUV * uRes;
  vec2 d = px - uO;
  float dist = length(d);
  vec2 dir = dist > 0.001 ? d / dist : vec2(0.0);
  float within = 1.0 - smoothstep(0.6 * uReach, uReach, dist);

  float near = exp(-dist / (uLean.y * uSpan));
  vec2 move = d * uGather * uLean.x * near;
  float blur = uHaze * uWave.x * uScale * near * near * smoothstep(48.0, 48.0 + 0.22 * uSpan, dist);

  float u = (dist - uFront) / uWidth;
  float crest = exp(-u * u);
  float trough = exp(-pow(abs((u + 2.6) / 1.4), 2.0));
  move -= dir * (crest * uWave.y - trough * uWave.z) * uRing * uScale;
  blur += uWave.w * uScale * uRing * exp(-pow(abs((u * 0.5 + 0.2) / 0.9), 2.0));

  move *= within;
  blur *= within;

  float shown = smoothstep(0.2, 1.2, length(move) + blur);
  if (uKeep.z > 0.0) {
    vec2 q = abs(px - uKeep.xy) - uKeep.zw + uKeepR;
    shown *= smoothstep(-0.5 - uKeepSoft, 0.5, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uKeepR);
  }
  if (shown <= 0.0) {
    outColor = vec4(0.0);
    return;
  }

  vec2 sp = px + move;
  vec4 col = soft(sp, blur);

  float split = crest * uRing * uSplit * uScale * within;
  if (split > 0.3) {
    float lod = max(0.0, log2(blur * uDpr / 5.0));
    col.r = page(sp + dir * split, lod).r;
    col.b = page(sp - dir * split, lod).b;
  }

  outColor = vec4(col.rgb * shown, shown);
}`

const SHOWS = 0.19
function shownWithin(a: number, b: number, l: number, reach: number): number {
  const most = (dist: number) => dist * a * Math.exp(-dist / l) + b * Math.exp((-2 * dist) / l)
  if ((a * l) / Math.E + b * Math.exp(-96 / l) < SHOWS) return 0
  if (most(reach) >= SHOWS) return reach
  let lo = Math.min(l, reach)
  if (most(lo) < SHOWS) return lo
  let hi = reach
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (most(mid) >= SHOWS) lo = mid
    else hi = mid
  }
  return hi
}

type Field = {
  canvas: HTMLCanvasElement
  gl: WebGL2RenderingContext
  at: Record<string, WebGLUniformLocation | null>
  tex: WebGLTexture | null
  tw: number
  th: number
  picture: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}

let field: Field | null | undefined

function fieldOf(): Field | null {
  if (field !== undefined) return field
  field = null
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false })
  const picture = document.createElement('canvas')
  const ctx = picture.getContext('2d')
  if (!gl || !ctx) return null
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
    for (const s of [vs, fs]) if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn('[liquid-glass] gather shader failed to compile', gl.getShaderInfoLog(s))
    return null
  }
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const attr = gl.getAttribLocation(program, 'aPos')
  gl.enableVertexAttribArray(attr)
  gl.vertexAttribPointer(attr, 2, gl.FLOAT, false, 0, 0)
  gl.uniform1i(gl.getUniformLocation(program, 'uPage'), 0)
  const at: Field['at'] = {}
  for (const name of ['uRes', 'uDpr', 'uO', 'uSpan', 'uReach', 'uScale', 'uGather', 'uHaze', 'uFront', 'uWidth', 'uRing', 'uLean', 'uWave', 'uSplit', 'uKeep', 'uKeepR', 'uKeepSoft']) at[name] = gl.getUniformLocation(program, name)
  canvas.setAttribute('aria-hidden', 'true')
  canvas.setAttribute('data-glass-skip', '')
  canvas.setAttribute('data-glass-gather', '')
  canvas.style.cssText = 'position:fixed;z-index:2147482999;pointer-events:none;margin:0'
  canvas.addEventListener('webglcontextlost', () => {
    running?.end()
    field = null
  })
  field = { canvas, gl, at, tex: null, tw: 0, th: 0, picture, ctx }
  return field
}

type Run = { end: () => void; gather: number }
let running: Run | null = null

const ease = (t: number) => t * t * (3 - 2 * t)

export type GatherOptions = {
  span?: number
  skip?: (element: Element) => boolean
  keep?: Element
  soft?: number
  above?: number
  haze?: number
}

type Frame = { gather: number; haze: number; front: number; ring: number }

function play(
  point: { x: number; y: number },
  options: GatherOptions,
  frame: (t: number, from: number, reach: number) => Frame | null,
  fixed?: () => boolean,
): { end: () => void; canvas: HTMLCanvasElement } | null {
  if (!canGather()) return null
  const engine = getGlassEngine()
  const f = fieldOf()
  if (!engine || !f) return null
  const { canvas, gl, at, picture, ctx } = f

  const span = Math.max(120, options.span ?? GATHER.span)
  const reach = span * GATHER.reach
  const left = Math.max(0, Math.floor(point.x - reach))
  const top = Math.max(0, Math.ceil(options.above ?? 0), Math.floor(point.y - reach))
  const right = Math.min(innerWidth, Math.ceil(point.x + reach))
  const bottom = Math.min(innerHeight, Math.ceil(point.y + reach))
  const w = right - left
  const h = bottom - top
  if (w < 8 || h < 8) return null
  const dpr = Math.min(2, devicePixelRatio || 1)

  const from = running?.gather ?? 0
  running?.end()

  const skip = (el: Element) => el.hasAttribute('data-glass-skip') || !!options.skip?.(el)
  let stale = false
  const take = () => {
    stale = false
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = surfaceColorOf(document.body)
    ctx.fillRect(0, 0, w, h)
    drawDom(ctx, document.body, { origin: { left, top }, region: { left, top, right, bottom }, skip, onStale: () => void (stale = true) })
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, picture)
    gl.generateMipmap(gl.TEXTURE_2D)
  }
  const moving = () =>
    document.getAnimations().some((animation) => {
      if (animation.playState !== 'running') return false
      const target = (animation.effect as KeyframeEffect | null)?.target
      if (!target) return false
      for (let el: Element | null = target; el; el = el.parentElement) if (skip(el)) return false
      const box = target.getBoundingClientRect()
      return box.width > 0 && box.height > 0 && box.right > left && box.left < right && box.bottom > top && box.top < bottom
    })
  picture.width = Math.round(w * dpr)
  picture.height = Math.round(h * dpr)
  canvas.width = picture.width
  canvas.height = picture.height
  canvas.style.left = `${left}px`
  canvas.style.top = `${top}px`
  canvas.style.width = `${w}px`
  canvas.style.height = `${h}px`
  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.activeTexture(gl.TEXTURE0)
  if (!f.tex || f.tw !== picture.width || f.th !== picture.height) {
    if (f.tex) gl.deleteTexture(f.tex)
    f.tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, f.tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(picture.width, picture.height))) + 1, gl.RGBA8, picture.width, picture.height)
    f.tw = picture.width
    f.th = picture.height
  } else gl.bindTexture(gl.TEXTURE_2D, f.tex)
  take()
  let takenAt = performance.now()

  const scale = clamp(span / 600, 0.25, 1)
  const width = (0.5 * reach) / Math.sqrt(GATHER.tight)
  gl.uniform2f(at.uRes, w, h)
  gl.uniform1f(at.uDpr, dpr)
  gl.uniform2f(at.uO, point.x - left, point.y - top)
  gl.uniform1f(at.uSpan, span)
  gl.uniform1f(at.uReach, reach)
  gl.uniform1f(at.uScale, scale)
  gl.uniform1f(at.uWidth, width)
  const pull = GATHER.pull
  const fades = GATHER.falloff * span
  const hazePx = (options.haze ?? GATHER.haze) * scale
  gl.uniform2f(at.uLean, pull, GATHER.falloff)
  gl.uniform4f(at.uWave, options.haze ?? GATHER.haze, GATHER.crest, GATHER.trough, GATHER.wake)
  gl.uniform1f(at.uSplit, GATHER.split)
  const keepRadius = options.keep ? parseFloat(getComputedStyle(options.keep).borderTopLeftRadius) || 0 : 0
  const keepSoft = Math.max(0, options.soft ?? 0)
  let keptAt = ''
  const keepWhere = () => {
    const kept = options.keep?.getBoundingClientRect()
    const where = kept ? `${kept.left},${kept.top},${kept.width},${kept.height}` : ''
    if (!kept || where === keptAt) return
    keptAt = where
    gl.uniform4f(at.uKeep, kept.left + kept.width / 2 - left, kept.top + kept.height / 2 - top, kept.width / 2, kept.height / 2)
    gl.uniform1f(at.uKeepR, Math.min(kept.width / 2, kept.height / 2, keepRadius))
    const drawn = options.keep instanceof HTMLElement && options.keep.offsetWidth ? kept.width / options.keep.offsetWidth : 1
    gl.uniform1f(at.uKeepSoft, keepSoft * drawn)
  }
  gl.uniform4f(at.uKeep, 0, 0, 0, 0)
  gl.uniform1f(at.uKeepR, 0)
  gl.uniform1f(at.uKeepSoft, 0)
  keepWhere()

  const began = performance.now()
  let ended = false
  let release = () => {}
  const end = () => {
    if (ended) return
    ended = true
    release()
    removeEventListener('scroll', scrolled, { capture: true })
    removeEventListener('resize', end)
    canvas.remove()
    if (running === run) running = null
  }
  const scrolled = () => {
    if (!fixed?.()) end()
  }
  const run: Run = { end, gather: from }
  running = run
  let blank = true

  const step = () => {
    if (ended) return false
    const now = performance.now()
    if (!fixed?.()) {
      if (stale) take()
      else if (now - takenAt >= RETAKE) {
        takenAt = now
        if (moving()) take()
      }
    }
    if (options.keep?.isConnected && !fixed?.()) keepWhere()
    const page = frame(now - began, from, reach)
    if (!page) {
      end()
      return false
    }
    run.gather = page.gather
    const far = page.ring > 0 ? reach : shownWithin(Math.abs(page.gather) * pull, Math.abs(page.haze) * hazePx, fades, reach)
    if (far <= 0) {
      if (!blank) {
        blank = true
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
      }
      return true
    }
    blank = false
    gl.uniform1f(at.uGather, page.gather)
    gl.uniform1f(at.uHaze, page.haze)
    gl.uniform1f(at.uFront, page.front)
    gl.uniform1f(at.uRing, page.ring)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    const x0 = Math.max(0, Math.floor((point.x - left - far - 1) * dpr))
    const x1 = Math.min(canvas.width, Math.ceil((point.x - left + far + 1) * dpr))
    const y0 = Math.max(0, Math.floor((point.y - top - far - 1) * dpr))
    const y1 = Math.min(canvas.height, Math.ceil((point.y - top + far + 1) * dpr))
    const part = x1 - x0 < canvas.width || y1 - y0 < canvas.height
    if (part) {
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(x0, canvas.height - y1, Math.max(0, x1 - x0), Math.max(0, y1 - y0))
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (part) gl.disable(gl.SCISSOR_TEST)
    return true
  }
  addEventListener('scroll', scrolled, { capture: true, passive: true })
  addEventListener('resize', end)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  document.body.appendChild(canvas)
  release = engine.drive(step)
  return { end, canvas }
}

export function canGather() {
  if (typeof window === 'undefined' || document.hidden) return false
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  return !!getGlassEngine() && !!fieldOf()
}

export function gatherPage(point: { x: number; y: number }, options: GatherOptions = {}): (() => void) | null {
  let top0 = 1
  const run = play(point, options, (t, from, reach) => {
    if (t < GATHER.in) {
      const pull = t / GATHER.in
      top0 = from + (1 - from) * ease(pull) * pull
      return { gather: top0, haze: top0, front: 0, ring: 0 }
    }
    const since = t - GATHER.in
    const k = clamp(since / GATHER.run)
    if (k >= 1) return null
    const gather = top0 * Math.max(0, 1 - since / GATHER.release) ** 2
    const front = (GATHER.peek + (1 - GATHER.peek) * (1 - (1 - k) ** 2.4)) * reach
    const ring = (1 - k) ** 1.2 * ease(clamp(since / GATHER.ramp)) * ease(clamp(since / GATHER.ringIn))
    return { gather, haze: gather, front, ring }
  })
  return run && run.end
}

export function warmLean(point: { x: number; y: number }, options: GatherOptions = {}): void {
  if (running) return
  play(point, options, () => null)?.end()
}

const DEEPEST = 2

export type PageLean = {
  lean: (gather: number, haze?: number) => void
  ripple: (along: number, strength: number) => void
  still: () => void
  end: () => void
  canvas: HTMLCanvasElement
}

export function leanPage(point: { x: number; y: number }, options: GatherOptions = {}): PageLean | null {
  let gather = 0
  let haze = 0
  let front = 0
  let ring = 0
  let fixed = false
  const run = play(
    point,
    options,
    (_t, _from, reach) => ({ gather, haze, front: front * reach, ring }),
    () => fixed,
  )
  return (
    run && {
      lean: (to, soft = to) => {
        gather = clamp(to, 0, DEEPEST)
        haze = clamp(soft)
      },
      ripple: (along, strength) => {
        front = clamp(along)
        ring = clamp(strength, 0, DEEPEST)
      },
      still: () => void (fixed = true),
      end: run.end,
      canvas: run.canvas,
    }
  )
}
