<script lang="ts">
  import { onMount } from "svelte"

  // ---------- Tuning ----------
  const LW = 400 // logical width; logical height follows the screen's aspect
  const GRAVITY = 1250 // px/s²
  const AIR_DRAG = 0.35 // horizontal drag (1/s) on presents, so they drift back slightly
  const SPEED_START = 105 // scroll px/s
  const SPEED_MAX = 275
  const ATTRACT_SPEED = 60
  const DROP_COOLDOWN = 0.3 // s, on top of "one present in the air at a time"
  const COMBO_CAP = 8
  const LIVES = 3
  const PRESENT = 20
  const SLEIGH_X = 110
  const GOLD_MULT = 5

  type Phase = "start" | "playing" | "over"
  type Kind = "normal" | "smoke" | "gold"
  interface House {
    x: number
    w: number
    bodyH: number
    roofH: number
    peak: boolean
    wall: string
    roofCol: string
    door: string
    cx: number
    cw: number
    chH: number
    kind: Kind
    rows: number
    cols: number
    lit: boolean[]
    wakeIdx: number
    bump: number
    awake: number
    puffT: number
  }
  interface Present {
    x: number
    y: number
    vx: number
    vy: number
    rot: number
    vr: number
    c: [string, string]
  }
  interface Stuck {
    x: number
    y: number
    rot: number
    c: [string, string]
  }
  interface Particle {
    x: number
    y: number
    vx: number
    vy: number
    g: number
    life: number
    max: number
    size: number
    color: string
    kind: "spark" | "confetti" | "smoke" | "puff" | "dust"
    rot: number
    vr: number
  }
  interface FloatText {
    x: number
    y: number
    text: string
    color: string
    size: number
    life: number
    max: number
  }
  interface Flake {
    x: number
    y: number
    r: number
    depth: number
    drift: number
  }
  interface Streak {
    x: number
    y: number
    len: number
    life: number
  }

  const PRESENT_COLORS: [string, string][] = [
    ["#e63946", "#ffd166"],
    ["#2a9d8f", "#f1faee"],
    ["#4361ee", "#ffd166"],
    ["#f4a261", "#c1121f"],
    ["#9b5de5", "#fee440"],
    ["#06a77d", "#ff5d8f"],
  ]
  const WALLS = [
    "#7a3b3b",
    "#3d5a80",
    "#4a6741",
    "#8a6a4f",
    "#5e4b8b",
    "#6b4f3a",
  ]
  const ROOFS = ["#2b2d42", "#3a2e39", "#283044", "#40323a"]
  const DOORS = ["#2d6a4f", "#9d0208", "#1d3557", "#6a040f"]
  const CONFETTI = [
    "#ffd166",
    "#ef476f",
    "#06d6a0",
    "#118ab2",
    "#ffffff",
    "#f78c6b",
  ]

  // ---------- Reactive UI state ----------
  let stage = $state<HTMLDivElement>()
  let canvas = $state<HTMLCanvasElement>()
  let phase = $state<Phase>("start")
  let paused = $state(false)
  let score = $state(0)
  let best = $state(0)
  let lives = $state(LIVES)
  let combo = $state(1)
  let delivered = $state(0)
  let perfects = $state(0)
  let soundOn = $state(true)
  let newBest = $state(false)
  const hearts = $derived(Array.from({ length: LIVES }, (_, i) => i < lives))

  // ---------- Game world (non-reactive for speed) ----------
  let ctx: CanvasRenderingContext2D | null = null
  let dpr = 1
  let scale = 1
  let H = 700
  let groundY = 656
  let sleighY = 170
  let houseScale = 1 // taller houses on taller screens
  let skyGrad: CanvasGradient | null = null
  let time = 0
  let elapsed = 0
  let scroll = 0
  let speed = ATTRACT_SPEED
  let houses: House[] = []
  let houseCount = 0
  let nextHouseX = 0
  let present: Present | null = null
  let nextColors = PRESENT_COLORS[0]
  let cooldown = 0
  let drops = 0
  let stuck: Stuck[] = []
  let particles: Particle[] = []
  let texts: FloatText[] = []
  let flakes: Flake[] = []
  let streaks: Streak[] = []
  let shake = 0
  let wind = 0
  let windTarget = 0
  let windTimer = 15
  let windLeft = 0
  let ending = 0
  let overAt = 0
  let dustT = 0

  const rand = (a: number, b: number) => a + Math.random() * (b - a)
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  function pick<T>(arr: T[]): T {
    return arr[Math.floor(Math.random() * arr.length)]
  }
  const hash = (i: number) => {
    const s = Math.sin(i * 127.1 + 311.7) * 43758.5453
    return s - Math.floor(s)
  }

  function difficulty() {
    if (phase !== "playing") return 0
    return Math.min(1, elapsed / 95 + delivered * 0.01)
  }

  // ---------- Storage ----------
  function load(key: string) {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  }
  function save(key: string, value: string) {
    try {
      localStorage.setItem(key, value)
    } catch {
      /* storage unavailable */
    }
  }

  // ---------- Audio ----------
  let audio: AudioContext | null = null
  let master: GainNode | null = null
  let noiseBuf: AudioBuffer | null = null

  function ensureAudio() {
    try {
      if (!audio) {
        const AC =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext
        if (!AC) return
        audio = new AC()
        master = audio.createGain()
        master.gain.value = 0.55
        master.connect(audio.destination)
      }
      if (audio.state === "suspended") void audio.resume()
    } catch {
      audio = null
    }
  }

  function tone(
    freq: number,
    dur: number,
    type: OscillatorType = "sine",
    vol = 0.25,
    endFreq = 0,
    delay = 0,
  ) {
    if (!soundOn || !audio || !master) return
    const t0 = audio.currentTime + delay
    const o = audio.createOscillator()
    const g = audio.createGain()
    o.type = type
    o.frequency.setValueAtTime(freq, t0)
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur)
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    o.connect(g)
    g.connect(master)
    o.start(t0)
    o.stop(t0 + dur + 0.05)
  }

  function noise(
    dur: number,
    vol: number,
    f0: number,
    f1: number,
    type: BiquadFilterType = "bandpass",
    delay = 0,
  ) {
    if (!soundOn || !audio || !master) return
    const t0 = audio.currentTime + delay
    if (!noiseBuf) {
      noiseBuf = audio.createBuffer(1, audio.sampleRate * 0.7, audio.sampleRate)
      const d = noiseBuf.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    }
    const src = audio.createBufferSource()
    src.buffer = noiseBuf
    const filt = audio.createBiquadFilter()
    filt.type = type
    filt.Q.value = 1.1
    filt.frequency.setValueAtTime(f0, t0)
    filt.frequency.exponentialRampToValueAtTime(f1, t0 + dur)
    const g = audio.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(vol, t0 + dur * 0.3)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    src.connect(filt)
    filt.connect(g)
    g.connect(master)
    src.start(t0)
    src.stop(t0 + dur + 0.05)
  }

  const sfx = {
    drop: () => noise(0.28, 0.22, 2400, 500),
    hit: () => {
      noise(0.12, 0.18, 900, 250, "lowpass")
      tone(392, 0.14, "triangle", 0.22, 784)
      tone(1175, 0.18, "sine", 0.08, 0, 0.07)
    },
    perfect: (c: number) => {
      const base = 620 + Math.min(c, COMBO_CAP) * 45
      ;[1, 1.26, 1.5, 2].forEach((m, i) =>
        tone(base * m, 0.4, "sine", 0.15, 0, i * 0.06),
      )
      for (let i = 0; i < 3; i++)
        noise(0.08, 0.06, 7000, 9000, "highpass", 0.05 + i * 0.07)
    },
    gold: () => {
      ;[784, 988, 1175, 1568, 1976].forEach((f, i) =>
        tone(f, 0.45, "triangle", 0.14, 0, i * 0.05),
      )
      for (let i = 0; i < 5; i++)
        noise(0.08, 0.07, 7000, 9500, "highpass", i * 0.06)
    },
    miss: () => {
      tone(170, 0.3, "sine", 0.5, 55)
      noise(0.22, 0.3, 700, 120, "lowpass")
    },
    uhoh: () => {
      tone(520, 0.16, "square", 0.07)
      tone(390, 0.32, "square", 0.07, 0, 0.18)
    },
    gust: () => noise(0.65, 0.1, 300, 1400),
    over: () =>
      [523, 415, 349, 262].forEach((f, i) =>
        tone(f, 0.38, "triangle", 0.2, 0, i * 0.18),
      ),
    best: () =>
      [523, 659, 784, 1047, 1319].forEach((f, i) =>
        tone(f, 0.35, "triangle", 0.18, 0, 0.3 + i * 0.09),
      ),
  }

  function buzz(ms: number) {
    try {
      navigator.vibrate?.(ms)
    } catch {
      /* unsupported */
    }
  }

  // ---------- World generation ----------
  function makeHouse(x: number): House {
    const d = difficulty()
    const w = rand(96, 150)
    const peak = Math.random() < 0.72
    const bodyH = rand(95, 150) * houseScale
    const cw = Math.max(
      24,
      lerp(46, 28, d) + rand(-3, 3) - (d > 0.5 ? rand(0, 3) : 0),
    )
    const cx = x + cw / 2 + 8 + Math.random() * (w - cw - 16)
    let kind: Kind = "normal"
    if (houseCount >= 3 && phase === "playing") {
      const r = Math.random()
      const smokeChance = d < 0.05 ? 0 : 0.1 + 0.2 * d
      if (r < 0.08) kind = "gold"
      else if (r < 0.08 + smokeChance) kind = "smoke"
    }
    const rows = bodyH > 160 ? 3 : bodyH > 120 ? 2 : 1
    const cols = w > 125 ? 3 : 2
    const lit = Array.from(
      { length: rows * cols },
      () => kind !== "smoke" && Math.random() < 0.65,
    )
    const wakeIdx = Math.floor(Math.random() * cols)
    lit[wakeIdx] = kind === "normal" ? lit[wakeIdx] : false
    houseCount++
    return {
      x,
      w,
      bodyH,
      roofH: peak ? rand(34, 58) : 8,
      peak,
      wall: pick(WALLS),
      roofCol: pick(ROOFS),
      door: pick(DOORS),
      cx,
      cw,
      chH: rand(20, 30),
      kind,
      rows,
      cols,
      lit,
      wakeIdx,
      bump: 0,
      awake: 0,
      puffT: Math.random() * 0.2,
    }
  }

  function fillHouses() {
    while (nextHouseX < scroll + LW + 240) {
      const h = makeHouse(nextHouseX)
      houses.push(h)
      const d = difficulty()
      nextHouseX += h.w + lerp(40, 14, d) + Math.random() * lerp(45, 130, d)
    }
    if (houses.length && houses[0].x + houses[0].w + 60 < scroll) houses.shift()
  }

  function roofAt(h: House, x: number): number | null {
    const bt = groundY - h.bodyH
    if (h.peak) {
      const half = h.w / 2 + 8
      const t = 1 - Math.abs(x - (h.x + h.w / 2)) / half
      return t < 0 ? null : bt - h.roofH * t
    }
    if (x < h.x - 4 || x > h.x + h.w + 4) return null
    return bt - 8
  }

  function chimneyTop(h: House) {
    const bt = groundY - h.bodyH
    const l = roofAt(h, h.cx - h.cw / 2) ?? bt
    const r = roofAt(h, h.cx + h.cw / 2) ?? bt
    return Math.min(l, r) - h.chH
  }

  function resetWorld() {
    houses = []
    houseCount = 0
    scroll = 0
    nextHouseX = 240
    particles = []
    texts = []
    stuck = []
    streaks = []
    present = null
    wind = 0
    windTarget = 0
    windTimer = 15
    windLeft = 0
    elapsed = 0
    shake = 0
    ending = 0
    cooldown = 0
    drops = 0
    nextColors = pick(PRESENT_COLORS)
    fillHouses()
  }

  // ---------- Effects ----------
  function addText(
    x: number,
    y: number,
    text: string,
    color: string,
    size = 22,
  ) {
    texts.push({ x, y, text, color, size, life: 1.1, max: 1.1 })
  }

  function burst(
    x: number,
    y: number,
    n: number,
    kind: Particle["kind"],
    colors: string[],
    power = 220,
  ) {
    for (let i = 0; i < n && particles.length < 500; i++) {
      const a = rand(-Math.PI, 0) + rand(-0.3, 0.3)
      const v = rand(power * 0.35, power)
      const max = rand(0.6, 1.2)
      particles.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        g: kind === "spark" ? 200 : kind === "puff" ? 300 : 420,
        life: max,
        max,
        size: kind === "confetti" ? rand(5, 9) : rand(2, 4),
        color: pick(colors),
        kind,
        rot: rand(0, 6),
        vr: rand(-10, 10),
      })
    }
  }

  // ---------- Game flow ----------
  function startGame() {
    ensureAudio()
    score = 0
    lives = LIVES
    combo = 1
    delivered = 0
    perfects = 0
    newBest = false
    paused = false
    phase = "playing"
    resetWorld()
    speed = SPEED_START
  }

  function finishGame() {
    phase = "over"
    overAt = performance.now()
    newBest = score > best
    if (newBest) {
      best = score
      save("chimneyDrop_best", String(best))
      sfx.best()
      burst(scroll + LW / 2, H * 0.45, 70, "confetti", CONFETTI, 380)
    }
  }

  function drop() {
    if (present || cooldown > 0 || ending > 0) return
    const sy = sleighY + Math.sin(time * 2.2) * 5
    present = {
      x: scroll + SLEIGH_X,
      y: sy + 30,
      vx: speed,
      vy: 60,
      rot: 0,
      vr: rand(-3, 3),
      c: nextColors,
    }
    nextColors = pick(PRESENT_COLORS)
    cooldown = DROP_COOLDOWN
    drops++
    sfx.drop()
  }

  function miss(p: Present, y: number, label: string) {
    stuck.push({
      x: p.x,
      y: y - PRESENT / 2 + 3,
      rot: rand(-0.35, 0.35),
      c: p.c,
    })
    present = null
    burst(p.x, y, 14, "puff", ["#ffffff", "#dbe7ff"], 160)
    addText(p.x - scroll, y - 20, label, "#ff8fa3", 22)
    combo = 1
    lives = Math.max(0, lives - 1)
    shake = 13
    sfx.miss()
    buzz(70)
    if (lives <= 0) {
      ending = 1.1
      sfx.over()
    }
  }

  function landInChimney(h: House, dx: number) {
    present = null
    h.bump = 1
    const top = chimneyTop(h)
    const sx = h.cx - scroll
    if (h.kind === "smoke") {
      h.awake = 0.001
      combo = 1
      shake = 6
      burst(h.cx, top, 14, "smoke", ["#c9d1e6"], 120)
      addText(sx, top - 24, "Uh oh!", "#ffb4a2", 26)
      sfx.uhoh()
      buzz(40)
      return
    }
    const perfect = Math.abs(dx) <= Math.max(3.5, h.cw * 0.14)
    const prevCombo = combo
    if (perfect) {
      combo = Math.min(COMBO_CAP, combo + 1)
      perfects++
    }
    const pts =
      (perfect ? 20 : 10) * combo * (h.kind === "gold" ? GOLD_MULT : 1)
    score += pts
    delivered++
    const ty = top - 26
    if (h.kind === "gold") {
      addText(sx, ty - 30, "GOLDEN ×5!", "#ffd166", 24)
      burst(h.cx, top, 34, "spark", ["#ffd166", "#fff3b0", "#ffffff"], 300)
      sfx.gold()
    }
    if (perfect) {
      addText(sx, ty - (h.kind === "gold" ? 58 : 30), "PERFECT!", "#7cf7d4", 26)
      burst(h.cx, top, 30, "confetti", CONFETTI, 340)
      burst(h.cx, top, 12, "spark", ["#ffffff", "#fff3b0"], 220)
      if (combo > prevCombo)
        addText(sx + 70, ty - 10, `x${combo}`, "#ffd166", 22)
      if (h.kind !== "gold") sfx.perfect(combo)
    } else {
      burst(h.cx, top, 10, "spark", ["#ffd166", "#ffffff"], 180)
      if (h.kind !== "gold") sfx.hit()
    }
    addText(sx, ty, `+${pts}`, "#ffffff", perfect ? 26 : 22)
  }

  function updatePresent(dt: number) {
    const p = present
    if (!p) return
    const prevBottom = p.y + PRESENT / 2
    p.vy += GRAVITY * dt
    p.vx += wind * dt - p.vx * AIR_DRAG * dt
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.rot += p.vr * dt
    const bottom = p.y + PRESENT / 2
    for (const h of houses) {
      if (p.x < h.x - 40 || p.x > h.x + h.w + 40) continue
      const ct = chimneyTop(h)
      const dx = p.x - h.cx
      const half = h.cw / 2
      if (prevBottom <= ct && bottom >= ct) {
        if (Math.abs(dx) <= half - 3) return landInChimney(h, dx)
        if (Math.abs(dx) <= half + PRESENT / 2) return miss(p, ct, "Bonk!")
      }
      if (
        Math.abs(dx) < half + PRESENT / 2 - 2 &&
        bottom > ct &&
        p.y < groundY - h.bodyH
      )
        return miss(p, Math.min(bottom, groundY - h.bodyH), "Bonk!")
      const ry = roofAt(h, p.x)
      if (ry !== null && bottom >= ry) return miss(p, ry, "Miss!")
    }
    if (bottom >= groundY) miss(p, groundY, "Miss!")
  }

  function update(dt: number) {
    time += dt
    const playing = phase === "playing"
    if (playing && ending <= 0) elapsed += dt
    const target = playing
      ? SPEED_START + (SPEED_MAX - SPEED_START) * difficulty()
      : ATTRACT_SPEED
    speed += (target - speed) * Math.min(1, dt * 1.5)
    scroll += speed * dt
    fillHouses()
    cooldown = Math.max(0, cooldown - dt)

    // wind gusts
    if (playing && ending <= 0) {
      windTimer -= dt
      if (windLeft > 0) {
        windLeft -= dt
        if (windLeft <= 0) windTarget = 0
      } else if (windTimer <= 0) {
        const d = difficulty()
        windTarget =
          (Math.random() < 0.5 ? -1 : 1) * (130 + 170 * d) * rand(0.8, 1.1)
        windLeft = rand(3, 4.5)
        windTimer = windLeft + rand(8, 14) - 3 * d
        addText(LW - 80, sleighY + 92, "💨 Gust!", "#bde0fe", 18)
        sfx.gust()
      }
    } else windTarget = 0
    wind += (windTarget - wind) * Math.min(1, dt * 2.2)

    updatePresent(dt)

    for (const h of houses) {
      h.bump = Math.max(0, h.bump - dt * 4)
      if (h.awake > 0) h.awake += dt
      const sx = h.cx - scroll
      if (sx < -60 || sx > LW + 120) continue
      if (h.kind === "smoke") {
        h.puffT -= dt
        if (h.puffT <= 0) {
          h.puffT = rand(0.14, 0.24)
          particles.push({
            x: h.cx + rand(-3, 3),
            y: chimneyTop(h) - 4,
            vx: rand(-8, 8),
            vy: rand(-40, -28),
            g: 0,
            life: 2.2,
            max: 2.2,
            size: rand(5, 8),
            color: "#c9d1e6",
            kind: "smoke",
            rot: 0,
            vr: 0,
          })
        }
      } else if (h.kind === "gold" && Math.random() < dt * 7) {
        particles.push({
          x: h.cx + rand(-h.cw / 2 - 6, h.cw / 2 + 6),
          y: chimneyTop(h) + rand(-12, 20),
          vx: 0,
          vy: rand(-30, -10),
          g: 0,
          life: 0.8,
          max: 0.8,
          size: rand(2, 3.5),
          color: "#fff3b0",
          kind: "spark",
          rot: 0,
          vr: 0,
        })
      }
    }

    // sleigh magic dust
    dustT -= dt
    if (dustT <= 0) {
      dustT = 0.035
      const sy = sleighY + Math.sin(time * 2.2) * 5
      particles.push({
        x: scroll + SLEIGH_X - 30 + rand(-4, 4),
        y: sy + 14 + rand(-2, 2),
        vx: rand(-10, 10),
        vy: rand(-6, 14),
        g: 0,
        life: 0.9,
        max: 0.9,
        size: rand(1.2, 2.4),
        color: Math.random() < 0.5 ? "#ffe8a3" : "#ffffff",
        kind: "dust",
        rot: 0,
        vr: 0,
      })
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]
      p.life -= dt
      if (p.life <= 0) {
        particles.splice(i, 1)
        continue
      }
      if (p.kind === "smoke") p.vx += wind * 0.25 * dt
      if (p.kind === "confetti") p.vx *= 1 - 1.5 * dt
      p.vy += p.g * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.rot += p.vr * dt
    }
    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i]
      t.life -= dt
      t.y -= 38 * dt
      if (t.life <= 0) texts.splice(i, 1)
    }
    for (const f of flakes) {
      f.y += (18 + 40 * f.depth) * dt
      f.x += (-speed * 0.12 * f.depth + wind * 0.3 * f.depth) * dt
      f.x += Math.sin(time * 1.5 + f.drift) * 8 * dt
      if (f.y > H + 4) {
        f.y = -4
        f.x = rand(0, LW)
      }
      if (f.x < -4) f.x += LW + 8
      if (f.x > LW + 4) f.x -= LW + 8
    }
    if (
      Math.abs(wind) > 50 &&
      Math.random() < dt * 14 * (Math.abs(wind) / 250)
    ) {
      streaks.push({
        x: wind > 0 ? -40 : LW + 40,
        y: rand(sleighY - 40, groundY - 60),
        len: rand(30, 70),
        life: 1,
      })
    }
    for (let i = streaks.length - 1; i >= 0; i--) {
      const s = streaks[i]
      s.x += (wind * 2.2 + Math.sign(wind) * 200) * dt
      s.life -= dt * 0.8
      if (s.life <= 0 || s.x < -120 || s.x > LW + 120) streaks.splice(i, 1)
    }
    if (stuck.length && stuck[0].x - scroll < -40) stuck.shift()
    shake = Math.max(0, shake - dt * 40)
    if (ending > 0) {
      ending -= dt
      if (ending <= 0) finishGame()
    }
  }

  // ---------- Rendering ----------
  function rr(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ) {
    c.beginPath()
    c.moveTo(x + r, y)
    c.arcTo(x + w, y, x + w, y + h, r)
    c.arcTo(x + w, y + h, x, y + h, r)
    c.arcTo(x, y + h, x, y, r)
    c.arcTo(x, y, x + w, y, r)
    c.closePath()
  }

  function drawPresent(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    rot: number,
    col: [string, string],
    s = PRESENT,
  ) {
    c.save()
    c.translate(x, y)
    c.rotate(rot)
    c.fillStyle = col[0]
    c.fillRect(-s / 2, -s / 2, s, s)
    c.fillStyle = "rgba(0,0,0,0.18)"
    c.fillRect(s / 2 - 5, -s / 2, 5, s)
    c.fillStyle = col[1]
    c.fillRect(-2.5, -s / 2, 5, s)
    c.fillRect(-s / 2, -2.5, s, 5)
    c.beginPath()
    c.ellipse(-4, -s / 2 - 3, 4.5, 3, -0.5, 0, Math.PI * 2)
    c.ellipse(4, -s / 2 - 3, 4.5, 3, 0.5, 0, Math.PI * 2)
    c.fill()
    c.restore()
  }

  function drawReindeer(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    lead: boolean,
  ) {
    const leg = Math.sin(time * 12 + x * 0.1) * 5
    c.strokeStyle = "#5c3d24"
    c.lineWidth = 2.5
    c.lineCap = "round"
    c.beginPath()
    c.moveTo(x + 8, y + 3)
    c.lineTo(x + 11 + leg, y + 14)
    c.moveTo(x + 5, y + 3)
    c.lineTo(x + 4 - leg, y + 14)
    c.moveTo(x - 8, y + 3)
    c.lineTo(x - 11 - leg, y + 14)
    c.moveTo(x - 5, y + 3)
    c.lineTo(x - 4 + leg, y + 14)
    c.stroke()
    c.fillStyle = "#8b5a2b"
    c.beginPath()
    c.ellipse(x, y, 13, 7, 0, 0, Math.PI * 2)
    c.fill()
    c.beginPath()
    c.ellipse(x + 13, y - 7, 4, 7, 0.5, 0, Math.PI * 2)
    c.fill()
    c.beginPath()
    c.ellipse(x + 18, y - 13, 6.5, 4, 0.2, 0, Math.PI * 2)
    c.fill()
    c.strokeStyle = "#e0cda9"
    c.lineWidth = 1.6
    c.beginPath()
    c.moveTo(x + 15, y - 16)
    c.lineTo(x + 11, y - 25)
    c.moveTo(x + 13, y - 21)
    c.lineTo(x + 8, y - 23)
    c.moveTo(x + 18, y - 16)
    c.lineTo(x + 20, y - 25)
    c.stroke()
    c.fillStyle = "#f5f0e6"
    c.beginPath()
    c.arc(x - 13, y - 3, 2.2, 0, Math.PI * 2)
    c.fill()
    if (lead) {
      const glow = 5 + Math.sin(time * 6) * 1.5
      c.fillStyle = "rgba(255,60,60,0.35)"
      c.beginPath()
      c.arc(x + 24, y - 12, glow, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = "#ff2e2e"
    } else c.fillStyle = "#2b1a10"
    c.beginPath()
    c.arc(x + 24, y - 12, 2.2, 0, Math.PI * 2)
    c.fill()
  }

  function drawSleigh(c: CanvasRenderingContext2D, x: number, y: number) {
    // reins
    c.strokeStyle = "#c9a227"
    c.lineWidth = 1.2
    c.beginPath()
    c.moveTo(x + 30, y - 18)
    c.quadraticCurveTo(x + 55, y - 6, x + 75, y - 20)
    c.quadraticCurveTo(x + 98, y - 8, x + 119, y - 20)
    c.stroke()
    drawReindeer(c, x + 62, y - 12 + Math.sin(time * 9) * 2.5, false)
    drawReindeer(c, x + 106, y - 12 + Math.sin(time * 9 + 1.3) * 2.5, true)
    // sack with presents
    c.fillStyle = "#e63946"
    c.fillRect(x - 32, y - 38, 10, 10)
    c.fillStyle = "#2a9d8f"
    c.fillRect(x - 23, y - 41, 10, 10)
    c.fillStyle = "#7a4a2a"
    c.beginPath()
    c.ellipse(x - 24, y - 18, 14, 15, -0.2, 0, Math.PI * 2)
    c.fill()
    // santa
    c.fillStyle = "#d62828"
    c.beginPath()
    c.arc(x, y - 20, 11, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = "#f6c9a8"
    c.beginPath()
    c.arc(x + 3, y - 35, 7, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = "#ffffff"
    c.beginPath()
    c.arc(x + 4, y - 32, 7.5, 0, Math.PI)
    c.fill()
    c.fillStyle = "#d62828"
    c.beginPath()
    c.moveTo(x - 4, y - 39)
    c.lineTo(x + 10, y - 39)
    c.lineTo(x - 9, y - 51)
    c.closePath()
    c.fill()
    c.fillStyle = "#ffffff"
    rr(c, x - 5, y - 42, 17, 4.5, 2)
    c.fill()
    c.beginPath()
    c.arc(x - 9, y - 51, 3, 0, Math.PI * 2)
    c.fill()
    // sleigh body
    c.fillStyle = "#c1121f"
    c.beginPath()
    c.moveTo(x - 38, y - 20)
    c.lineTo(x + 18, y - 12)
    c.quadraticCurveTo(x + 32, y - 12, x + 33, y - 26)
    c.quadraticCurveTo(x + 42, y - 12, x + 28, y + 6)
    c.lineTo(x - 30, y + 6)
    c.quadraticCurveTo(x - 42, y, x - 38, y - 20)
    c.closePath()
    c.fill()
    c.strokeStyle = "#ffd166"
    c.lineWidth = 2
    c.beginPath()
    c.moveTo(x - 34, y - 3)
    c.lineTo(x + 28, y - 3)
    c.stroke()
    c.strokeStyle = "#e9c46a"
    c.lineWidth = 2.5
    c.beginPath()
    c.moveTo(x - 20, y + 6)
    c.lineTo(x - 20, y + 14)
    c.moveTo(x + 16, y + 6)
    c.lineTo(x + 16, y + 14)
    c.moveTo(x - 32, y + 14)
    c.lineTo(x + 30, y + 14)
    c.quadraticCurveTo(x + 43, y + 14, x + 40, y + 3)
    c.stroke()
    // dangling present = "ready" indicator
    if (!present && cooldown <= 0 && ending <= 0) {
      const sway = Math.sin(time * 3) * 0.12
      c.strokeStyle = "rgba(255,255,255,0.6)"
      c.lineWidth = 1
      c.beginPath()
      c.moveTo(x, y + 14)
      c.lineTo(x + sway * 30, y + 19)
      c.stroke()
      drawPresent(c, x + sway * 30, y + 30, sway, nextColors, 18)
    }
  }

  function drawHouse(c: CanvasRenderingContext2D, h: House) {
    const sx = h.x - scroll
    if (sx > LW + 40 || sx + h.w < -40) return
    const bt = groundY - h.bodyH
    // chimney (drawn first so the roof covers its base)
    const ct = chimneyTop(h)
    const cxs = h.cx - scroll
    const cw = h.cw * (1 + h.bump * 0.18)
    const top = ct + h.bump * 5
    if (h.kind === "gold") {
      const g = c.createLinearGradient(cxs - cw / 2, 0, cxs + cw / 2, 0)
      g.addColorStop(0, "#b8860b")
      g.addColorStop(0.5, "#ffe066")
      g.addColorStop(1, "#c99a06")
      c.fillStyle = "rgba(255,209,102,0.25)"
      c.beginPath()
      c.arc(cxs, top + 6, cw * 0.9 + Math.sin(time * 5) * 4, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = g
    } else c.fillStyle = "#8c3b2e"
    c.fillRect(cxs - cw / 2, top, cw, bt - top)
    c.strokeStyle = "rgba(0,0,0,0.22)"
    c.lineWidth = 1
    c.beginPath()
    for (let y = top + 9, row = 0; y < bt; y += 7, row++) {
      c.moveTo(cxs - cw / 2, y)
      c.lineTo(cxs + cw / 2, y)
      for (
        let bx = cxs - cw / 2 + (row % 2 ? 6 : 12);
        bx < cxs + cw / 2;
        bx += 12
      ) {
        c.moveTo(bx, y - 7)
        c.lineTo(bx, y)
      }
    }
    c.stroke()
    c.fillStyle = h.kind === "gold" ? "#fff3b0" : "#6e2a20"
    c.fillRect(cxs - cw / 2 - 4, top - 6, cw + 8, 8)
    c.fillStyle = "#140a08"
    c.fillRect(cxs - cw / 2 + 2, top - 6, cw - 4, 3)
    c.fillStyle = "#f4f8ff"
    rr(c, cxs - cw / 2 - 6, top - 10, 10, 6, 3)
    c.fill()
    rr(c, cxs + cw / 2 - 4, top - 10, 10, 6, 3)
    c.fill()
    // body
    c.fillStyle = h.wall
    c.fillRect(sx, bt, h.w, h.bodyH)
    c.fillStyle = "rgba(0,0,0,0.15)"
    c.fillRect(sx + h.w - 8, bt, 8, h.bodyH)
    // windows
    for (let r = 0; r < h.rows; r++) {
      for (let col = 0; col < h.cols; col++) {
        const i = r * h.cols + col
        const wx = sx + (h.w * (col + 0.5)) / h.cols - 8
        const wy = bt + 16 + r * 36
        let on = h.lit[i]
        let color = "#ffd27a"
        if (h.awake > 0 && i === h.wakeIdx) {
          on = h.awake > 0.7 || Math.floor(h.awake * 14) % 2 === 0
          color = "#fff6c2"
        }
        if (on) {
          c.fillStyle = "rgba(255,200,90,0.18)"
          c.fillRect(wx - 4, wy - 4, 24, 26)
        }
        c.fillStyle = on ? color : "#1b2238"
        c.fillRect(wx, wy, 16, 18)
        if (h.awake > 0.3 && i === h.wakeIdx) {
          c.fillStyle = "#3a2a1a"
          c.beginPath()
          c.arc(wx + 8, wy + 9, 3.5, 0, Math.PI * 2)
          c.fill()
          c.fillRect(wx + 3, wy + 12, 10, 6)
        }
        c.fillStyle = "rgba(0,0,0,0.45)"
        c.fillRect(wx + 7, wy, 2, 18)
        c.fillRect(wx, wy + 8, 16, 2)
        c.fillStyle = "#eef4ff"
        c.fillRect(wx - 2, wy + 17, 20, 3)
      }
    }
    // door + wreath
    const dx = sx + h.w / 2 - 9
    c.fillStyle = h.door
    c.fillRect(dx, groundY - 30, 18, 30)
    c.fillStyle = "#ffd166"
    c.fillRect(dx + 13, groundY - 15, 2, 2)
    c.strokeStyle = "#2d6a4f"
    c.lineWidth = 2.5
    c.beginPath()
    c.arc(dx + 9, groundY - 21, 4, 0, Math.PI * 2)
    c.stroke()
    // roof + snow
    if (h.peak) {
      c.fillStyle = h.roofCol
      c.beginPath()
      c.moveTo(sx - 8, bt)
      c.lineTo(sx + h.w / 2, bt - h.roofH)
      c.lineTo(sx + h.w + 8, bt)
      c.closePath()
      c.fill()
      c.strokeStyle = "#f4f8ff"
      c.lineWidth = 6
      c.lineJoin = "round"
      c.lineCap = "round"
      c.beginPath()
      c.moveTo(sx - 8, bt - 1)
      c.lineTo(sx + h.w / 2, bt - h.roofH - 1)
      c.lineTo(sx + h.w + 8, bt - 1)
      c.stroke()
    } else {
      c.fillStyle = h.roofCol
      c.fillRect(sx - 4, bt - 8, h.w + 8, 8)
      c.fillStyle = "#f4f8ff"
      rr(c, sx - 6, bt - 12, h.w + 12, 6, 3)
      c.fill()
    }
  }

  function render() {
    const c = ctx
    if (!c) return
    c.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0)
    if (!skyGrad) {
      skyGrad = c.createLinearGradient(0, 0, 0, H)
      skyGrad.addColorStop(0, "#070b22")
      skyGrad.addColorStop(0.55, "#16245a")
      skyGrad.addColorStop(1, "#2d3f82")
    }
    c.fillStyle = skyGrad
    c.fillRect(0, 0, LW, H)
    if (shake > 0)
      c.translate(rand(-shake, shake) * 0.5, rand(-shake, shake) * 0.5)

    // stars
    for (let i = 0; i < 45; i++) {
      const a = 0.35 + 0.35 * Math.sin(time * (1 + hash(i) * 2) + i)
      c.fillStyle = `rgba(255,255,240,${a})`
      c.fillRect(hash(i * 3.1) * LW, hash(i * 7.7) * groundY * 0.6, 1.6, 1.6)
    }
    // moon
    const mx = LW - 70
    const my = Math.max(110, H * 0.16)
    const mg = c.createRadialGradient(mx, my, 20, mx, my, 80)
    mg.addColorStop(0, "rgba(255,244,214,0.35)")
    mg.addColorStop(1, "rgba(255,244,214,0)")
    c.fillStyle = mg
    c.fillRect(mx - 80, my - 80, 160, 160)
    c.fillStyle = "#fff4d6"
    c.beginPath()
    c.arc(mx, my, 26, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = "rgba(200,190,160,0.35)"
    c.beginPath()
    c.arc(mx - 8, my - 6, 5, 0, Math.PI * 2)
    c.arc(mx + 9, my + 7, 3.5, 0, Math.PI * 2)
    c.fill()

    // far hills + skyline (parallax)
    c.fillStyle = "#1c2a55"
    c.beginPath()
    c.moveTo(0, groundY)
    for (let x = 0; x <= LW; x += 10) {
      const wx = x + scroll * 0.12
      c.lineTo(
        x,
        groundY - 150 + Math.sin(wx * 0.011) * 26 + Math.sin(wx * 0.027) * 12,
      )
    }
    c.lineTo(LW, groundY)
    c.fill()
    const off = scroll * 0.3
    const segW = 34
    const first = Math.floor(off / segW) - 1
    for (let i = first; i < first + LW / segW + 3; i++) {
      const hh = 40 + hash(i) * 70
      const x = i * segW - off
      c.fillStyle = "#141f44"
      c.fillRect(x, groundY - 20 - hh, segW + 1, hh + 20)
      if (hash(i * 7.3) > 0.45) {
        c.fillStyle = "rgba(255,210,120,0.45)"
        c.fillRect(x + 8 + hash(i * 2.2) * 14, groundY - hh + 4, 4, 5)
      }
    }

    // smoke behind houses
    for (const p of particles) {
      if (p.kind !== "smoke") continue
      const t = p.life / p.max
      c.fillStyle = `rgba(201,209,230,${0.4 * t})`
      c.beginPath()
      c.arc(p.x - scroll, p.y, p.size * (1 + (1 - t) * 1.6), 0, Math.PI * 2)
      c.fill()
    }
    if (present)
      drawPresent(c, present.x - scroll, present.y, present.rot, present.c)
    for (const h of houses) drawHouse(c, h)
    for (const s of stuck) drawPresent(c, s.x - scroll, s.y, s.rot, s.c)

    // ground
    c.fillStyle = "#e8f1ff"
    c.fillRect(0, groundY, LW, H - groundY)
    c.fillStyle = "#c7d6f0"
    c.fillRect(0, groundY + 10, LW, 3)

    const sy = sleighY + Math.sin(time * 2.2) * 5
    drawSleigh(c, SLEIGH_X, sy)

    // particles
    for (const p of particles) {
      if (p.kind === "smoke") continue
      const t = p.life / p.max
      const x = p.x - scroll
      c.globalAlpha = Math.min(1, t * 1.5)
      c.fillStyle = p.color
      if (p.kind === "confetti") {
        c.save()
        c.translate(x, p.y)
        c.rotate(p.rot)
        c.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2)
        c.restore()
      } else if (p.kind === "spark") {
        const s = p.size * (0.6 + t)
        c.beginPath()
        c.moveTo(x, p.y - s * 2)
        c.lineTo(x + s * 0.6, p.y)
        c.lineTo(x, p.y + s * 2)
        c.lineTo(x - s * 0.6, p.y)
        c.closePath()
        c.moveTo(x - s * 2, p.y)
        c.lineTo(x, p.y + s * 0.6)
        c.lineTo(x + s * 2, p.y)
        c.lineTo(x, p.y - s * 0.6)
        c.fill()
      } else {
        c.beginPath()
        c.arc(x, p.y, p.size, 0, Math.PI * 2)
        c.fill()
      }
    }
    c.globalAlpha = 1

    // snow
    c.fillStyle = "rgba(255,255,255,0.85)"
    for (const f of flakes) {
      c.beginPath()
      c.arc(f.x, f.y, f.r, 0, Math.PI * 2)
      c.fill()
    }

    // wind
    if (streaks.length) {
      c.strokeStyle = "rgba(220,235,255,0.5)"
      c.lineWidth = 1.5
      c.beginPath()
      for (const s of streaks) {
        c.moveTo(s.x, s.y)
        c.lineTo(s.x - Math.sign(wind || 1) * s.len, s.y)
      }
      c.stroke()
    }
    if (Math.abs(wind) > 15) {
      const a = Math.min(1, Math.abs(wind) / 120)
      const dir = Math.sign(wind)
      const px = LW - 74
      const py = sleighY + 62
      c.globalAlpha = a
      c.fillStyle = "rgba(10,20,50,0.55)"
      rr(c, px - 46, py - 16, 92, 32, 16)
      c.fill()
      c.fillStyle = "#dbe9ff"
      c.font = "800 11px system-ui, -apple-system, sans-serif"
      c.textAlign = "left"
      c.textBaseline = "middle"
      c.fillText("WIND", px - 38, py + 1)
      const len = 10 + 22 * Math.min(1, Math.abs(wind) / 280)
      const ax = px + 14
      c.strokeStyle = "#dbe9ff"
      c.lineWidth = 3
      c.lineCap = "round"
      c.beginPath()
      c.moveTo(ax - (dir * len) / 2, py)
      c.lineTo(ax + (dir * len) / 2, py)
      c.moveTo(ax + (dir * len) / 2, py)
      c.lineTo(ax + (dir * len) / 2 - dir * 7, py - 6)
      c.moveTo(ax + (dir * len) / 2, py)
      c.lineTo(ax + (dir * len) / 2 - dir * 7, py + 6)
      c.stroke()
      c.globalAlpha = 1
    }

    // floating texts
    c.textAlign = "center"
    c.textBaseline = "middle"
    c.lineJoin = "round"
    for (const t of texts) {
      const age = t.max - t.life
      const pop = age < 0.15 ? 1 + (0.15 - age) * 4 : 1
      c.globalAlpha = Math.min(1, t.life * 2.5)
      c.font = `900 ${Math.round(t.size * pop)}px system-ui, -apple-system, "Segoe UI", sans-serif`
      c.lineWidth = 5
      c.strokeStyle = "rgba(8,12,36,0.85)"
      c.strokeText(t.text, t.x, t.y)
      c.fillStyle = t.color
      c.fillText(t.text, t.x, t.y)
    }
    c.globalAlpha = 1

    if (phase === "playing" && drops === 0 && !paused) {
      c.globalAlpha = 0.65 + 0.35 * Math.sin(time * 5)
      c.font = "800 18px system-ui, -apple-system, sans-serif"
      c.lineWidth = 4
      c.strokeStyle = "rgba(8,12,36,0.8)"
      c.strokeText("Tap anywhere to drop 🎁", LW / 2, sy + 90)
      c.fillStyle = "#ffffff"
      c.fillText("Tap anywhere to drop 🎁", LW / 2, sy + 90)
      c.globalAlpha = 1
    }
  }

  // ---------- Input ----------
  function tap() {
    ensureAudio()
    if (phase === "playing") {
      if (paused) paused = false
      else drop()
    } else if (phase === "start" || performance.now() - overAt > 700)
      startGame()
  }

  function onPointerDown(e: PointerEvent) {
    e.preventDefault()
    if (!e.isPrimary) return
    tap()
  }

  function onKey(e: KeyboardEvent) {
    if (e.code !== "Space" && e.key !== "Enter") return
    const t = e.target as HTMLElement | null
    if (t && (t.tagName === "BUTTON" || t.tagName === "A")) return
    e.preventDefault()
    if (!e.repeat) tap()
  }

  function toggleSound(e: MouseEvent) {
    soundOn = !soundOn
    save("chimneyDrop_sound", soundOn ? "1" : "0")
    if (soundOn) ensureAudio()
    ;(e.currentTarget as HTMLButtonElement).blur()
  }

  function resume() {
    ensureAudio()
    paused = false
  }

  onMount(() => {
    best = Number(load("chimneyDrop_best")) || 0
    soundOn = load("chimneyDrop_sound") !== "0"
    const cv = canvas
    const st = stage
    if (!cv || !st) return
    ctx = cv.getContext("2d")

    const resize = () => {
      const r = st.getBoundingClientRect()
      if (!r.width || !r.height) return
      dpr = Math.min(window.devicePixelRatio || 1, 3)
      cv.width = Math.round(r.width * dpr)
      cv.height = Math.round(r.height * dpr)
      scale = r.width / LW
      H = r.height / scale
      groundY = H - 44
      houseScale = Math.min(1.3, Math.max(0.85, H / 720))
      sleighY = Math.max(165, H * 0.25)
      skyGrad = null
    }
    resize()
    flakes = Array.from({ length: 70 }, () => ({
      x: rand(0, LW),
      y: rand(0, H),
      r: rand(0.8, 2.4),
      depth: rand(0.3, 1),
      drift: rand(0, 6),
    }))
    resetWorld()

    const ro = new ResizeObserver(resize)
    ro.observe(st)
    window.addEventListener("orientationchange", resize)
    const onVis = () => {
      if (document.hidden && phase === "playing") paused = true
    }
    const noMenu = (e: Event) => e.preventDefault()
    document.addEventListener("visibilitychange", onVis)
    window.addEventListener("keydown", onKey)
    cv.addEventListener("pointerdown", onPointerDown)
    st.addEventListener("contextmenu", noMenu)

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
      ro.disconnect()
      window.removeEventListener("orientationchange", resize)
      document.removeEventListener("visibilitychange", onVis)
      window.removeEventListener("keydown", onKey)
      cv.removeEventListener("pointerdown", onPointerDown)
      st.removeEventListener("contextmenu", noMenu)
      void audio?.close()
      audio = null
    }
  })
</script>

<svelte:head>
  <title>Chimney Drop | Dougie's Game Hub</title>
</svelte:head>

<div class="page">
  <div class="stage" bind:this={stage}>
    <canvas bind:this={canvas}></canvas>

    <div class="topbar">
      <a class="chip" href="/">← Hub</a>
      {#if phase === "playing"}
        {#key score}
          <span class="score">{score}</span>
        {/key}
      {/if}
      <button
        class="chip icon"
        onclick={toggleSound}
        aria-label={soundOn ? "Mute sound" : "Unmute sound"}
        >{soundOn ? "🔊" : "🔇"}</button
      >
    </div>

    {#if phase === "playing"}
      <div class="hudrow">
        <div class="lives" aria-label="{lives} lives left">
          {#each hearts as full, i (i)}
            <span class:lost={!full}>🎁</span>
          {/each}
        </div>
        {#if combo > 1}
          {#key combo}
            <div class="combo">x{combo} combo</div>
          {/key}
        {/if}
      </div>
    {/if}

    {#if phase === "start"}
      <div class="overlay">
        <div class="card">
          <div class="hero">🎅🛷</div>
          <h1>Chimney Drop</h1>
          <p>
            Tap anywhere to drop a present down a chimney. Dead-center is a
            <b>PERFECT</b> and builds your combo.
          </p>
          <p class="tips">
            💨 Skip smoking chimneys · ✨ Gold pays 5× · 3 misses ends the night
          </p>
          <div class="best">Best: {best}</div>
          <button class="big" onclick={startGame}>Play</button>
        </div>
      </div>
    {:else if phase === "over"}
      <div class="overlay">
        <div class="card">
          <h2>Night's over!</h2>
          {#if newBest}
            <div class="newbest">🌟 New best! 🌟</div>
          {/if}
          <div class="final">{score}</div>
          <div class="stats">
            🎁 {delivered} delivered · ⭐ {perfects} perfect
          </div>
          <div class="best">Best: {best}</div>
          <button class="big" onclick={startGame}>Play again</button>
          <a class="more" href="/">← More games</a>
        </div>
      </div>
    {/if}

    {#if paused && phase === "playing"}
      <button class="overlay pause" onclick={resume}>
        <span class="card">
          <span class="ptitle">Paused</span>
          <span class="psub">Tap to resume</span>
        </span>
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
      radial-gradient(
        circle at 20% 15%,
        rgba(255, 244, 214, 0.08),
        transparent 40%
      ),
      radial-gradient(
        circle at 80% 80%,
        rgba(193, 18, 31, 0.18),
        transparent 45%
      ),
      linear-gradient(180deg, #050816, #121c45);
    font-family:
      system-ui,
      -apple-system,
      "Segoe UI",
      Roboto,
      sans-serif;
    color: #fff;
  }
  .stage {
    position: relative;
    width: min(100vw, 480px, calc(100dvh * 0.75));
    height: 100dvh;
    overflow: hidden;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;
    background: #0b1026;
  }
  @media (min-width: 560px) {
    .stage {
      box-shadow:
        0 0 0 1px rgba(255, 255, 255, 0.08),
        0 20px 80px rgba(0, 0, 0, 0.6);
    }
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    touch-action: none;
  }
  .topbar {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 5;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: calc(env(safe-area-inset-top) + 8px) 10px 4px;
    pointer-events: none;
  }
  .chip {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 40px;
    min-width: 40px;
    padding: 0 14px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    background: rgba(8, 14, 40, 0.55);
    color: #fff;
    font-size: 15px;
    font-weight: 700;
    text-decoration: none;
    cursor: pointer;
    touch-action: manipulation;
    backdrop-filter: blur(4px);
  }
  .chip.icon {
    padding: 0;
    width: 40px;
    font-size: 18px;
  }
  .score {
    font-size: 34px;
    font-weight: 900;
    text-shadow:
      0 2px 0 #0a0f2a,
      0 0 18px rgba(255, 209, 102, 0.5);
    animation: pop 0.3s ease-out;
  }
  .hudrow {
    position: absolute;
    left: 0;
    right: 0;
    top: calc(env(safe-area-inset-top) + 54px);
    z-index: 4;
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0 14px;
    pointer-events: none;
  }
  .lives span {
    font-size: 22px;
    margin-right: 2px;
    transition:
      opacity 0.3s,
      filter 0.3s;
  }
  .lives span.lost {
    opacity: 0.25;
    filter: grayscale(1);
  }
  .combo {
    font-weight: 900;
    font-size: 16px;
    padding: 4px 12px;
    border-radius: 999px;
    background: linear-gradient(90deg, #ffd166, #f78c6b);
    color: #3a1500;
    animation: pop 0.3s ease-out;
  }
  @keyframes pop {
    0% {
      transform: scale(1.5);
    }
    100% {
      transform: scale(1);
    }
  }
  .overlay {
    position: absolute;
    inset: 0;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 80px 20px 24px;
    background: rgba(5, 8, 22, 0.45);
  }
  .pause {
    border: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .card {
    width: 100%;
    max-width: 360px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 24px 20px;
    border-radius: 24px;
    text-align: center;
    background: rgba(12, 20, 56, 0.82);
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 16px 50px rgba(0, 0, 0, 0.45);
    backdrop-filter: blur(6px);
  }
  .hero {
    font-size: 52px;
    line-height: 1;
  }
  h1,
  h2 {
    margin: 0;
    font-weight: 900;
    letter-spacing: -0.5px;
    color: #fff;
    text-shadow: 0 3px 0 #9d0208;
  }
  h1 {
    font-size: 40px;
  }
  h2 {
    font-size: 32px;
  }
  p {
    margin: 0;
    font-size: 15px;
    line-height: 1.4;
    color: #dbe4ff;
  }
  .tips {
    font-size: 13px;
    color: #bcc8ee;
  }
  .best {
    font-size: 15px;
    font-weight: 700;
    color: #ffd166;
  }
  .final {
    font-size: 64px;
    font-weight: 900;
    line-height: 1;
    text-shadow: 0 0 24px rgba(255, 209, 102, 0.55);
  }
  .stats {
    font-size: 14px;
    color: #dbe4ff;
  }
  .newbest {
    font-size: 20px;
    font-weight: 900;
    color: #ffd166;
    animation: glow 0.9s ease-in-out infinite alternate;
  }
  @keyframes glow {
    from {
      transform: scale(1) rotate(-2deg);
      text-shadow: 0 0 6px rgba(255, 209, 102, 0.5);
    }
    to {
      transform: scale(1.12) rotate(2deg);
      text-shadow: 0 0 18px rgba(255, 209, 102, 0.95);
    }
  }
  .big {
    margin-top: 6px;
    width: 100%;
    min-height: 56px;
    border: none;
    border-radius: 18px;
    background: linear-gradient(180deg, #e63946, #b5121b);
    box-shadow:
      0 5px 0 #6a040f,
      0 10px 24px rgba(230, 57, 70, 0.4);
    color: #fff;
    font-size: 22px;
    font-weight: 900;
    cursor: pointer;
    touch-action: manipulation;
  }
  .big:active {
    transform: translateY(3px);
    box-shadow: 0 2px 0 #6a040f;
  }
  .more {
    display: inline-flex;
    align-items: center;
    min-height: 48px;
    padding: 0 16px;
    color: #bde0fe;
    font-weight: 700;
    text-decoration: none;
  }
  .ptitle {
    font-size: 34px;
    font-weight: 900;
  }
  .psub {
    font-size: 16px;
    color: #dbe4ff;
  }
</style>
