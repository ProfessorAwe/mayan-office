// Lighting over the office scene, played on the GPU by the desktop app:
// warm lamp pools over the two desks, a cool moonbeam from the temple window,
// and dust motes drifting up through the light. Everything moves slowly, well
// under the app's flash limits. Where shaders don't play, the Svg shows alone.
import {
  abs, dot, exp, floor, fract, length, max, min, picture, scene, shader, sin, size, smoothstep, time, values, vec2, vec3, vec4,
} from 'claude-code/shader'

// 1 while Claude works: the lamps burn a little brighter.
const v = values({ work: [0, 1] })

function hash(c: vec2): number {
  return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453)
}

// a soft round pool of light, 1 at its center
function pool(pt: vec2, at: vec2, r: number): number {
  const d = length(vec2((pt - at) / r))
  return exp(-d * d)
}

export default shader({
  fps: 30,
  passes: [
    picture(p => {
      const base = scene.sample(p.uv)
      // points from the top left, as the Svg lays itself out
      const pt = vec2(p.uv.x * size.x, (1 - p.uv.y) * size.y)
      // the two corners are 240 x 520 boxes pinned left and right; the room is 640 x 360, sliced
      const s = min(size.x / 240, size.y / 520)
      const rightX = size.x - 240 * s
      const sb = max(size.x / 640, size.y / 360)
      const bx = (size.x - 640 * sb) / 2

      // lamps over the warrior's desk and the scribe's desk
      const flickL = 1 + 0.05 * sin(time * 2.3) + 0.03 * sin(time * 3.9 + 1.7)
      const flickR = 1 + 0.05 * sin(time * 2.7 + 0.8) + 0.03 * sin(time * 4.3)
      const lamps = (pool(pt, vec2(160 * s, 300 * s), 120 * s) * flickL + pool(pt, vec2(rightX + 100 * s, 280 * s), 120 * s) * flickR) * (0.5 + 0.2 * v.work)

      // torchlight at the four serpent pillars, each flickering on its own beat
      const t1 = pool(pt, vec2(62 * s, 70 * s), 95 * s) * (1 + 0.08 * sin(time * 3.1) + 0.05 * sin(time * 5.3 + 0.4))
      const t2 = pool(pt, vec2(rightX + 106 * s, 70 * s), 95 * s) * (1 + 0.08 * sin(time * 2.9 + 2.1) + 0.05 * sin(time * 4.7))
      const t3 = pool(pt, vec2(bx + 240 * sb, 60 * sb), 80 * sb) * (1 + 0.08 * sin(time * 3.4 + 1.2) + 0.05 * sin(time * 5.1 + 2.6))
      const t4 = pool(pt, vec2(bx + 400 * sb, 60 * sb), 80 * sb) * (1 + 0.08 * sin(time * 2.6 + 3.3) + 0.05 * sin(time * 4.9 + 1.1))
      const warm = lamps + (t1 + t2 + t3 + t4) * 0.55

      // a faint moonbeam from the window, under the firelight
      const rel = vec2((pt - vec2(bx + 320 * sb, 64 * sb)) / sb)
      const along = rel.y
      const across = abs(rel.x - along * 0.25)
      const beam = smoothstep(58 + along * 0.35, 28 + along * 0.2, across) * smoothstep(0, 30, along) * exp(-along / 220) * (0.85 + 0.15 * sin(time * 0.5)) * 0.5

      // embers and dust rising slowly, seen where the light falls (half as many as before)
      const cell = 14 * s
      const q = vec2(pt.x / cell, pt.y / cell + time * 0.12)
      const h = hash(floor(q))
      const spot = vec2(fract(h * 7.13) + 0.15 * sin(time * 0.6 + h * 6.28), fract(h * 3.71))
      const md = length(vec2((fract(q) - spot) * cell))
      const mote = smoothstep(1.8 * s, 0.3 * s, md) * smoothstep(0.75, 0.8, h)

      // a darker room, tinted toward firelight
      const rgb = vec3(base.rgb) * vec3(1, 0.9, 0.76)
      const lit = rgb * 0.62 + rgb * vec3(1, 0.66, 0.32) * warm * 0.7 + vec3(0.5, 0.62, 0.9) * beam * 0.09 + vec3(1, 0.72, 0.4) * mote * ((warm + beam) * 0.35 + 0.04)
      return vec4(lit, 1)
    }),
  ],
})
