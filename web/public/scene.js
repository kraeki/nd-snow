// The wallpaper from Scene.qml on canvas: the picked resorts as a paper-cut
// mountain range, west to east. Three layers: the range, the falling snow,
// and the writing on top.
import Model from "./model.js"

const FONT = '"JetBrains Mono", ui-monospace, "Liberation Mono", Menlo, monospace'
const TAU = Math.PI * 2
const LINE = 1.32

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}
const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
const mix = (a, b, amount) => a.map((v, i) => Math.round(v + (b[i] - v) * amount))
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`
const BLACK = [0, 0, 0]

const luminance = c => lum(c.map(v => v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4))
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
export { rgb }

// The accent for writing on `ground`: light themes have a dark one, which
// needs lifting to be read there.
function readable(accent, light, ground) {
  let amount = 0
  while (amount < 1 && contrast(mix(accent, light, amount), ground) < 4.5) amount += 0.05
  return mix(accent, light, Math.min(1, amount))
}

function palette(theme, night) {
  const bg = rgb(theme.bg), fg = rgb(theme.fg), accent = rgb(theme.accent)
  const darkTheme = lum(bg) < lum(fg)
  const dark = darkTheme ? bg : fg
  const light = darkTheme ? fg : bg
  const ground = mix(dark, light, 0.07)
  return {
    dark, light, accent, ground,
    ink: readable(accent, light, ground),
    skyTop: night ? mix(dark, BLACK, 0.35) : mix(dark, accent, 0.28),
    skyLow: night ? mix(dark, accent, 0.16) : mix(dark, accent, 0.62),
    rock: mix(dark, light, 0.2)
  }
}

// Hours into the day where the mountains are, wherever the page is open.
function alpineHour() {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit" })
    .format(new Date()).split(":").map(Number)
  return h + m / 60
}

export default class Scene {
  // `box` is the scrolling element; the scene fills it and grows wider than it
  // when there are more mountains than fit.
  constructor(box) {
    this.box = box
    this.stage = document.createElement("div")
    this.stage.className = "stage"
    this.layers = ["range", "snow", "text"].map(() => {
      const canvas = document.createElement("canvas")
      this.stage.append(canvas)
      return canvas
    })
    box.append(this.stage)
    this.state = { peaks: [], look: "bars", theme: null, t: (key) => key, format: String, dayLetter: () => "" }
    this.t = 0
    this.still = matchMedia("(prefers-reduced-motion: reduce)")
    this.still.addEventListener("change", () => this.draw())
    new ResizeObserver(() => this.draw()).observe(box)
    document.addEventListener("visibilitychange", () => this.run())
    // The sun moves without new data.
    setInterval(() => this.draw(), 10 * 60 * 1000)
  }

  set(state) {
    Object.assign(this.state, state)
    this.draw()
  }

  measure() {
    const { peaks, look } = this.state
    const slots = Math.max(1, peaks.length)
    this.h = this.box.clientHeight
    this.w = Math.max(this.box.clientWidth, peaks.length * (look === "details" ? 200 : 170))
    this.unit = Math.max(11, Math.round(Math.min(this.h / 95, this.w / 85)))
    this.slot = this.w / slots
    // A lone mountain on a wide screen keeps the shape of a mountain.
    this.span = Math.min(this.slot, this.h * 0.42)
    this.footRoom = this.unit * (look !== "names" ? 4.8 : 2.6)
    this.groundY = Math.round(this.h - this.footRoom - this.unit * 1.2)
    this.room = Math.min(this.h * 0.66, this.span * 2.9)
    this.stripScale = Math.max(15, Model.maxDayCm(peaks))
    this.night = peaks.length > 0 && peaks[0].night
    this.c = palette(this.state.theme, this.night)
  }

  altitudeY(metres) {
    return this.groundY - this.room * (metres - Model.GROUND_M) / (Model.SUMMIT_M - Model.GROUND_M)
  }

  // Where peak i stands: its slot centre, left edge, width and height.
  geometry(i) {
    const cx = this.slot * (i + 0.5)
    const w = this.span * 1.9
    return { cx, x0: cx - w / 2, w, h: this.room * Model.peakHeight(this.state.peaks[i]) }
  }

  // Its summit, its village and its top station.
  spots(i) {
    const row = this.state.peaks[i]
    const g = this.geometry(i)
    const profile = Model.peakProfile(row.name, 41)
    const size = this.unit * 0.95
    const summitX = g.x0 + profile.summit * g.w
    const villageAt = Model.villageHeight(row)
    const need = Math.min(0.95, villageAt + 0.12)
    let edge = 0
    while (edge < 40 && profile.heights[edge] < need) edge++
    const stationAt = Model.stationHeight(row)
    return {
      size, summitX,
      summitY: this.groundY - g.h,
      villageX: summitX - (summitX - (g.x0 + edge / 40 * g.w)) * 0.5,
      villageY: Math.round(this.groundY - g.h * villageAt),
      stationX: g.x0 + Model.ridgeAt(profile, stationAt) * g.w,
      stationY: this.groundY - g.h * stationAt + (stationAt > 0.97 ? size * 0.9 : size * 0.25)
    }
  }

  context(layer, ratio) {
    const canvas = this.layers[layer]
    const width = Math.round(this.w * ratio), height = Math.round(this.h * ratio)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    const ctx = canvas.getContext("2d")
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, this.w, this.h)
    return ctx
  }

  draw() {
    if (!this.state.theme || !this.box.clientWidth || !this.box.clientHeight) return
    this.measure()
    this.stage.style.width = this.w + "px"
    const ratio = Math.min(2, devicePixelRatio || 1)
    this.drawRange(this.context(0, ratio))
    this.drawText(this.context(2, ratio))
    this.drawSnow()
    this.run()
  }

  // ---- The range.
  drawRange(ctx) {
    const { w, h, c, unit, groundY, room } = this
    const { peaks, look } = this.state
    const sky = ctx.createLinearGradient(0, 0, 0, groundY)
    sky.addColorStop(0, css(c.skyTop))
    sky.addColorStop(1, css(c.skyLow))
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)

    if (this.night) {
      const star = Model.rng("stars")
      ctx.fillStyle = css(c.light, 0.55)
      for (let i = 0; i < 140; i++) {
        const size = 1 + star() * 1.6
        ctx.fillRect(star() * w, star() * groundY * 0.7, size, size)
      }
      ctx.beginPath()
      ctx.arc(w * 0.82, h * 0.14, unit * 2.2, 0, TAU)
      ctx.fillStyle = css(c.light, 0.9)
      ctx.fill()
    } else {
      const across = Math.max(0, Math.min(1, (alpineHour() - 7) / 11))
      ctx.beginPath()
      ctx.arc(w * (0.12 + 0.76 * across), h * (0.3 - 0.18 * Math.sin(across * Math.PI)), unit * 2.6, 0, TAU)
      ctx.fillStyle = css(c.light, 0.85)
      ctx.fill()
    }

    // The altitude scale, behind the range.
    ctx.fillStyle = css(c.light, 0.1)
    if (look === "details")
      for (let m = 1000; m <= 4000; m += 1000) ctx.fillRect(0, Math.round(this.altitudeY(m)), w, 1)

    this.ridge(ctx, "far", groundY - room * 0.18, room * 0.32, mix(c.skyLow, c.light, 0.1))
    this.ridge(ctx, "near", groundY - room * 0.05, room * 0.22, mix(c.skyLow, c.dark, 0.35))

    // Tallest first, so the lower peaks stand in front. Villages last, so no
    // neighbouring peak stands in front of one.
    const order = peaks.map((_, i) => i).sort((a, b) => peaks[b].top - peaks[a].top)
    for (const i of order) this.peak(ctx, peaks[i], this.geometry(i))
    peaks.forEach((row, i) => this.village(ctx, row, this.spots(i)))

    ctx.fillStyle = css(c.ground)
    ctx.fillRect(0, groundY, w, h - groundY)
  }

  ridge(ctx, seed, baseY, amp, color) {
    const next = Model.rng(seed)
    const p1 = next() * 6.28, p2 = next() * 6.28, p3 = next() * 6.28
    ctx.beginPath()
    ctx.moveTo(0, this.groundY)
    for (let x = 0; x <= this.w + 24; x += 24) {
      const u = x / this.w
      const n = Math.sin(u * 5 + p1) * 0.5 + Math.sin(u * 13 + p2) * 0.3 + Math.sin(u * 31 + p3) * 0.2
      ctx.lineTo(x, baseY - amp * (0.55 + 0.45 * n))
    }
    ctx.lineTo(this.w, this.groundY)
    ctx.closePath()
    ctx.fillStyle = css(color)
    ctx.fill()
  }

  cloud(ctx, seed, cx, cy, span, puffs, opacity) {
    const next = Model.rng(seed)
    ctx.fillStyle = css(this.c.light, opacity)
    for (let i = 0; i < puffs; i++) {
      const w = span * (0.35 + next() * 0.3)
      const h = w * (0.26 + next() * 0.1)
      const x = cx + (next() - 0.5) * span - w / 2
      const y = cy + (next() - 0.5) * h * 1.2 - h / 2
      ctx.beginPath()
      ctx.roundRect(x, y, w, h, h / 2)
      ctx.fill()
    }
  }

  peak(ctx, row, g) {
    const { c, groundY } = this
    const count = 41
    const profile = Model.peakProfile(row.name, count)
    const next = Model.rng(row.name + "/snow")
    const summitX = g.x0 + profile.summit * g.w
    const summitY = groundY - g.h

    const outline = () => {
      ctx.beginPath()
      ctx.moveTo(g.x0, groundY)
      for (let j = 0; j < count; j++)
        ctx.lineTo(g.x0 + j / (count - 1) * g.w, groundY - profile.heights[j] * g.h)
      ctx.lineTo(g.x0 + g.w, groundY)
      ctx.closePath()
    }

    outline()
    ctx.fillStyle = css(c.rock)
    ctx.fill()
    ctx.save()
    outline()
    ctx.clip()

    // Snow from the summit down to the snowline, with a torn lower edge.
    const cover = Model.snowCover(row)
    if (cover > 0) {
      const line = summitY + g.h * cover
      const tear = g.h * 0.07
      const steps = 26
      ctx.beginPath()
      ctx.moveTo(g.x0, summitY - 10)
      ctx.lineTo(g.x0 + g.w, summitY - 10)
      for (let s = steps; s >= 0; s--)
        ctx.lineTo(g.x0 + s / steps * g.w, line + (s % 2 === 0 ? -1 : 1) * tear * (0.3 + next() * 0.7))
      ctx.closePath()
      ctx.fillStyle = css(row.fresh >= 10 ? c.light : mix(c.light, c.rock, 0.3))
      ctx.fill()
    }

    // The side away from the light, down a crooked ridge from the summit.
    ctx.beginPath()
    ctx.moveTo(summitX, summitY - 4)
    let ridgeX = summitX
    for (let k = 1; k <= 8; k++) {
      ridgeX += (next() - 0.35) * g.w * 0.045
      ctx.lineTo(ridgeX, summitY + g.h * k / 8)
    }
    ctx.lineTo(g.x0 + g.w, groundY)
    ctx.lineTo(g.x0 + g.w, summitY - 4)
    ctx.closePath()
    ctx.fillStyle = css(c.dark, 0.32)
    ctx.fill()
    ctx.restore()

    // The sky over it.
    const kind = Model.skyKind(row)
    const span = this.span * 0.9
    const seed = row.name + "/cloud"
    if (kind === "snow" || kind === "rain" || kind === "cloud")
      this.cloud(ctx, seed, g.cx, summitY + g.h * 0.06, span, 6, 0.55)
    else if (kind === "partly")
      this.cloud(ctx, seed, g.cx + span * 0.2, summitY - g.h * 0.08, span * 0.6, 3, 0.4)
    else if (kind === "fog")
      this.cloud(ctx, seed, g.cx, summitY + g.h * 0.55, span * 1.2, 7, 0.4)
    if (kind === "rain") {
      ctx.strokeStyle = css(c.light, 0.45)
      ctx.lineWidth = 1.5
      for (let r = 0; r < 26; r++) {
        const rx = g.cx + (next() - 0.5) * span * 0.8
        const ry = summitY + g.h * (0.15 + next() * 0.7)
        ctx.beginPath()
        ctx.moveTo(rx, ry)
        ctx.lineTo(rx - 4, ry + 14)
        ctx.stroke()
      }
    }
  }

  // The resort's village at its base elevation, and the lift to the top station.
  village(ctx, row, at) {
    const { c } = this
    const next = Model.rng(row.name + "/village")
    const size = at.size, y = at.villageY, cx = at.villageX
    const snowy = row.depthValley !== null && row.depthValley >= 3
    const roofSnow = snowy ? Math.max(2, Math.min(size * 0.45, row.depthValley / 60 * size * 0.45 + 2)) : 0
    const wall = css(mix(c.dark, c.light, 0.1))
    const roof = css(mix(c.dark, c.light, 0.32))
    const windows = this.night ? css(c.accent) : css(c.dark, 0.55)

    const topX = at.stationX, topY = at.stationY
    ctx.strokeStyle = css(c.accent, 0.9)
    ctx.lineWidth = Math.max(1, size * 0.09)
    ctx.beginPath()
    ctx.moveTo(cx, y - size * 1.2)
    ctx.lineTo(topX, topY - size * 0.5)
    ctx.stroke()
    const pylons = Math.max(1, Math.round(Math.hypot(topX - cx, topY - y) / (size * 5)))
    for (let p = 1; p <= pylons; p++) {
      const along = p / (pylons + 1)
      const px = cx + (topX - cx) * along
      const py = (y - size * 1.2) + (topY - size * 0.5 - (y - size * 1.2)) * along
      ctx.fillStyle = css(c.dark, 0.75)
      ctx.fillRect(px - 1, py, 2, size * 0.9)
      // A cabin hanging between this pylon and the next.
      const gx = px + (topX - cx) / (pylons + 1) * 0.5
      const gy = py + (topY - y) / (pylons + 1) * 0.5
      ctx.fillStyle = css(c.accent)
      ctx.fillRect(gx - size * 0.2, gy + 1, size * 0.4, size * 0.38)
    }
    ctx.fillStyle = wall
    ctx.fillRect(topX - size * 0.75, topY - size * 0.6, size * 1.5, size * 0.6)
    ctx.fillStyle = roof
    ctx.fillRect(topX - size * 0.95, topY - size * 0.78, size * 1.9, size * 0.2)
    ctx.fillStyle = windows
    ctx.fillRect(topX - size * 0.45, topY - size * 0.42, size * 0.9, Math.max(2, size * 0.2))

    // The ledge it stands on.
    ctx.beginPath()
    ctx.ellipse(cx, y + size * 0.2, size * 4.2, size * 0.45, 0, 0, TAU)
    ctx.fillStyle = css(snowy ? c.light : mix(c.rock, c.dark, 0.35))
    ctx.fill()

    const house = (x, w, h, steeple) => {
      const top = y - h
      ctx.fillStyle = wall
      ctx.fillRect(x, top, w, h)
      const rise = steeple ? w * 1.5 : w * 0.55
      ctx.beginPath()
      ctx.moveTo(x - w * 0.12, top)
      ctx.lineTo(x + w / 2, top - rise)
      ctx.lineTo(x + w * 1.12, top)
      ctx.closePath()
      ctx.fillStyle = roof
      ctx.fill()
      if (roofSnow > 0) {
        const part = Math.min(0.85, roofSnow / rise + 0.35)
        ctx.beginPath()
        ctx.moveTo(x + w / 2 - (w * 0.62) * part, top - rise * (1 - part))
        ctx.lineTo(x + w / 2, top - rise - 1)
        ctx.lineTo(x + w / 2 + (w * 0.62) * part, top - rise * (1 - part))
        ctx.closePath()
        ctx.fillStyle = css(c.light)
        ctx.fill()
      }
      ctx.fillStyle = windows
      const pane = Math.max(2, Math.round(size * 0.22))
      if (steeple) ctx.fillRect(x + w / 2 - pane / 2, top + h * 0.2, pane, pane * 1.6)
      else {
        ctx.fillRect(x + w * 0.2, top + h * 0.35, pane, pane)
        if (w > size * 1.1) ctx.fillRect(x + w * 0.8 - pane, top + h * 0.35, pane, pane)
      }
    }

    let x = cx - size * 3.4
    const church = 1 + Math.floor(next() * 3)
    for (let i = 0; i < 5; i++) {
      if (i === church) {
        house(x, size * 0.6, size * 1.7, true)
        x += size * 0.95
      } else {
        const w = size * (1 + next() * 0.5)
        house(x, w, size * (0.75 + next() * 0.35), false)
        x += w + size * 0.3
      }
    }
  }

  // ---- Falling snow over the peaks where it snows now.
  get snowing() { return this.state.peaks.some(row => Model.skyKind(row) === "snow") }

  run() {
    const moving = this.snowing && !this.still.matches && !document.hidden
    if (moving && !this.timer)
      this.timer = setInterval(() => {
        this.t = (this.t + 0.0011) % 1
        this.drawSnow()
      }, 33)
    if (!moving && this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  drawSnow() {
    const ctx = this.context(1, 1)
    this.state.peaks.forEach((row, i) => {
      if (Model.skyKind(row) !== "snow") return
      const g = this.geometry(i)
      const w = this.span * 0.9, left = g.cx - w / 2, top = this.groundY - g.h
      ctx.save()
      ctx.beginPath()
      ctx.rect(left, top, w, g.h)
      ctx.clip()
      for (let f = 0; f < 46; f++) {
        const seed = (f * 0.61803398875) % 1
        const speed = 3 + (f % 4)
        const r = (2 + (f % 3)) / 2
        ctx.fillStyle = css(this.c.light, 0.35 + 0.15 * (f % 4))
        ctx.beginPath()
        ctx.arc(left + seed * w + Math.sin((this.t * speed * 2 + seed) * TAU) * 10 + r,
          top + ((seed * 11 + this.t * speed) % 1) * g.h + r, r, 0, TAU)
        ctx.fill()
      }
      ctx.restore()
    })
  }

  // ---- The writing.
  drawText(ctx) {
    ctx.textBaseline = "middle"
    this.footSize = this.fitFoot(ctx)
    this.state.peaks.forEach((row, i) => this.foot(ctx, row, this.geometry(i)))
    if (this.state.look !== "details") return
    this.font(ctx, 0.85)
    ctx.textAlign = "left"
    ctx.fillStyle = css(this.c.light, 0.45)
    for (const m of [1000, 2000, 3000, 4000])
      ctx.fillText(this.state.t("scene.metres", m), this.unit * 0.6, this.altitudeY(m) - this.unit * 0.85 * LINE / 2 - 2)
    this.state.peaks.forEach((row, i) => this.facts(ctx, row, this.spots(i)))
  }

  font(ctx, size, bold) {
    ctx.font = `${bold ? 700 : 400} ${this.unit * size}px ${FONT}`
  }

  // Names shrink together before the longest runs into its neighbour's.
  fitFoot(ctx) {
    const { t, format, peaks } = this.state
    this.font(ctx, 1.2, true)
    const widest = Math.max(1, ...peaks.map(row => ctx.measureText(row.name + t("scene.cm", format(row.next))).width))
    return 1.2 * Math.min(1, (this.slot - this.unit) / (widest + this.unit * 0.7))
  }

  // Under each mountain: whose it is, what is coming, and ten days of
  // snowfall on a baseline, with a mark under today.
  foot(ctx, row, g) {
    const { c, unit } = this
    const { t, format, look } = this.state
    const strips = look !== "names"
    const step = Math.round(unit * 0.4) + Math.round(unit * 0.2)
    const chart = Math.round(unit * 1.3)
    const stripH = chart + Math.round(unit * 0.55)
    const amount = row.next >= 1 ? t("scene.cm", format(row.next)) : ""

    this.font(ctx, this.footSize, true)
    const nameW = ctx.measureText(row.name).width
    const gap = amount ? unit * 0.7 : 0
    const width = nameW + gap + (amount ? ctx.measureText(amount).width : 0)

    const lineH = unit * 1.2 * LINE
    const height = lineH + (strips ? Math.round(unit * 0.2) + stripH : 0)
    const top = this.groundY + (this.footRoom - height) / 2
    const x = Math.max(unit * 0.5, Math.min(this.w - width - unit * 0.5, g.cx - width / 2))
    ctx.textAlign = "left"
    ctx.fillStyle = css(c.light)
    ctx.fillText(row.name, x, top + lineH / 2)
    if (amount) {
      ctx.fillStyle = row.next >= 20 ? css(c.ink) : css(c.light, 0.7)
      ctx.fillText(amount, x + nameW + gap, top + lineH / 2)
    }
    if (!strips) return

    const barW = Math.round(unit * 0.4)
    const todayGap = Math.round(unit * 0.45)
    const stripW = row.days.length * step + todayGap
    const sx = Math.round(x + width / 2 - stripW / 2)
    const base = Math.round(top + lineH + Math.round(unit * 0.2) + chart)
    ctx.fillStyle = css(c.light, 0.3)
    ctx.fillRect(sx, base, stripW, 1)
    row.days.forEach((day, d) => {
      if (day.cm < 0.5) return
      const past = d < row.today
      const h = Math.max(2, Math.round(chart * Math.min(1, day.cm / this.stripScale)))
      ctx.fillStyle = past ? css(c.light, 0.45) : css(c.ink)
      ctx.beginPath()
      ctx.roundRect(sx + d * step + (past ? 0 : todayGap), base - h, barW, h, Math.min(2, barW / 3))
      ctx.fill()
    })
    ctx.fillStyle = css(c.light)
    ctx.beginPath()
    ctx.roundRect(sx + row.today * step + todayGap, base + Math.round(unit * 0.25), barW, Math.max(2, Math.round(unit * 0.2)), 1)
    ctx.fill()
  }

  plaque(ctx, text, x, cy) {
    const { c, unit } = this
    this.font(ctx, 0.9)
    const w = ctx.measureText(text).width + unit
    const h = unit * 0.9 * LINE + unit * 0.45
    const left = Math.max(4, Math.min(this.w - w - 4, x))
    ctx.beginPath()
    ctx.roundRect(left + 0.5, cy - h / 2 + 0.5, w - 1, h - 1, unit * 0.3)
    ctx.fillStyle = css(c.dark, 0.82)
    ctx.fill()
    ctx.strokeStyle = css(c.light, 0.25)
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.fillStyle = css(c.light)
    ctx.textAlign = "center"
    ctx.fillText(text, left + w / 2, cy + 0.5)
  }

  outlined(ctx, text, x, y, color) {
    ctx.lineJoin = "round"
    ctx.lineWidth = 2.5
    ctx.strokeStyle = css(this.c.dark, 0.85)
    ctx.strokeText(text, x, y)
    ctx.fillStyle = color
    ctx.fillText(text, x, y)
  }

  // The facts, each where it is true.
  facts(ctx, row, at) {
    const { c, unit } = this
    const { t, format, dayLetter } = this.state
    const cm = value => value === null ? "–" : format(value)
    this.plaque(ctx, t("plaque.reading", row.base, cm(row.depthValley)),
      at.villageX + at.size * 4.6, at.villageY - at.size * 0.7)
    this.plaque(ctx, t("plaque.readingCold", row.top, cm(row.depth), row.temp === null ? "–" : format(Math.round(row.temp))),
      at.stationX + at.size * 1.5, at.stationY - at.size * 0.4)

    // Over the summit, from the bottom up: the peak, the resort, ten days of
    // snowfall, and what is coming.
    const gap = Math.round(unit * 0.25)
    const dayW = Math.round(unit * 0.95)
    const peakText = t("scene.peak", row.peak, row.summit)
    this.font(ctx, 0.9)
    let half = ctx.measureText(peakText).width / 2
    this.font(ctx, 1.25, true)
    half = Math.max(half, ctx.measureText(row.name).width / 2, dayW * row.days.length / 2)
    const x = Math.max(4 + half, Math.min(this.w - half - 4, at.summitX))
    let y = at.summitY - unit * 0.7
    ctx.textAlign = "center"

    y -= unit * 0.9 * LINE
    this.font(ctx, 0.9)
    this.outlined(ctx, peakText, x, y + unit * 0.9 * LINE / 2, css(c.light, 0.8))
    y -= gap + unit * 1.25 * LINE
    this.font(ctx, 1.25, true)
    this.outlined(ctx, row.name, x, y + unit * 1.25 * LINE / 2, css(c.light))

    if (row.next >= 1 || row.fresh >= 1) {
      const letterH = unit * 0.7 * LINE, chart = unit * 2.2
      y -= gap + letterH + 1 + chart
      const left = Math.round(x - dayW * row.days.length / 2)
      row.days.forEach((day, d) => {
        const past = d < row.today, isToday = d === row.today
        const cx = left + dayW * (d + 0.5)
        const w = Math.round(unit * 0.55)
        const h = Math.max(2, Math.round(chart * Math.min(1, day.cm / 50)))
        ctx.fillStyle = css(past ? c.light : c.ink, day.cm < 0.5 ? 0.25 : (past ? 0.5 : 1))
        ctx.fillRect(Math.round(cx - w / 2), Math.round(y + chart - h), w, h)
        this.font(ctx, 0.7, isToday)
        ctx.fillStyle = css(c.light, isToday ? 1 : (past ? 0.4 : 0.65))
        ctx.fillText(dayLetter(day.date), cx, y + chart + 1 + letterH / 2)
      })
    }
    if (row.next >= 1) {
      y -= gap + unit * 1.35 * LINE
      this.font(ctx, 1.35, true)
      this.outlined(ctx, t("scene.coming", format(row.next)), x, y + unit * 1.35 * LINE / 2,
        css(row.next >= 20 ? c.ink : c.light))
    }
  }
}
