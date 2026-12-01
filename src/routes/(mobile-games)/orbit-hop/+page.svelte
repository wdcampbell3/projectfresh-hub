<script lang="ts">
  import { onMount } from "svelte"

  type Screen = "menu" | "playing" | "dying" | "over"
  type Mode = "orbit" | "settle" | "flight" | "dead"

  interface Arc {
    start: number
    len: number
  }
  interface Rock {
    a: number
    o: number
    s: number
  }
  interface Planet {
    id: number
    x: number
    y: number
    baseX: number
    r: number
    orbitR: number
    capR: number
    omega: number
    dir: 1 | -1
    hue: number
    driftA: number
    driftS: number
    driftP: number
    ringR: number
    arcs: Arc[]
    rocks: Rock[]
    ringSpin: number
    ringRot: number
    deco: boolean
    tilt: number
    pulse: number
  }
  interface Hole {
    x: number
    y: number
    spin: number
  }
  interface Dust {
    x: number
    y: number
    ph: number
    taken: boolean
  }
  interface Particle {
    x: number
    y: number
    vx: number
    vy: number
    life: number
    max: number
    size: number
    hue: number
    light: number
  }
  interface Popup {
    x: number
    y: number
    text: string
    life: number
    hue: number
  }
  interface Star {
    x: number
    y: number
    size: number
    tw: number
  }

  // ---- Tuning ----
  const W = 400 // logical width; height adapts to the aspect ratio
  const SHIP_SPEED = 330 // px/s, constant in flight
  const SETTLE_TIME = 0.35 // s to ease from capture radius down to orbit
  const MAX_FLIGHT = 2.2 // s before the ship counts as lost
  const HOLE_K = 1.1e6 // black hole pull strength
  const HOLE_RANGE = 170 // black hole influence radius
  const HOLE_HORIZON = 13 // fly inside this and you are gone
  const DUST_R = 14 // stardust pickup radius
  const TUTORIAL_LAUNCHES = 2 // full trajectory preview for this many launches
  const CAM_ANCHOR = 0.68 // current planet sits this far down the screen
  const BEST_KEY = "orbitHop_best"
  const SOUND_KEY = "orbitHop_sound"
  const HUES = [190, 280, 320, 160, 30, 210, 50, 340]

  // ---- UI state ----
  let screen = $state<Screen>("menu")
  let score = $state(0)
  let hops = $state(0)
  let best = $state(0)
  let newBest = $state(false)
  let soundOn = $state(true)
  let paused = $state(false)
  let deathReason = $state("")

  let playEl: HTMLDivElement
  let canvas: HTMLCanvasElement

  // ---- Game state (not reactive, mutated every frame) ----
  let ctx: CanvasRenderingContext2D | null = null
  let H = 700
  let planets: Planet[] = []
  let holes: Hole[] = []
  let dust: Dust[] = []
  let particles: Particle[] = []
  let popups: Popup[] = []
  let stars: Star[][] = []
  let camY = 0
  let shake = 0
  let flash = 0
  let flashHue = 0
  let time = 0
  let overLockUntil = 0

  let mode: Mode = "orbit"
  let cur: Planet
  let origin: Planet | null = null
  let angle = 0
  let radius = 0
  let settleT = 0
  let settleFrom = 0
  let sx = 0
  let sy = 0
  let vx = 0
  let vy = 0
  let flightT = 0
  let maxIndex = 0
  let combo = 0
  let launches = 0
  let deathTimer = 0
  let emitAcc = 0

  // ---- Helpers ----
  const rand = (a: number, b: number) => a + Math.random() * (b - a)
  const diff = (i: number) => Math.min(1, i / 45)
  const mod = (a: number, n: number) => ((a % n) + n) % n
  const TAU = Math.PI * 2

  function loadBest() {
    try {
      best = Number(localStorage.getItem(BEST_KEY)) || 0
      soundOn = localStorage.getItem(SOUND_KEY) !== "0"
    } catch {
      /* storage unavailable */
    }
  }
  function save(key: string, value: string) {
    try {
      localStorage.setItem(key, value)
    } catch {
      /* storage unavailable */
    }
  }

  // ---- Audio ----
  let actx: AudioContext | null = null
  let noiseBuf: AudioBuffer | null = null

  function ensureAudio() {
    try {
      if (!actx) {
        const Ctor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext
        if (!Ctor) return
        actx = new Ctor()
        noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate)
        const data = noiseBuf.getChannelData(0)
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      }
      if (actx.state === "suspended") void actx.resume()
    } catch {
      actx = null
    }
  }

  function tone(
    f0: number,
    f1: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    delay = 0,
  ) {
    if (!soundOn || !actx) return
    const t = actx.currentTime + delay
    const o = actx.createOscillator()
    const g = actx.createGain()
    o.type = type
    o.frequency.setValueAtTime(f0, t)
    o.frequency.exponentialRampToValueAtTime(f1, t + dur)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(actx.destination)
    o.start(t)
    o.stop(t + dur + 0.05)
  }

  function noise(
    dur: number,
    type: BiquadFilterType,
    f0: number,
    f1: number,
    vol: number,
  ) {
    if (!soundOn || !actx || !noiseBuf) return
    const t = actx.currentTime
    const src = actx.createBufferSource()
    src.buffer = noiseBuf
    const f = actx.createBiquadFilter()
    f.type = type
    f.Q.value = 1.2
    f.frequency.setValueAtTime(f0, t)
    f.frequency.exponentialRampToValueAtTime(f1, t + dur)
    const g = actx.createGain()
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    src.connect(f).connect(g).connect(actx.destination)
    src.start(t)
    src.stop(t + dur + 0.05)
  }

  const sfxLaunch = () => noise(0.28, "bandpass", 350, 1900, 0.35)
  function sfxCapture(step: number, perfect: boolean) {
    const f = 440 * Math.pow(2, Math.min(step, 18) / 12)
    tone(f, f, 0.45, "sine", 0.18)
    tone(f * 1.5, f * 1.5, 0.35, "triangle", 0.07, 0.06)
    if (perfect) tone(f * 2, f * 2.02, 0.4, "sine", 0.08, 0.12)
  }
  const sfxDust = () => tone(900, 1500, 0.08, "triangle", 0.12)
  function sfxBoom() {
    noise(0.7, "lowpass", 1400, 80, 0.6)
    tone(140, 38, 0.6, "sine", 0.35)
  }

  // ---- World generation ----
  function makePlanet(id: number): Planet {
    const d = diff(id)
    const r = id === 0 ? 24 : rand(13, 27)
    const orbitR = r + rand(14, 19)
    const capR =
      id === 0
        ? orbitR + 55
        : orbitR + Math.max(28, rand(48, 60) * (1 - 0.5 * d))
    const p: Planet = {
      id,
      x: W / 2,
      y: 0,
      baseX: W / 2,
      r,
      orbitR,
      capR,
      omega: id === 0 ? 1.6 : rand(1.5, 2.0) + d * rand(0.3, 1.2),
      dir: id === 0 ? 1 : Math.random() < 0.5 ? 1 : -1,
      hue: HUES[id % HUES.length] + rand(-12, 12),
      driftA: 0,
      driftS: 0,
      driftP: rand(0, TAU),
      ringR: 0,
      arcs: [],
      rocks: [],
      ringSpin: 0,
      ringRot: 0,
      deco: id > 0 && Math.random() < 0.35,
      tilt: rand(-0.5, 0.5),
      pulse: 0,
    }
    if (id >= 4 && Math.random() < 0.2 + 0.4 * d) {
      p.driftA = rand(25, 50 + 30 * d)
      p.driftS = rand(0.5, 1.0 + 0.3 * d)
    }
    if (id >= 6 && Math.random() < 0.2 + 0.35 * d) {
      p.ringR = orbitR + (capR - orbitR) * 0.45
      const cover = rand(0.3, 0.42 + 0.12 * d) * TAU
      const a0 = rand(0, TAU)
      p.arcs =
        Math.random() < 0.5
          ? [{ start: a0, len: cover }]
          : [
              { start: a0, len: cover / 2 },
              { start: a0 + Math.PI, len: cover / 2 },
            ]
      for (const arc of p.arcs) {
        const n = Math.ceil((arc.len * p.ringR) / 6)
        for (let k = 0; k <= n; k++)
          p.rocks.push({
            a: arc.start + (arc.len * k) / n,
            o: rand(-3, 3),
            s: rand(1.6, 3),
          })
      }
      p.ringSpin = rand(0.3, 0.7) * (Math.random() < 0.5 ? 1 : -1)
    }
    return p
  }

  function spawnNext() {
    const prev = planets[planets.length - 1]
    const id = prev.id + 1
    const p = makePlanet(id)
    const d = diff(id)
    const margin = p.r + p.driftA + 16
    let placed = false
    for (let tries = 0; tries < 40 && !placed; tries++) {
      const gap = rand(190 + 60 * d, 240 + 90 * d) + tries * 3
      const x = id === 1 ? W / 2 + rand(-60, 60) : rand(margin, W - margin)
      const y = prev.y - gap
      const dist = Math.hypot(x - prev.baseX, y - prev.y)
      const clear = dist - p.capR - prev.capR - p.driftA - prev.driftA
      if (clear >= 30 + 20 * d) {
        p.baseX = p.x = x
        p.y = y
        placed = true
      }
    }
    if (!placed) {
      p.driftA = 0
      p.baseX = p.x = W / 2
      p.y = prev.y - (p.capR + prev.capR + prev.driftA + 60)
    }
    planets.push(p)

    const mx = (prev.baseX + p.baseX) / 2
    const my = (prev.y + p.y) / 2
    const lx = p.baseX - prev.baseX
    const ly = p.y - prev.y
    const ll = Math.hypot(lx, ly) || 1
    const nx = -ly / ll
    const ny = lx / ll

    if (id >= 8 && Math.random() < 0.15 + 0.2 * d) {
      const side = Math.random() < 0.5 ? 1 : -1
      const off = rand(75, 110) * side
      const hx = mx + nx * off
      const hy = my + ny * off
      const ok =
        hx > 30 &&
        hx < W - 30 &&
        Math.hypot(hx - prev.baseX, hy - prev.y) >
          prev.capR + prev.driftA + 50 &&
        Math.hypot(hx - p.baseX, hy - p.y) > p.capR + p.driftA + 50
      if (ok) holes.push({ x: hx, y: hy, spin: rand(0, TAU) })
    }

    if (Math.random() < 0.65) {
      const n = 3 + Math.floor(Math.random() * 3)
      const ang = rand(0, TAU)
      const cx = mx + nx * rand(-60, 60)
      const cy = my + ny * rand(-60, 60)
      for (let k = 0; k < n; k++) {
        const x = cx + Math.cos(ang) * (k - n / 2) * 20
        const y = cy + Math.sin(ang) * (k - n / 2) * 20
        if (x < 15 || x > W - 15) continue
        const nearPlanet = [prev, p].some(
          (q) => Math.hypot(x - q.baseX, y - q.y) < q.capR + q.driftA + 10,
        )
        const nearHole = holes.some((h) => Math.hypot(x - h.x, y - h.y) < 40)
        if (!nearPlanet && !nearHole)
          dust.push({ x, y, ph: rand(0, TAU), taken: false })
      }
    }
  }

  function resetWorld() {
    planets = []
    holes = []
    dust = []
    particles = []
    popups = []
    const p0 = makePlanet(0)
    planets.push(p0)
    cur = p0
    origin = null
    angle = Math.PI
    radius = p0.orbitR
    mode = "orbit"
    maxIndex = 0
    combo = 0
    launches = 0
    flash = 0
    shake = 0
    camY = p0.y - CAM_ANCHOR * H
    score = 0
    hops = 0
    newBest = false
    worldMaintenance()
  }

  function worldMaintenance() {
    while (planets[planets.length - 1].y > camY - 450) spawnNext()
    const limit = camY + H + 300
    planets = planets.filter((p) => p.y < limit || p === cur || p === origin)
    holes = holes.filter((h) => h.y < limit)
    dust = dust.filter((d) => d.y < limit && !d.taken)
  }

  // ---- Physics ----
  function bend(x: number, y: number, dt: number, v: { x: number; y: number }) {
    for (const h of holes) {
      const dx = h.x - x
      const dy = h.y - y
      const d2 = dx * dx + dy * dy
      if (d2 > HOLE_RANGE * HOLE_RANGE) continue
      const d = Math.sqrt(d2) || 1
      const a = HOLE_K / Math.max(d2, 400)
      v.x += (dx / d) * a * dt
      v.y += (dy / d) * a * dt
    }
    const s = Math.hypot(v.x, v.y) || 1
    v.x = (v.x / s) * SHIP_SPEED
    v.y = (v.y / s) * SHIP_SPEED
  }

  function hitsRing(p: Planet, x: number, y: number) {
    if (!p.arcs.length) return false
    const d = Math.hypot(x - p.x, y - p.y)
    if (Math.abs(d - p.ringR) > 5) return false
    const a = Math.atan2(y - p.y, x - p.x) - p.ringRot
    return p.arcs.some((arc) => mod(a - arc.start, TAU) < arc.len)
  }

  function tangent() {
    return {
      x: cur.dir * -Math.sin(angle) * SHIP_SPEED,
      y: cur.dir * Math.cos(angle) * SHIP_SPEED,
    }
  }

  function launch() {
    if (mode !== "orbit" && mode !== "settle") return
    const v = tangent()
    vx = v.x
    vy = v.y
    origin = cur
    mode = "flight"
    flightT = 0
    launches++
    sfxLaunch()
    for (let i = 0; i < 12; i++)
      spawnParticle(
        sx,
        sy,
        -vx * 0.3 + rand(-60, 60),
        -vy * 0.3 + rand(-60, 60),
        0.4,
        2,
        190,
        70,
      )
  }

  function capture(p: Planet, dist: number) {
    mode = "settle"
    cur = p
    origin = null
    angle = Math.atan2(sy - p.y, sx - p.x)
    settleFrom = dist
    settleT = 0
    p.pulse = 0.5
    const perfect = dist < p.orbitR + (p.capR - p.orbitR) * 0.4
    if (p.id > maxIndex) {
      const gained = p.id - maxIndex
      maxIndex = p.id
      hops = maxIndex
      let pts = 10 * gained
      if (perfect) {
        combo++
        pts += 5 * combo
        addPopup(
          p.x,
          p.y - p.capR - 4,
          combo > 1 ? `PERFECT ×${combo}` : "PERFECT",
          50,
        )
      } else combo = 0
      score += pts
      addPopup(p.x, p.y - p.r - 18, `+${pts}`, p.hue)
      sfxCapture(hops, perfect)
      flash = perfect ? 0.35 : 0.2
    } else {
      sfxCapture(0, false)
      flash = 0.12
    }
    flashHue = p.hue
    for (let i = 0; i < 30; i++) {
      const a = rand(0, TAU)
      const s = rand(60, 160)
      spawnParticle(
        sx,
        sy,
        Math.cos(a) * s,
        Math.sin(a) * s,
        0.6,
        2.2,
        p.hue,
        70,
      )
    }
  }

  function die(reason: string) {
    if (mode === "dead") return
    mode = "dead"
    deathReason = reason
    screen = "dying"
    deathTimer = 1.0
    shake = 14
    flash = 0.4
    flashHue = 10
    sfxBoom()
    try {
      navigator.vibrate?.(150)
    } catch {
      /* unsupported */
    }
    for (let i = 0; i < 70; i++) {
      const a = rand(0, TAU)
      const s = rand(40, 260)
      spawnParticle(
        sx,
        sy,
        Math.cos(a) * s,
        Math.sin(a) * s,
        rand(0.5, 1.2),
        rand(1.5, 3.5),
        rand(10, 50),
        rand(50, 75),
      )
    }
  }

  function gameOver() {
    screen = "over"
    overLockUntil = performance.now() + 500
    if (score > best) {
      best = score
      newBest = true
      save(BEST_KEY, String(best))
    }
  }

  function spawnParticle(
    x: number,
    y: number,
    pvx: number,
    pvy: number,
    life: number,
    size: number,
    hue: number,
    light: number,
  ) {
    if (particles.length > 500) particles.shift()
    particles.push({
      x,
      y,
      vx: pvx,
      vy: pvy,
      life,
      max: life,
      size,
      hue,
      light,
    })
  }

  function addPopup(x: number, y: number, text: string, hue: number) {
    popups.push({ x, y, text, life: 1, hue })
  }

  function updateShip(dt: number) {
    if (mode === "dead") return
    if (mode === "orbit" || mode === "settle") {
      angle += cur.dir * cur.omega * dt
      if (mode === "settle") {
        settleT += dt
        const k = Math.min(1, settleT / SETTLE_TIME)
        const e = 1 - Math.pow(1 - k, 3)
        radius = settleFrom + (cur.orbitR - settleFrom) * e
        if (k >= 1) mode = "orbit"
      } else radius = cur.orbitR
      sx = cur.x + Math.cos(angle) * radius
      sy = cur.y + Math.sin(angle) * radius
      emitAcc += dt * 18
    } else {
      flightT += dt
      const steps = Math.max(1, Math.ceil((SHIP_SPEED * dt) / 4))
      const h = dt / steps
      const v = { x: vx, y: vy }
      for (let s = 0; s < steps && mode === "flight"; s++) {
        bend(sx, sy, h, v)
        sx += v.x * h
        sy += v.y * h
        for (const hole of holes)
          if (Math.hypot(sx - hole.x, sy - hole.y) < HOLE_HORIZON)
            return die("Swallowed by a black hole")
        if (origin && hitsRing(origin, sx, sy))
          return die("Smashed into the asteroid belt")
        for (const dd of dust) {
          if (!dd.taken && Math.hypot(sx - dd.x, sy - dd.y) < DUST_R) {
            dd.taken = true
            score += 2
            addPopup(dd.x, dd.y - 8, "+2", 50)
            sfxDust()
            for (let i = 0; i < 8; i++)
              spawnParticle(
                dd.x,
                dd.y,
                rand(-80, 80),
                rand(-80, 80),
                0.4,
                1.6,
                50,
                75,
              )
          }
        }
        for (const p of planets) {
          if (p === origin) continue
          const d = Math.hypot(sx - p.x, sy - p.y)
          if (d < p.capR) {
            capture(p, d)
            break
          }
        }
      }
      vx = v.x
      vy = v.y
      if (mode === "flight") {
        const lost =
          sx < -25 ||
          sx > W + 25 ||
          sy > camY + H + 25 ||
          sy < camY - 60 ||
          flightT > MAX_FLIGHT
        if (lost) die("Lost in the void")
      }
      emitAcc += dt * 90
    }
    const heading =
      mode === "flight" ? Math.atan2(vy, vx) : angle + (cur.dir * Math.PI) / 2
    while (emitAcc >= 1) {
      emitAcc--
      const bx = sx - Math.cos(heading) * 6
      const by = sy - Math.sin(heading) * 6
      const fast = mode === "flight"
      spawnParticle(
        bx,
        by,
        -Math.cos(heading) * (fast ? 60 : 20) + rand(-15, 15),
        -Math.sin(heading) * (fast ? 60 : 20) + rand(-15, 15),
        fast ? 0.5 : 0.35,
        fast ? 2 : 1.3,
        fast ? rand(180, 200) : 200,
        fast ? 65 : 55,
      )
    }
  }

  function update(dt: number) {
    time += dt
    for (const p of planets) {
      if (p.driftA)
        p.x = p.baseX + p.driftA * Math.sin(time * p.driftS + p.driftP)
      if (p.arcs.length) p.ringRot += p.ringSpin * dt
      p.pulse = Math.max(0, p.pulse - dt)
    }
    for (const h of holes) h.spin += dt * 2.5
    updateShip(dt)

    for (const pt of particles) {
      pt.life -= dt
      pt.x += pt.vx * dt
      pt.y += pt.vy * dt
      const drag = Math.exp(-2 * dt)
      pt.vx *= drag
      pt.vy *= drag
    }
    particles = particles.filter((pt) => pt.life > 0)
    for (const pp of popups) {
      pp.life -= dt
      pp.y -= 30 * dt
    }
    popups = popups.filter((pp) => pp.life > 0)

    let target = cur.y - CAM_ANCHOR * H
    if (mode === "flight" || mode === "dead")
      target = Math.min(target, sy - 0.45 * H)
    camY += (target - camY) * (1 - Math.exp(-3.5 * dt))
    shake *= Math.exp(-6 * dt)
    flash = Math.max(0, flash - dt * 1.6)

    worldMaintenance()

    if (screen === "dying") {
      deathTimer -= dt
      if (deathTimer <= 0) gameOver()
    }
  }

  // ---- Rendering ----
  function simulatePreview() {
    const pts: { x: number; y: number }[] = []
    let x = sx
    let y = sy
    const v = tangent()
    const h = 1 / 60
    for (let i = 1; i <= 80; i++) {
      bend(x, y, h, v)
      x += v.x * h
      y += v.y * h
      if (i % 4 === 0) pts.push({ x, y })
      if (holes.some((hl) => Math.hypot(x - hl.x, y - hl.y) < HOLE_HORIZON))
        return { pts, hit: false }
      if (
        planets.some((p) => p !== cur && Math.hypot(x - p.x, y - p.y) < p.capR)
      )
        return { pts, hit: true }
    }
    return { pts, hit: false }
  }

  function drawBackground(c: CanvasRenderingContext2D) {
    c.fillStyle = "#05030f"
    c.fillRect(0, 0, W, H)
    const R = 260
    const blobs = [
      { x: W * 0.2, y: 120, hue: 275 },
      { x: W * 0.85, y: 520, hue: 200 },
    ]
    for (const b of blobs) {
      const y = mod(b.y - camY * 0.04, H + 2 * R) - R
      const g = c.createRadialGradient(b.x, y, 0, b.x, y, R)
      g.addColorStop(0, `hsla(${b.hue}, 80%, 40%, 0.22)`)
      g.addColorStop(1, `hsla(${b.hue}, 80%, 30%, 0)`)
      c.fillStyle = g
      c.fillRect(0, 0, W, H)
    }
    const factors = [0.08, 0.2, 0.42]
    stars.forEach((layer, li) => {
      for (const s of layer) {
        const y = mod(s.y - camY * factors[li], H)
        c.globalAlpha =
          0.45 + 0.4 * Math.sin(time * 2 + s.tw) * (li === 2 ? 1 : 0.4)
        c.fillStyle = li === 2 ? "#dff6ff" : "#a9b8ff"
        c.fillRect(s.x, y, s.size, s.size)
      }
    })
    c.globalAlpha = 1
  }

  function drawPlanet(c: CanvasRenderingContext2D, p: Planet, home: boolean) {
    if (!home) {
      const g = c.createRadialGradient(p.x, p.y, p.orbitR, p.x, p.y, p.capR)
      g.addColorStop(0, `hsla(${p.hue}, 90%, 60%, 0)`)
      g.addColorStop(1, `hsla(${p.hue}, 90%, 60%, 0.08)`)
      c.fillStyle = g
      c.beginPath()
      c.arc(p.x, p.y, p.capR, 0, TAU)
      c.fill()
      c.setLineDash([4, 7])
      c.lineDashOffset = -time * 18 * p.dir
      c.strokeStyle = `hsla(${p.hue}, 90%, 70%, 0.45)`
      c.lineWidth = 1.5
      c.stroke()
      c.setLineDash([])
    } else {
      c.strokeStyle = `hsla(${p.hue}, 90%, 75%, 0.14)`
      c.lineWidth = 1
      c.beginPath()
      c.arc(p.x, p.y, p.orbitR, 0, TAU)
      c.stroke()
    }

    if (p.arcs.length) {
      c.strokeStyle = "hsla(20, 95%, 55%, 0.2)"
      c.lineWidth = 10
      for (const arc of p.arcs) {
        c.beginPath()
        c.arc(
          p.x,
          p.y,
          p.ringR,
          arc.start + p.ringRot,
          arc.start + p.ringRot + arc.len,
        )
        c.stroke()
      }
      c.fillStyle = "#b9a48f"
      for (const rk of p.rocks) {
        const a = rk.a + p.ringRot
        c.beginPath()
        c.arc(
          p.x + Math.cos(a) * (p.ringR + rk.o),
          p.y + Math.sin(a) * (p.ringR + rk.o),
          rk.s,
          0,
          TAU,
        )
        c.fill()
      }
    }

    if (p.deco) {
      c.strokeStyle = `hsla(${p.hue + 40}, 90%, 72%, 0.6)`
      c.lineWidth = 2.5
      c.beginPath()
      c.ellipse(p.x, p.y, p.r * 1.85, p.r * 0.5, p.tilt, Math.PI, TAU)
      c.stroke()
    }

    c.shadowBlur = 24
    c.shadowColor = `hsl(${p.hue}, 100%, 60%)`
    const bg = c.createRadialGradient(
      p.x - p.r * 0.35,
      p.y - p.r * 0.35,
      p.r * 0.1,
      p.x,
      p.y,
      p.r,
    )
    bg.addColorStop(0, `hsl(${p.hue}, 100%, 82%)`)
    bg.addColorStop(0.5, `hsl(${p.hue}, 80%, 52%)`)
    bg.addColorStop(1, `hsl(${p.hue + 30}, 70%, 20%)`)
    c.fillStyle = bg
    c.beginPath()
    c.arc(p.x, p.y, p.r, 0, TAU)
    c.fill()
    c.shadowBlur = 0

    if (p.deco) {
      c.strokeStyle = `hsla(${p.hue + 40}, 90%, 72%, 0.75)`
      c.lineWidth = 2.5
      c.beginPath()
      c.ellipse(p.x, p.y, p.r * 1.85, p.r * 0.5, p.tilt, 0, Math.PI)
      c.stroke()
    }

    if (p.pulse > 0) {
      const k = 1 - p.pulse / 0.5
      c.strokeStyle = `hsla(${p.hue}, 100%, 75%, ${p.pulse * 2})`
      c.lineWidth = 3
      c.beginPath()
      c.arc(p.x, p.y, p.orbitR + k * 70, 0, TAU)
      c.stroke()
    }
  }

  function drawHole(c: CanvasRenderingContext2D, h: Hole) {
    const g = c.createRadialGradient(h.x, h.y, 0, h.x, h.y, HOLE_RANGE * 0.75)
    g.addColorStop(0, "hsla(285, 90%, 50%, 0.22)")
    g.addColorStop(1, "hsla(285, 90%, 40%, 0)")
    c.fillStyle = g
    c.beginPath()
    c.arc(h.x, h.y, HOLE_RANGE * 0.75, 0, TAU)
    c.fill()
    c.lineWidth = 3
    for (let i = 0; i < 3; i++) {
      const a = h.spin + (i * TAU) / 3
      c.strokeStyle =
        i % 2 ? "hsla(320, 100%, 65%, 0.75)" : "hsla(30, 100%, 60%, 0.75)"
      c.beginPath()
      c.arc(h.x, h.y, HOLE_HORIZON + 6 + i * 3, a, a + 2.2)
      c.stroke()
    }
    c.shadowBlur = 16
    c.shadowColor = "#c56bff"
    c.fillStyle = "#000"
    c.beginPath()
    c.arc(h.x, h.y, HOLE_HORIZON, 0, TAU)
    c.fill()
    c.shadowBlur = 0
    c.strokeStyle = "rgba(255,220,255,0.6)"
    c.lineWidth = 1
    c.stroke()
  }

  function drawShip(c: CanvasRenderingContext2D) {
    const heading =
      mode === "flight" ? Math.atan2(vy, vx) : angle + (cur.dir * Math.PI) / 2
    c.save()
    c.translate(sx, sy)
    c.rotate(heading)
    if (mode === "flight") {
      c.fillStyle = `hsla(${rand(20, 50)}, 100%, 60%, 0.9)`
      c.beginPath()
      c.moveTo(-4, 3)
      c.lineTo(-11 - rand(0, 5), 0)
      c.lineTo(-4, -3)
      c.fill()
    }
    c.shadowBlur = 12
    c.shadowColor = "#7df9ff"
    c.fillStyle = "#eafcff"
    c.beginPath()
    c.moveTo(9, 0)
    c.lineTo(-6, 5.5)
    c.lineTo(-3, 0)
    c.lineTo(-6, -5.5)
    c.closePath()
    c.fill()
    c.restore()
  }

  function render() {
    const c = ctx
    if (!c) return
    drawBackground(c)

    c.save()
    const kx = shake > 0.3 ? rand(-shake, shake) : 0
    const ky = shake > 0.3 ? rand(-shake, shake) : 0
    c.translate(kx, -camY + ky)

    for (const d of dust) {
      if (d.taken) continue
      const y = d.y + Math.sin(time * 2 + d.ph) * 3
      c.shadowBlur = 10
      c.shadowColor = "#ffe27a"
      c.fillStyle = "#fff3b8"
      c.save()
      c.translate(d.x, y)
      c.rotate(time + d.ph)
      c.fillRect(-3, -3, 6, 6)
      c.restore()
    }
    c.shadowBlur = 0

    for (const h of holes) drawHole(c, h)
    const homeId = mode === "flight" && origin ? origin.id : cur.id
    for (const p of planets) drawPlanet(c, p, p.id === homeId)

    if (screen === "playing" && (mode === "orbit" || mode === "settle")) {
      if (launches < TUTORIAL_LAUNCHES) {
        const { pts, hit } = simulatePreview()
        c.fillStyle = hit ? "rgba(140,255,190,0.8)" : "rgba(255,255,255,0.45)"
        for (const pt of pts) {
          c.beginPath()
          c.arc(pt.x, pt.y, 1.8, 0, TAU)
          c.fill()
        }
      } else {
        const t = tangent()
        c.fillStyle = "rgba(255,255,255,0.35)"
        for (let i = 1; i <= 3; i++) {
          c.beginPath()
          c.arc(
            sx + (t.x / SHIP_SPEED) * i * 10,
            sy + (t.y / SHIP_SPEED) * i * 10,
            1.4,
            0,
            TAU,
          )
          c.fill()
        }
      }
    }

    c.globalCompositeOperation = "lighter"
    for (const pt of particles) {
      const a = pt.life / pt.max
      c.fillStyle = `hsla(${pt.hue}, 100%, ${pt.light}%, ${a})`
      c.beginPath()
      c.arc(pt.x, pt.y, pt.size * (0.5 + a * 0.5), 0, TAU)
      c.fill()
    }
    c.globalCompositeOperation = "source-over"

    if (mode !== "dead") drawShip(c)

    c.textAlign = "center"
    c.font = "bold 15px system-ui, sans-serif"
    for (const pp of popups) {
      c.fillStyle = `hsla(${pp.hue}, 100%, 75%, ${Math.min(1, pp.life * 1.5)})`
      c.fillText(pp.text, pp.x, pp.y)
    }
    c.restore()

    if (flash > 0) {
      c.fillStyle = `hsla(${flashHue}, 100%, 70%, ${flash * 0.35})`
      c.fillRect(0, 0, W, H)
    }
  }

  // ---- Lifecycle & input ----
  function resize() {
    if (!playEl || !canvas) return
    const cssW = playEl.clientWidth || 1
    const cssH = playEl.clientHeight || 1
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    canvas.width = Math.round(cssW * dpr)
    canvas.height = Math.round(cssH * dpr)
    const prevH = H
    H = (W * cssH) / cssW
    camY += (prevH - H) * CAM_ANCHOR
    const s = (cssW * dpr) / W
    ctx = canvas.getContext("2d")
    ctx?.setTransform(s, 0, 0, s, 0, 0)
    stars = [70, 45, 25].map((n, li) =>
      Array.from({ length: Math.round((n * H) / 700) }, () => ({
        x: rand(0, W),
        y: rand(0, H),
        size: [0.9, 1.4, 2][li] * rand(0.7, 1.2),
        tw: rand(0, TAU),
      })),
    )
  }

  function startGame() {
    ensureAudio()
    resetWorld()
    paused = false
    screen = "playing"
  }

  function resume() {
    ensureAudio()
    paused = false
  }

  function toggleSound(e: MouseEvent) {
    soundOn = !soundOn
    save(SOUND_KEY, soundOn ? "1" : "0")
    ensureAudio()
    ;(e.currentTarget as HTMLElement).blur()
  }

  function onTap() {
    ensureAudio()
    if (paused) return resume()
    if (screen === "playing") launch()
  }

  onMount(() => {
    loadBest()
    resize()
    resetWorld()

    const onPointerDown = (e: PointerEvent) => {
      e.preventDefault()
      onTap()
    }
    const onPointerUp = (e: PointerEvent) => {
      e.preventDefault()
      ensureAudio()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" && e.key !== "Enter") return
      e.preventDefault()
      if (e.repeat) return
      if (screen === "playing") onTap()
      else if (screen === "menu") startGame()
      else if (screen === "over" && performance.now() > overLockUntil)
        startGame()
    }
    const onVisibility = () => {
      if (document.hidden && screen === "playing") paused = true
    }

    canvas.addEventListener("pointerdown", onPointerDown, { passive: false })
    canvas.addEventListener("pointerup", onPointerUp, { passive: false })
    canvas.addEventListener("pointercancel", onPointerUp, { passive: false })
    window.addEventListener("keydown", onKey)
    window.addEventListener("resize", resize)
    window.addEventListener("orientationchange", resize)
    document.addEventListener("visibilitychange", onVisibility)

    let raf = 0
    let last = performance.now()
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000))
      last = now
      if (!paused) update(dt)
      render()
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      canvas.removeEventListener("pointerdown", onPointerDown)
      canvas.removeEventListener("pointerup", onPointerUp)
      canvas.removeEventListener("pointercancel", onPointerUp)
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("resize", resize)
      window.removeEventListener("orientationchange", resize)
      document.removeEventListener("visibilitychange", onVisibility)
      void actx?.close()
      actx = null
    }
  })
