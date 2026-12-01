<script lang="ts">
  import { onMount } from "svelte"

  // ---------- Types ----------
  type Screen = "start" | "playing" | "over"
  type Vec = { x: number; y: number }
  type Marble = {
    x: number
    y: number
    vx: number
    vy: number
    color: number // -1 = rainbow
    spin: number
  }
  type Stroke = {
    pts: Vec[]
    startT: number
    endT: number | null
    minX: number
    minY: number
    maxX: number
    maxY: number
  }
  type Cup = { color: number; slot: number; x: number; flash: number }
  type Particle = {
    x: number
    y: number
    vx: number
    vy: number
    life: number
    max: number
    color: string
    size: number
  }
  type FloatText = {
    x: number
    y: number
    text: string
    color: string
    life: number
  }
  type Pending = { x: number; color: number; at: number }

  // ---------- Tuning ----------
  const COLORS = [
    { name: "Coral", fill: "#ff5a5f", dark: "#b83238", sym: "●" },
    { name: "Blue", fill: "#3a86ff", dark: "#1f55b5", sym: "▲" },
    { name: "Sun", fill: "#ffbe0b", dark: "#b98400", sym: "■" },
    { name: "Mint", fill: "#06c995", dark: "#03865f", sym: "◆" },
  ]
  const BASE_W = 400 // logical width (portrait)
  const MIN_H = 560 // logical height floor (landscape fallback)
  const R = 11 // marble radius
  const LINE_W = 9 // paint stroke thickness
  const HIT_R = R + LINE_W / 2
  const G_START = 520 // gravity px/s^2 for the gentle opening
  const G_END = 820
  const MAX_SPEED = 760
  const RESTITUTION = 0.38 // bounce off paint lines
  const WALL_BOUNCE = 0.6
  const FRICTION = 0.0025 // tangential loss per contact per substep
  const SUBSTEPS = 5
  const STROKE_LIFE = 3.0 // seconds after release
  const STROKE_SOLID = 1.2 // stays fully opaque this long
  const MAX_HOLD = 2.6 // a held stroke auto-releases after this
  const MIN_PT_DIST = 5 // ignore jitter smaller than this
  const SMOOTH = 0.45 // exponential smoothing factor for pointer input
  const INK_MAX = 900 // total stroke length (logical px)
  const INK_REGEN = 70 // px/s
  const INK_SCORE = 220 // refill on a correct cup
  const CUP_H = 62
  const CUP_BOTTOM_GAP = 22

  // ---------- Reactive HUD state ----------
  let screen = $state<Screen>("start")
  let score = $state(0)
  let lives = $state(3)
  let mult = $state(1)
  let inkPct = $state(1)
  let inkLow = $state(false)
  let best = $state(0)
  let newBest = $state(false)
  let paused = $state(false)
  let soundOn = $state(true)
  let hudPx = $state(0)

  let canvas = $state<HTMLCanvasElement>()
  let stage = $state<HTMLDivElement>()

  // ---------- Game state (non-reactive, mutated every frame) ----------
  let ctx: CanvasRenderingContext2D | null = null
  let W = BASE_W
  let H = 700
  let scale = 1
  let dpr = 1
  let t = 0
  let marbles: Marble[] = []
  let strokes: Stroke[] = []
  let cups: Cup[] = []
  let particles: Particle[] = []
  let texts: FloatText[] = []
  let pending: Pending | null = null
  let spawnTimer = 0
  let streak = 0
  let ink = INK_MAX
  let banner = { text: "", life: 0 }
  let nextSwap = 0
  let drewOnce = false
  let lastClick = 0
  const active = new Map<number, { stroke: Stroke; sm: Vec }>()

  // ---------- Storage ----------
  function load(key: string): string | null {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  }
  function save(key: string, val: string) {
    try {
      localStorage.setItem(key, val)
    } catch {
      /* storage unavailable */
    }
  }

  // ---------- Audio ----------
  let actx: AudioContext | null = null
  function ensureAudio() {
    if (!actx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
      if (AC) actx = new AC()
    }
    if (actx && actx.state === "suspended") void actx.resume()
  }
  function tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    slideTo = 0,
    delay = 0,
  ) {
    if (!soundOn || !actx || actx.state !== "running") return
    const now = actx.currentTime + delay
    const osc = actx.createOscillator()
    const gain = actx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur)
    osc.connect(gain).connect(actx.destination)
    osc.start(now)
    osc.stop(now + dur + 0.02)
  }
  const sfx = {
    click(strength: number) {
      tone(700 + Math.random() * 300, 0.04, "triangle", 0.03 + strength * 0.05)
    },
    chime(s: number) {
      const base = 523.25 * Math.pow(2, Math.min(s, 12) / 12)
      tone(base, 0.18, "sine", 0.18)
      tone(base * 1.5, 0.22, "sine", 0.12, 0, 0.07)
      tone(base * 2, 0.25, "triangle", 0.06, 0, 0.13)
    },
    buzz() {
      tone(150, 0.28, "sawtooth", 0.12, 70)
      tone(155, 0.28, "square", 0.05, 75)
    },
    swoosh() {
      tone(300, 0.3, "triangle", 0.06, 900)
    },
    over() {
      ;[392, 330, 262, 196].forEach((f, i) =>
        tone(f, 0.3, "triangle", 0.14, 0, i * 0.16),
      )
    },
  }

  function toggleSound() {
    soundOn = !soundOn
    save("marblePaint_sound", soundOn ? "1" : "0")
    if (soundOn) {
      ensureAudio()
      tone(660, 0.12, "sine", 0.12)
    }
  }

  // ---------- Layout helpers ----------
  const topY = () => hudPx / scale
  const mouthY = () => H - CUP_BOTTOM_GAP - CUP_H
  const slotW = () => W / cups.length
  const mouthW = () => Math.min(slotW() * 0.64, 120)
  function slotX(slot: number) {
    const sw = slotW()
    const ampMax = Math.max(0, (sw - mouthW()) / 2 - 3)
    const amp = ampMax * clamp((t - 30) / 30, 0, 1)
    const sway = amp * Math.sin(t * (0.7 + Math.min(t, 180) * 0.004))
    return sw * (slot + 0.5) + sway
  }
  // half-width of a cup's interior at a given y (walls slant inward)
  function cupHalfAt(y: number) {
    const k = clamp((y - mouthY()) / CUP_H, 0, 1)
    const mw = mouthW()
    return (mw / 2) * (1 - 0.22 * k)
  }
  function clamp(v: number, a: number, b: number) {
    return v < a ? a : v > b ? b : v
  }

  // ---------- Run control ----------
  function startGame() {
    ensureAudio()
    t = 0
    marbles = []
    strokes = []
    particles = []
    texts = []
    active.clear()
    cups = [0, 1, 2].map((c, i) => ({ color: c, slot: i, x: 0, flash: 0 }))
    cups.forEach((c) => (c.x = slotX(c.slot)))
    spawnTimer = 1.2
    pending = null
    streak = 0
    ink = INK_MAX
    nextSwap = 70
    drewOnce = false
    banner = { text: "Ready?", life: 1.4 }
    score = 0
    lives = 3
    mult = 1
    newBest = false
    paused = false
    screen = "playing"
  }

  function gameOver() {
    screen = "over"
    active.clear()
    if (score > best) {
      best = score
      newBest = true
      save("marblePaint_best", String(best))
    }
    sfx.over()
  }

  function loseLife(x: number, y: number, msg: string) {
    lives -= 1
    streak = 0
    mult = 1
    sfx.buzz()
    try {
      navigator.vibrate?.(90)
    } catch {
      /* unsupported */
    }
    texts.push({ x, y, text: msg, color: "#e63946", life: 1.3 })
    burst(x, y, "#8d99ae", 12, 160)
    if (lives <= 0) gameOver()
  }

  // ---------- Spawning / difficulty ----------
  function difficulty() {
    const r = Math.max(0, t - 10)
    return {
      gravity: t < 10 ? G_START : Math.min(G_END, G_START + r * 4),
      interval: t < 10 ? 3.2 : Math.max(0.9, 2.8 - r * 0.02),
      maxOn: t < 10 ? 1 : Math.min(8, 2 + Math.floor(r / 15)),
      rainbow: t < 20 ? 0 : 0.08,
    }
  }

  function planSpawn() {
    const d = difficulty()
    const colors = cups.map((c) => c.color)
    const color =
      Math.random() < d.rainbow
        ? -1
        : colors[Math.floor(Math.random() * colors.length)]
    const x =
      t < 10 ? W * (0.3 + Math.random() * 0.4) : 30 + Math.random() * (W - 60)
    pending = { x, color, at: t + 0.8 }
  }

  // ---------- Physics ----------
  function collideSeg(
    m: Marble,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    e: number,
  ): number {
    const abx = bx - ax
    const aby = by - ay
    const len2 = abx * abx + aby * aby
    let u = len2 > 0 ? ((m.x - ax) * abx + (m.y - ay) * aby) / len2 : 0
    u = clamp(u, 0, 1)
    const px = ax + abx * u
    const py = ay + aby * u
    let dx = m.x - px
    let dy = m.y - py
    const d2 = dx * dx + dy * dy
    if (d2 >= HIT_R * HIT_R) return 0
    const dist = Math.sqrt(d2)
    if (dist < 0.0001) {
      dx = 0
      dy = -1
    } else {
      dx /= dist
      dy /= dist
    }
    const pen = HIT_R - dist
    m.x += dx * pen
    m.y += dy * pen
    const vn = m.vx * dx + m.vy * dy
    if (vn < 0) {
      const bounce = vn < -60 ? e : 0
      m.vx -= (1 + bounce) * vn * dx
      m.vy -= (1 + bounce) * vn * dy
      const tx = -dy
      const ty = dx
      const vt = m.vx * tx + m.vy * ty
      m.vx -= vt * FRICTION * tx
      m.vy -= vt * FRICTION * ty
      m.spin = vt / R
      return -vn
    }
    return 0
  }

  function cupWalls(c: Cup): [number, number, number, number][] {
    const top = mouthY()
    const bot = top + CUP_H
    const hw = mouthW() / 2
    const hb = hw * 0.78
    return [
      [c.x - hw, top, c.x - hb, bot],
      [c.x + hw, top, c.x + hb, bot],
      [c.x - hb, bot, c.x + hb, bot],
    ]
  }

  function update(dt: number) {
    t += dt
    const d = difficulty()

    // ink regen
    ink = Math.min(INK_MAX, ink + INK_REGEN * dt)

    // twists: 4th cup, swaps
    if (cups.length === 3 && t >= 45) {
      cups.push({ color: 3, slot: 3, x: W + 80, flash: 1 })
      banner = { text: "New cup!", life: 1.6 }
      sfx.swoosh()
    }
    if (t >= 30 && t - dt < 30)
      banner = { text: "Cups on the move!", life: 1.6 }
    if (t >= nextSwap && cups.length >= 2) {
      const i = Math.floor(Math.random() * cups.length)
      let j = Math.floor(Math.random() * (cups.length - 1))
      if (j >= i) j++
      const s = cups[i].slot
      cups[i].slot = cups[j].slot
      cups[j].slot = s
      cups[i].flash = cups[j].flash = 1
      banner = { text: "Swap!", life: 1.2 }
      sfx.swoosh()
      nextSwap = t + Math.max(8, 14 - (t - 70) * 0.05)
    }
    for (const c of cups) {
      c.x += (slotX(c.slot) - c.x) * Math.min(1, dt * 5)
      c.flash = Math.max(0, c.flash - dt * 1.5)
    }

    // auto-release held strokes so they can't be held forever
    for (const [id, a] of active) {
      if (t - a.stroke.startT > MAX_HOLD) {
        a.stroke.endT = t
        const last = a.stroke.pts[a.stroke.pts.length - 1]
        const ns = newStroke(last)
        active.set(id, { stroke: ns, sm: { ...a.sm } })
      }
    }

    // spawning
    if (pending && t >= pending.at) {
      marbles.push({
        x: pending.x,
        y: topY() - R,
        vx: (Math.random() - 0.5) * 40,
        vy: 60,
        color: pending.color,
        spin: 0,
      })
      pending = null
      spawnTimer = d.interval
    }
    spawnTimer -= dt
    if (!pending && spawnTimer <= 0 && marbles.length < d.maxOn) planSpawn()

    // physics with substeps
    const h = dt / SUBSTEPS
    const live = strokes.filter((s) => strokeAge(s) < STROKE_LIFE - 0.1)
    const walls = cups.flatMap(cupWalls)
    for (let step = 0; step < SUBSTEPS; step++) {
      for (const m of marbles) {
        m.vy += d.gravity * h
        const sp = Math.hypot(m.vx, m.vy)
        if (sp > MAX_SPEED) {
          m.vx *= MAX_SPEED / sp
          m.vy *= MAX_SPEED / sp
        }
        m.x += m.vx * h
        m.y += m.vy * h
        if (m.x < R) {
          m.x = R
          m.vx = Math.abs(m.vx) * WALL_BOUNCE
        } else if (m.x > W - R) {
          m.x = W - R
          m.vx = -Math.abs(m.vx) * WALL_BOUNCE
        }
        let hit = 0
        for (const s of live) {
          if (
            m.x < s.minX - HIT_R ||
            m.x > s.maxX + HIT_R ||
            m.y < s.minY - HIT_R ||
            m.y > s.maxY + HIT_R
          )
            continue
          for (let k = 1; k < s.pts.length; k++) {
            const a = s.pts[k - 1]
            const b = s.pts[k]
            hit = Math.max(hit, collideSeg(m, a.x, a.y, b.x, b.y, RESTITUTION))
          }
        }
        for (const w of walls) {
          hit = Math.max(hit, collideSeg(m, w[0], w[1], w[2], w[3], 0.3))
        }
        if (hit > 140 && t - lastClick > 0.07) {
          lastClick = t
          sfx.click(Math.min(1, hit / 600))
        }
      }
      // marble-marble
      for (let i = 0; i < marbles.length; i++) {
        for (let j = i + 1; j < marbles.length; j++) {
          const a = marbles[i]
          const b = marbles[j]
          const dx = b.x - a.x
          const dy = b.y - a.y
          const dd = dx * dx + dy * dy
          if (dd >= 4 * R * R || dd < 0.0001) continue
          const dist = Math.sqrt(dd)
          const nx = dx / dist
          const ny = dy / dist
          const push = (2 * R - dist) / 2
          a.x -= nx * push
          a.y -= ny * push
          b.x += nx * push
          b.y += ny * push
          const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
          if (rv < 0) {
            const imp = -(1 + 0.5) * rv * 0.5
            a.vx -= imp * nx
            a.vy -= imp * ny
            b.vx += imp * nx
            b.vy += imp * ny
          }
        }
      }
    }

    // scoring
    const my = mouthY()
    marbles = marbles.filter((m) => {
      if (screen !== "playing") return true
      if (m.y > my + R) {
        const cup = cups.find((c) => Math.abs(m.x - c.x) < cupHalfAt(m.y))
        if (cup) {
          const col = COLORS[cup.color]
          if (m.color === -1 || m.color === cup.color) {
            streak += 1
            mult = Math.min(5, 1 + Math.floor(streak / 3))
            const pts = (m.color === -1 ? 25 : 10) * mult
            score += pts
            ink = Math.min(
              INK_MAX,
              ink + INK_SCORE * (m.color === -1 ? 1.4 : 1),
            )
            cup.flash = 1
            sfx.chime(streak)
            burst(m.x, my, col.fill, 22, 260)
            burst(m.x, my, "#ffffff", 8, 200)
            texts.push({
              x: cup.x,
              y: my - 18,
              text: `+${pts}${mult > 1 ? ` ×${mult}` : ""}`,
              color: col.dark,
              life: 1.1,
            })
          } else {
            loseLife(cup.x, my - 18, "Wrong cup!")
          }
          return false
        }
      }
      if (m.y > H + R * 2) {
        loseLife(clamp(m.x, 50, W - 50), H - 40, "Missed!")
        return false
      }
      return true
    })

    // strokes expire
    strokes = strokes.filter((s) => strokeAge(s) < STROKE_LIFE)

    // particles & text
    for (const p of particles) {
      p.vy += 600 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.life -= dt
    }
    particles = particles.filter((p) => p.life > 0)
    for (const tx of texts) {
      tx.y -= 40 * dt
      tx.life -= dt
    }
    texts = texts.filter((x) => x.life > 0)
    banner.life = Math.max(0, banner.life - dt)

    // HUD mirror
    const pct = Math.round((ink / INK_MAX) * 200) / 200
    if (pct !== inkPct) inkPct = pct
    const low = ink < INK_MAX * 0.12
    if (low !== inkLow) inkLow = low
  }

  function burst(x: number, y: number, color: string, n: number, sp: number) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1
      const v = sp * (0.4 + Math.random() * 0.8)
      const life = 0.5 + Math.random() * 0.5
      particles.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life,
        max: life,
        color,
        size: 2 + Math.random() * 4,
      })
    }
  }

  // ---------- Strokes / input ----------
  function strokeAge(s: Stroke) {
    return s.endT === null ? 0 : t - s.endT
  }
  function newStroke(p: Vec): Stroke {
    const s: Stroke = {
      pts: [{ ...p }],
      startT: t,
      endT: null,
      minX: p.x,
      minY: p.y,
      maxX: p.x,
      maxY: p.y,
    }
    strokes.push(s)
    return s
  }
  function addPoint(s: Stroke, p: Vec): boolean {
    const last = s.pts[s.pts.length - 1]
    const len = Math.hypot(p.x - last.x, p.y - last.y)
    if (len < MIN_PT_DIST) return true
    if (ink < len) {
      ink = 0
      return false
    }
    ink -= len
    s.pts.push({ x: p.x, y: p.y })
    s.minX = Math.min(s.minX, p.x)
    s.maxX = Math.max(s.maxX, p.x)
    s.minY = Math.min(s.minY, p.y)
    s.maxY = Math.max(s.maxY, p.y)
    return true
  }
  function toLogical(e: PointerEvent): Vec {
    const rect = canvas!.getBoundingClientRect()
    return {
      x: (e.clientX - rect.left) / scale,
      y: (e.clientY - rect.top) / scale,
    }
  }

  function onDown(e: PointerEvent) {
    ensureAudio()
    if (screen !== "playing" || paused || !canvas) return
    e.preventDefault()
    if (ink < MIN_PT_DIST) return
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      /* pointer already gone */
    }
    const p = toLogical(e)
    active.set(e.pointerId, { stroke: newStroke(p), sm: p })
    drewOnce = true
  }
  function onMove(e: PointerEvent) {
    const a = active.get(e.pointerId)
    if (!a) return
    e.preventDefault()
    const list = e.getCoalescedEvents?.() ?? []
    const evs = list.length ? list : [e]
    for (const ev of evs) {
      const p = toLogical(ev)
      a.sm.x += (p.x - a.sm.x) * SMOOTH
      a.sm.y += (p.y - a.sm.y) * SMOOTH
      if (!addPoint(a.stroke, a.sm)) {
        endPointer(e.pointerId)
        return
      }
    }
  }
  function endPointer(id: number) {
    const a = active.get(id)
    if (!a) return
    a.stroke.endT = t
    if (a.stroke.pts.length < 2) strokes = strokes.filter((s) => s !== a.stroke)
    active.delete(id)
  }
  function onUp(e: PointerEvent) {
    const a = active.get(e.pointerId)
    if (a) addPoint(a.stroke, toLogical(e))
    endPointer(e.pointerId)
  }

  function resume() {
    ensureAudio()
    paused = false
  }

  // ---------- Rendering ----------
  function symbolPath(
    c: CanvasRenderingContext2D,
    kind: number,
    x: number,
    y: number,
    s: number,
  ) {
    c.beginPath()
    if (kind === 0) {
      c.arc(x, y, s * 0.85, 0, Math.PI * 2)
    } else if (kind === 1) {
      c.moveTo(x, y - s)
      c.lineTo(x + s * 0.95, y + s * 0.7)
      c.lineTo(x - s * 0.95, y + s * 0.7)
      c.closePath()
    } else if (kind === 2) {
      c.rect(x - s * 0.75, y - s * 0.75, s * 1.5, s * 1.5)
    } else if (kind === 3) {
      c.moveTo(x, y - s)
      c.lineTo(x + s * 0.85, y)
      c.lineTo(x, y + s)
      c.lineTo(x - s * 0.85, y)
      c.closePath()
    } else {
      for (let i = 0; i < 10; i++) {
        const rr = i % 2 === 0 ? s * 1.05 : s * 0.45
        const a = -Math.PI / 2 + (i * Math.PI) / 5
        const px = x + Math.cos(a) * rr
        const py = y + Math.sin(a) * rr
        if (i === 0) c.moveTo(px, py)
        else c.lineTo(px, py)
      }
      c.closePath()
    }
  }

  function drawMarble(c: CanvasRenderingContext2D, m: Marble) {
    // shadow
    c.fillStyle = "rgba(40,40,60,0.15)"
    c.beginPath()
    c.ellipse(m.x + 3, m.y + 4, R, R * 0.9, 0, 0, Math.PI * 2)
    c.fill()
    let base: string | CanvasGradient
    if (m.color === -1) {
      const hue = (t * 120) % 360
      if (typeof c.createConicGradient === "function") {
        const g = c.createConicGradient(t * 2, m.x, m.y)
        for (let i = 0; i <= 6; i++)
          g.addColorStop(i / 6, `hsl(${(hue + i * 60) % 360},90%,60%)`)
        base = g
      } else {
        base = `hsl(${hue},90%,60%)`
      }
    } else {
      const col = COLORS[m.color]
      const g = c.createRadialGradient(
        m.x - R * 0.35,
        m.y - R * 0.4,
        R * 0.1,
        m.x,
        m.y,
        R,
      )
      g.addColorStop(0, "#ffffff")
      g.addColorStop(0.25, col.fill)
      g.addColorStop(1, col.dark)
      base = g
    }
    c.fillStyle = base
    c.beginPath()
    c.arc(m.x, m.y, R, 0, Math.PI * 2)
    c.fill()
    c.lineWidth = 1.2
    c.strokeStyle = "rgba(0,0,0,0.25)"
    c.stroke()
    // symbol
    symbolPath(c, m.color === -1 ? 4 : m.color, m.x, m.y + 0.5, R * 0.5)
    c.fillStyle = "rgba(255,255,255,0.95)"
    c.fill()
    c.lineWidth = 1
    c.strokeStyle = "rgba(0,0,0,0.35)"
    c.stroke()
    // gloss
    c.fillStyle = "rgba(255,255,255,0.75)"
    c.beginPath()
    c.ellipse(
      m.x - R * 0.38,
      m.y - R * 0.45,
      R * 0.32,
      R * 0.2,
      -0.6,
      0,
      Math.PI * 2,
    )
    c.fill()
  }

  function drawCup(c: CanvasRenderingContext2D, cup: Cup) {
    const col = COLORS[cup.color]
    const top = mouthY()
    const bot = top + CUP_H
    const hw = mouthW() / 2
    const hb = hw * 0.78
    // guide glow column
    const gl = c.createLinearGradient(0, top - 160, 0, top)
    gl.addColorStop(0, col.fill + "00")
    gl.addColorStop(1, col.fill + (cup.flash > 0 ? "55" : "22"))
    c.fillStyle = gl
    c.fillRect(cup.x - hw, top - 160, hw * 2, 160)
    // body
    c.save()
    if (cup.flash > 0) {
      c.shadowColor = col.fill
      c.shadowBlur = 24 * cup.flash
    }
    const g = c.createLinearGradient(cup.x - hw, 0, cup.x + hw, 0)
    g.addColorStop(0, col.dark)
    g.addColorStop(0.35, col.fill)
    g.addColorStop(1, col.dark)
    c.fillStyle = g
    c.beginPath()
    c.moveTo(cup.x - hw, top)
    c.lineTo(cup.x + hw, top)
    c.lineTo(cup.x + hb, bot)
    c.quadraticCurveTo(cup.x, bot + 8, cup.x - hb, bot)
    c.closePath()
    c.fill()
    c.restore()
    // inner mouth
    c.fillStyle = "rgba(0,0,0,0.28)"
    c.beginPath()
    c.ellipse(cup.x, top, hw - 3, 6, 0, 0, Math.PI * 2)
    c.fill()
    c.strokeStyle = col.dark
    c.lineWidth = 3
    c.beginPath()
    c.ellipse(cup.x, top, hw, 7, 0, 0, Math.PI * 2)
    c.stroke()
    // label symbol
    symbolPath(c, cup.color, cup.x, top + CUP_H * 0.55, 11)
    c.fillStyle = "#ffffff"
    c.fill()
    c.lineWidth = 1.5
    c.strokeStyle = "rgba(0,0,0,0.3)"
    c.stroke()
    // shine
    c.fillStyle = "rgba(255,255,255,0.25)"
    c.fillRect(cup.x - hw + 7, top + 10, 4, CUP_H - 22)
  }

  function drawStroke(c: CanvasRenderingContext2D, s: Stroke) {
    if (s.pts.length < 2) return
    const age = strokeAge(s)
    const alpha =
      age < STROKE_SOLID
        ? 1
        : clamp(1 - (age - STROKE_SOLID) / (STROKE_LIFE - STROKE_SOLID), 0, 1)
    if (alpha <= 0) return
    const path = new Path2D()
    const p = s.pts
    path.moveTo(p[0].x, p[0].y)
    for (let i = 1; i < p.length - 1; i++) {
      const mx = (p[i].x + p[i + 1].x) / 2
      const my = (p[i].y + p[i + 1].y) / 2
      path.quadraticCurveTo(p[i].x, p[i].y, mx, my)
    }
    path.lineTo(p[p.length - 1].x, p[p.length - 1].y)
    c.lineCap = "round"
    c.lineJoin = "round"
    c.strokeStyle = `rgba(43,45,66,${alpha * 0.9})`
    c.lineWidth = LINE_W
    c.stroke(path)
    c.save()
    c.translate(-1, -1.5)
    c.strokeStyle = `rgba(255,255,255,${alpha * 0.22})`
    c.lineWidth = 2.5
    c.stroke(path)
    c.restore()
  }

  function render() {
    const c = ctx
    if (!c) return
    c.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0)
    // paper
    c.fillStyle = "#fbf6ea"
    c.fillRect(0, 0, W, H)
    c.strokeStyle = "rgba(120,160,200,0.13)"
    c.lineWidth = 1
    c.beginPath()
    for (let x = 24; x < W; x += 24) {
      c.moveTo(x, 0)
      c.lineTo(x, H)
    }
    for (let y = 24; y < H; y += 24) {
      c.moveTo(0, y)
      c.lineTo(W, y)
    }
    c.stroke()
    // side walls
    c.fillStyle = "rgba(43,45,66,0.08)"
    c.fillRect(0, 0, 3, H)
    c.fillRect(W - 3, 0, 3, H)

    for (const cup of cups) drawCup(c, cup)

    // spawn telegraph
    if (pending && screen === "playing") {
      const k = clamp(1 - (pending.at - t) / 0.8, 0, 1)
      const y = topY() + 10
      const fill =
        pending.color === -1
          ? `hsl(${(t * 120) % 360},90%,60%)`
          : COLORS[pending.color].fill
      c.globalAlpha = 0.35 + 0.65 * k
      c.fillStyle = fill
      c.beginPath()
      c.moveTo(pending.x - 9, y)
      c.lineTo(pending.x + 9, y)
      c.lineTo(pending.x, y + 11)
      c.closePath()
      c.fill()
      c.globalAlpha = 1
    }

    for (const s of strokes) drawStroke(c, s)
    for (const m of marbles) drawMarble(c, m)

    for (const p of particles) {
      c.globalAlpha = clamp(p.life / p.max, 0, 1)
      c.fillStyle = p.color
      c.beginPath()
      c.arc(p.x, p.y, p.size, 0, Math.PI * 2)
      c.fill()
    }
    c.globalAlpha = 1

    c.textAlign = "center"
    c.textBaseline = "middle"
    for (const tx of texts) {
      c.globalAlpha = clamp(tx.life / 0.4, 0, 1)
      c.font = "800 20px system-ui, -apple-system, sans-serif"
      c.lineWidth = 4
      c.strokeStyle = "#fbf6ea"
      c.strokeText(tx.text, tx.x, tx.y)
      c.fillStyle = tx.color
      c.fillText(tx.text, tx.x, tx.y)
    }
    c.globalAlpha = 1

    if (banner.life > 0 && screen === "playing") {
      const k = banner.life
      const pop = 1 + Math.max(0, k - 1.1) * 0.6
      c.save()
      c.globalAlpha = clamp(k / 0.4, 0, 1)
      c.translate(W / 2, H * 0.4)
      c.scale(pop, pop)
      c.font = "900 34px system-ui, -apple-system, sans-serif"
      c.lineWidth = 7
      c.strokeStyle = "#fbf6ea"
      c.strokeText(banner.text, 0, 0)
      c.fillStyle = "#2b2d42"
      c.fillText(banner.text, 0, 0)
      c.restore()
    }

    if (screen === "playing" && !drewOnce && t > 1.5) {
      c.globalAlpha = 0.55 + 0.25 * Math.sin(t * 4)
      c.font = "700 17px system-ui, -apple-system, sans-serif"
      c.fillStyle = "#2b2d42"
      c.fillText("✏️ Draw a ramp under the marble", W / 2, H * 0.52)
      c.globalAlpha = 1
    }
  }

  // ---------- Resize ----------
  function resize() {
    if (!canvas || !stage || !ctx) return
    const cw = stage.clientWidth
    const ch = stage.clientHeight
    if (!cw || !ch) return
    dpr = Math.min(window.devicePixelRatio || 1, 3)
    scale = cw / BASE_W
    W = BASE_W
    H = ch / scale
    if (H < MIN_H) {
      scale = ch / MIN_H
      H = MIN_H
      W = cw / scale
    }
    canvas.width = Math.round(cw * dpr)
    canvas.height = Math.round(ch * dpr)
    canvas.style.width = cw + "px"
    canvas.style.height = ch + "px"
    for (const cup of cups) cup.x = slotX(cup.slot)
  }

  onMount(() => {
    best = Number(load("marblePaint_best")) || 0
    soundOn = load("marblePaint_sound") !== "0"
    ctx = canvas?.getContext("2d") ?? null
    cups = [0, 1, 2].map((c, i) => ({ color: c, slot: i, x: 0, flash: 0 }))
    resize()

    const ro = new ResizeObserver(resize)
    if (stage) ro.observe(stage)
    window.addEventListener("orientationchange", resize)

    const onVis = () => {
      if (document.hidden) {
        if (screen === "playing") paused = true
        active.clear()
      }
    }
    document.addEventListener("visibilitychange", onVis)

    let raf = 0
    let last = performance.now()
    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 1 / 30)
      last = now
      if (screen === "playing" && !paused) update(dt)
      render()
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener("orientationchange", resize)
      document.removeEventListener("visibilitychange", onVis)
      if (actx) void actx.close()
      actx = null
    }
  })