</script>

<svelte:head><title>Orbit Hop | Dougie's Game Hub</title></svelte:head>

<div class="page">
  <div class="play" bind:this={playEl}>
    <canvas bind:this={canvas}></canvas>

    <div class="topbar">
      <a class="pill" href="/">← Hub</a>
      {#if screen === "playing" || screen === "dying"}
        <div class="hud">
          <span class="score">{score}</span>
          <span class="hops">Hop {hops}</span>
        </div>
      {/if}
      <button
        class="pill"
        onclick={toggleSound}
        aria-label={soundOn ? "Mute sound" : "Unmute sound"}
      >
        {soundOn ? "🔊" : "🔇"}
      </button>
    </div>

    {#if screen === "menu"}
      <div class="overlay">
        <div class="card">
          <div class="emoji">🪐</div>
          <h1>Orbit Hop</h1>
          <p>
            Tap to launch off your orbit. Fly into the next planet's gravity
            ring to get caught, and climb as high as you can.
          </p>
          <p class="small">
            Dodge asteroid belts and black holes. Grab stardust for bonus
            points.
          </p>
          <p class="best">Best: {best}</p>
          <button class="big" onclick={startGame}>Play</button>
        </div>
      </div>
    {/if}

    {#if screen === "over"}
      <div class="overlay">
        <div class="card">
          <p class="reason">{deathReason}</p>
          <p class="final">{score}</p>
          <p class="small">{hops} {hops === 1 ? "hop" : "hops"}</p>
          {#if newBest}
            <p class="newbest">✨ New best! ✨</p>
          {:else}
            <p class="best">Best: {best}</p>
          {/if}
          <button class="big" onclick={startGame}>Play again</button>
          <a class="more" href="/">← More games</a>
        </div>
      </div>
    {/if}

    {#if paused && screen === "playing"}
      <button class="overlay paused" onclick={resume}>
        <span class="final">Paused</span>
        <span class="small">Tap to resume</span>
      </button>
    {/if}
  </div>
</div>

<style>
  .page {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100dvh;
    overflow: hidden;
    overscroll-behavior: none;
    display: flex;
    justify-content: center;
    background:
      radial-gradient(ellipse at 20% 10%, #2a1050 0%, transparent 55%),
      radial-gradient(ellipse at 80% 90%, #0b2a4a 0%, transparent 55%), #03020a;
    z-index: 10;
  }
  .play {
    position: relative;
    width: 100%;
    max-width: 480px;
    height: 100%;
    overflow: hidden;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    box-shadow: 0 0 60px rgba(120, 80, 255, 0.25);
    color: #eef4ff;
    font-family: system-ui, sans-serif;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
  .topbar {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    padding: calc(env(safe-area-inset-top) + 8px) 10px 0;
    pointer-events: none;
  }
  .pill {
    pointer-events: auto;
    min-height: 40px;
    min-width: 44px;
    padding: 0 14px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    border: 1px solid rgba(160, 200, 255, 0.3);
    background: rgba(10, 8, 30, 0.6);
    color: #dfe9ff;
    font-size: 15px;
    text-decoration: none;
    cursor: pointer;
  }
  .hud {
    display: flex;
    flex-direction: column;
    align-items: center;
    line-height: 1;
    text-shadow: 0 0 12px rgba(120, 220, 255, 0.8);
  }
  .score {
    font-size: 34px;
    font-weight: 800;
  }
  .hops {
    font-size: 13px;
    opacity: 0.75;
    margin-top: 4px;
  }
  .overlay {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 24px;
    pointer-events: none;
  }
  .card {
    pointer-events: auto;
    width: 100%;
    max-width: 340px;
    text-align: center;
    padding: 28px 22px;
    border-radius: 24px;
    background: rgba(8, 6, 28, 0.72);
    border: 1px solid rgba(160, 120, 255, 0.35);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
  }
  .emoji {
    font-size: 54px;
  }
  h1 {
    margin: 4px 0 12px;
    font-size: 40px;
    font-weight: 900;
    letter-spacing: 0.02em;
    background: linear-gradient(90deg, #7df9ff, #c38bff, #ff7ad9);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  p {
    margin: 0 0 10px;
    line-height: 1.4;
  }
  .small {
    font-size: 14px;
    opacity: 0.75;
  }
  .best {
    font-size: 16px;
    opacity: 0.9;
    margin: 14px 0;
  }
  .reason {
    font-size: 18px;
    color: #ffb48a;
  }
  .final {
    font-size: 56px;
    font-weight: 900;
    margin: 0;
    text-shadow: 0 0 18px rgba(125, 249, 255, 0.7);
  }
  .newbest {
    font-size: 20px;
    font-weight: 800;
    color: #ffe27a;
    margin: 14px 0;
    animation: glow 0.8s ease-in-out infinite alternate;
  }
  @keyframes glow {
    from {
      transform: scale(1);
      text-shadow: 0 0 6px #ffcf40;
    }
    to {
      transform: scale(1.08);
      text-shadow: 0 0 18px #ffcf40;
    }
  }
  .big {
    width: 100%;
    min-height: 56px;
    margin-top: 6px;
    border: none;
    border-radius: 16px;
    font-size: 22px;
    font-weight: 800;
    color: #0a0620;
    background: linear-gradient(90deg, #7df9ff, #c38bff);
    box-shadow: 0 0 24px rgba(160, 140, 255, 0.5);
    cursor: pointer;
  }
  .more {
    display: inline-flex;
    align-items: center;
    min-height: 48px;
    margin-top: 8px;
    color: #b9c8ff;
    text-decoration: none;
  }
  .paused {
    pointer-events: auto;
    border: none;
    background: rgba(3, 2, 12, 0.6);
    color: #eef4ff;
    gap: 8px;
    cursor: pointer;
    font: inherit;
  }
</style>