</script>

<svelte:head>
  <title>Marble Paint | Dougie's Game Hub</title>
</svelte:head>

<div class="shell">
  <div class="phone" bind:this={stage}>
    <canvas
      bind:this={canvas}
      class="play"
      onpointerdown={onDown}
      onpointermove={onMove}
      onpointerup={onUp}
      onpointercancel={(e: PointerEvent) => endPointer(e.pointerId)}
      oncontextmenu={(e: MouseEvent) => e.preventDefault()}
    ></canvas>

    <div class="hud" bind:offsetHeight={hudPx}>
      <div class="topbar">
        <a class="pill" href="/">← Hub</a>
        {#if screen === "playing"}
          <div class="stats">
            <span class="score">{score}</span>
            {#if mult > 1}<span class="mult">×{mult}</span>{/if}
            <span class="hearts" aria-label="{lives} lives left">
              {#each [0, 1, 2] as i (i)}
                <span class:lost={i >= lives}>{i < lives ? "♥" : "♡"}</span>
              {/each}
            </span>
          </div>
        {:else}
          <div class="stats title-sm">🎨 Marble Paint</div>
        {/if}
        <button
          class="pill icon"
          onclick={toggleSound}
          aria-label={soundOn ? "Mute sound" : "Unmute sound"}
          >{soundOn ? "🔊" : "🔇"}</button
        >
      </div>
      {#if screen === "playing"}
        <div class="ink" class:low={inkLow}>
          <span class="ink-label">INK</span>
          <div class="ink-track">
            <div class="ink-fill" style="width: {inkPct * 100}%"></div>
          </div>
        </div>
      {/if}
    </div>

    {#if screen === "start"}
      <div class="overlay">
        <div class="card">
          <div class="emoji">🎨</div>
          <h1>Marble Paint</h1>
          <p class="how">
            Draw lines to roll each marble into its matching cup. Lines fade
            fast!
          </p>
          <div class="legend">
            {#each COLORS as col (col.name)}
              <span style="color: {col.fill}">{col.sym}</span>
            {/each}
            <span class="rainbow">★</span>
          </div>
          <p class="sub">
            Rainbow ★ marbles fit any cup. Ink refills when you score.
          </p>
          {#if best > 0}<p class="best">Best: {best}</p>{/if}
          <button class="big" onclick={startGame}>Play</button>
        </div>
      </div>
    {:else if screen === "over"}
      <div class="overlay">
        <div class="card">
          <h2>Game over</h2>
          {#if newBest}<div class="newbest">🎉 New best! 🎉</div>{/if}
          <div class="final">{score}</div>
          <p class="best">Best: {best}</p>
          <button class="big" onclick={startGame}>Play again</button>
          <a class="link" href="/">← More games</a>
        </div>
      </div>
    {:else if paused}
      <button class="overlay resume" onclick={resume}>
        <span class="card">
          <span class="h2">Paused</span>
          <span class="sub">Tap to resume</span>
        </span>
      </button>
    {/if}
  </div>
</div>

<style>
  .shell {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100dvh;
    overflow: hidden;
    overscroll-behavior: none;
    display: flex;
    justify-content: center;
    background:
      radial-gradient(circle at 12% 20%, #ffd6e0 0 12%, transparent 30%),
      radial-gradient(circle at 88% 70%, #c9e4ff 0 14%, transparent 34%),
      radial-gradient(circle at 80% 12%, #fff1b8 0 10%, transparent 26%),
      radial-gradient(circle at 18% 85%, #c8f5e4 0 12%, transparent 30%),
      #f3ede0;
    font-family:
      system-ui,
      -apple-system,
      "Segoe UI",
      sans-serif;
    color: #2b2d42;
  }
  .phone {
    position: relative;
    width: 100%;
    max-width: 480px;
    height: 100%;
    overflow: hidden;
    background: #fbf6ea;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  @media (min-width: 520px) {
    .phone {
      box-shadow:
        0 0 0 1px rgba(43, 45, 66, 0.08),
        0 20px 60px rgba(43, 45, 66, 0.25);
    }
  }
  .play {
    position: absolute;
    inset: 0;
    display: block;
    touch-action: none;
    cursor: crosshair;
  }
  .hud {
    position: absolute;
    z-index: 2;
    top: 0;
    left: 0;
    right: 0;
    padding: calc(env(safe-area-inset-top) + 6px) 10px 6px;
    background: linear-gradient(
      rgba(251, 246, 234, 0.92),
      rgba(251, 246, 234, 0.6)
    );
    pointer-events: none;
  }
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 44px;
  }
  .pill {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 40px;
    min-width: 44px;
    padding: 0 14px;
    border-radius: 999px;
    border: 2px solid rgba(43, 45, 66, 0.15);
    background: #fff;
    color: #2b2d42;
    font-weight: 700;
    font-size: 15px;
    text-decoration: none;
    cursor: pointer;
  }
  .pill.icon {
    padding: 0 10px;
    font-size: 18px;
  }
  .stats {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 800;
  }
  .title-sm {
    font-size: 17px;
  }
  .score {
    font-size: 26px;
    font-variant-numeric: tabular-nums;
  }
  .mult {
    background: #ffbe0b;
    color: #2b2d42;
    border-radius: 8px;
    padding: 1px 7px;
    font-size: 15px;
  }
  .hearts {
    color: #ef476f;
    font-size: 22px;
    letter-spacing: 1px;
  }
  .hearts .lost {
    color: #b8b2a7;
  }
  .ink {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 4px;
  }
  .ink-label {
    font-size: 12px;
    font-weight: 900;
    letter-spacing: 1px;
  }
  .ink-track {
    flex: 1;
    height: 12px;
    border-radius: 999px;
    background: rgba(43, 45, 66, 0.12);
    overflow: hidden;
  }
  .ink-fill {
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, #3a86ff, #8338ec);
    transition: width 0.1s linear;
  }
  .ink.low .ink-fill {
    background: #e63946;
  }
  .ink.low .ink-label {
    color: #e63946;
    animation: blink 0.6s infinite alternate;
  }
  @keyframes blink {
    to {
      opacity: 0.3;
    }
  }
  .overlay {
    position: absolute;
    z-index: 1;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: rgba(251, 246, 234, 0.55);
    backdrop-filter: blur(2px);
    border: 0;
    font: inherit;
    color: inherit;
  }
  .resume {
    cursor: pointer;
    width: 100%;
  }
  .card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    width: 100%;
    max-width: 340px;
    padding: 26px 22px;
    border-radius: 24px;
    background: #fff;
    box-shadow: 0 12px 40px rgba(43, 45, 66, 0.2);
    text-align: center;
  }
  .emoji {
    font-size: 48px;
    line-height: 1;
  }
  h1 {
    margin: 0;
    font-size: 38px;
    font-weight: 900;
    letter-spacing: -0.5px;
  }
  h2,
  .h2 {
    margin: 0;
    font-size: 30px;
    font-weight: 900;
  }
  .how {
    margin: 0;
    font-size: 16px;
    line-height: 1.4;
  }
  .sub {
    margin: 0;
    font-size: 14px;
    opacity: 0.7;
  }
  .legend {
    display: flex;
    gap: 14px;
    font-size: 26px;
  }
  .rainbow {
    background: linear-gradient(
      90deg,
      #ff5a5f,
      #ffbe0b,
      #06c995,
      #3a86ff,
      #8338ec
    );
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  .best {
    margin: 0;
    font-weight: 700;
  }
  .final {
    font-size: 56px;
    font-weight: 900;
    line-height: 1;
  }
  .newbest {
    font-weight: 900;
    font-size: 20px;
    color: #8338ec;
    animation: pop 0.6s ease-in-out infinite alternate;
  }
  @keyframes pop {
    to {
      transform: scale(1.12);
    }
  }
  .big {
    width: 100%;
    min-height: 56px;
    margin-top: 6px;
    border: 0;
    border-radius: 16px;
    background: linear-gradient(135deg, #ff5a5f, #8338ec);
    color: #fff;
    font-size: 22px;
    font-weight: 900;
    cursor: pointer;
    box-shadow: 0 6px 0 #5a24a8;
  }
  .big:active {
    transform: translateY(3px);
    box-shadow: 0 3px 0 #5a24a8;
  }
  .link {
    display: inline-flex;
    align-items: center;
    min-height: 48px;
    color: #2b2d42;
    font-weight: 700;
    text-decoration: none;
  }
</style>
