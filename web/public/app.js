// The page around the scene: a screen is the resorts on it, a look and a
// color theme, kept on the server under the uid in the address.
import Model from "./model.js"
import Data from "./data.js"
import STRINGS from "./strings.js"
import THEMES from "./themes.js"
import Scene, { contrast, rgb } from "./scene.js"

const MAX = 12
const API = "/snow/api/"
const MINUTE = 60 * 1000
const $ = id => document.getElementById(id)

// ---- Language.
let lang = localStorage.getItem("snow-lang") || (/^de/i.test(navigator.language) ? "de" : "en")
function t(key, ...args) {
  return (STRINGS[lang][key] ?? key).replace(/%(\d)/g, (_, n) => args[n - 1] ?? "")
}
const locale = () => lang === "de" ? "de-CH" : "en-GB"
const format = value => new Intl.NumberFormat(locale()).format(value)
const cm = value => value === null || value === undefined ? "–" : format(Math.round(value))
const dayLetter = date => new Intl.DateTimeFormat(locale(), { weekday: "narrow" }).format(new Date(date + "T12:00:00"))

// ---- State.
const screen = { resorts: [], look: "bars", theme: THEMES[0].id }
let id = null
let rows = []
let points = null
let updatedAt = 0
let forecastState = "fetching"
let home = null
let sort = "next"
let filter = ""
let selected = null
let pinned = []      // Picks shown first; fixed while the list is open, so a new star doesn't move its row.
let hint = ""

const scene = new Scene($("scene"))
const theme = () => THEMES.find(item => item.id === screen.theme) || THEMES[0]
const picked = name => screen.resorts.includes(name)

function peaks() {
  const fits = Math.max(3, Math.min(8, Math.floor(innerWidth / 250)))
  return Model.sceneRows(rows, screen.resorts, Model.favoriteRows(rows, screen.resorts).length > 0 ? MAX : fits)
}

// ---- The forecast, for all visitors from our own function; straight from
//      Open-Meteo if that fails.
async function getJson(url, options) {
  const res = await fetch(url, options)
  if (!res.ok) throw Object.assign(new Error(url + " " + res.status), { status: res.status })
  return res.json()
}

function buildRows() {
  const resorts = Data.RESORTS.map(r => ({
    ...r, km: home ? Math.round(Model.distanceKm(home.latitude, home.longitude, r.lat, r.lon)) : null
  }))
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Zurich" }).format(new Date())
  return Model.parseForecast(points, resorts, today)
}

let fetching = false
async function refresh() {
  if (fetching) return
  fetching = true
  try {
    let answer
    try {
      answer = await getJson(API + "forecast")
    } catch {
      answer = { at: Date.now(), points: await getJson(Model.forecastUrl(Data.RESORTS)) }
    }
    const before = points
    points = answer.points
    const fresh = buildRows()
    if (fresh.length === 0) {
      points = before
      throw new Error("Unusable forecast")
    }
    rows = fresh
    updatedAt = answer.at
    forecastState = "ready"
  } catch (error) {
    console.warn(error)
    if (rows.length === 0) forecastState = "failed"
  }
  checkedAt = Date.now()
  fetching = false
  render()
}
let checkedAt = 0

// ---- The screen on the server.
let saveTimer = null
let unsaved = false
let status = ""

function change(patch) {
  Object.assign(screen, patch)
  unsaved = true
  status = "web.saving"
  clearTimeout(saveTimer)
  saveTimer = setTimeout(save, 400)
  render()
}

let saving = false
async function save() {
  clearTimeout(saveTimer)
  if (!unsaved || !id) return
  if (saving) { saveTimer = setTimeout(save, 400); return }
  saving = true
  unsaved = false
  try {
    await getJson(API + "screens/" + id, {
      method: "PUT", keepalive: true,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(screen)
    })
    if (!unsaved) status = "web.saved"
  } catch (error) {
    console.warn(error)
    unsaved = true
    status = "web.saveFailed"
    saveTimer = setTimeout(save, 5000)
  }
  saving = false
  renderStatus()
}

function take(data) {
  screen.resorts = data.resorts.filter(name => Data.RESORTS.some(r => r.name === name))
  screen.look = Model.SCENE_STYLES.includes(data.look) ? data.look : "bars"
  screen.theme = THEMES.some(item => item.id === data.theme) ? data.theme : THEMES[0].id
}

// Another device may have changed the screen.
async function pull() {
  if (!id || unsaved || saving) return
  const asked = id
  try {
    const data = await getJson(API + "screens/" + asked)
    if (unsaved || saving || id !== asked) return
    take(data)
    render()
  } catch (error) {
    console.warn(error)
  }
}

async function create(button) {
  button.disabled = true
  $("createError").textContent = ""
  if (button === $("create")) button.textContent = t("web.creating")
  try {
    const data = await getJson(API + "screens", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resorts: [], look: "bars", theme: screen.theme })
    })
    await save()
    history.pushState(null, "", "/snow/" + data.id)
    id = data.id
    take(data)
    status = ""
    showScreen()
    $("keep").hidden = false
    openPanel()
  } catch (error) {
    console.warn(error)
    $("createError").textContent = t("web.createFailed")
    if (button !== $("create")) { hint = t("web.createFailed"); render() }
  }
  button.disabled = false
  $("create").textContent = t("web.new")
}

// ---- Pages: the landing page at /snow/, a screen at /snow/<uid>.
function showLanding(message) {
  id = null
  closePanel()
  closeThemes()
  $("bar").hidden = true
  $("landing").hidden = false
  $("landingText").dataset.t = message || "web.tagline"
  $("landingText").textContent = t($("landingText").dataset.t)
  Object.assign(screen, { resorts: [], look: "names" })
  document.body.classList.remove("idle")
  render()
}

function showScreen() {
  $("landing").hidden = true
  $("bar").hidden = false
  wake()
  render()
}

async function route() {
  const uid = location.pathname.match(/^\/snow\/([^/]+)\/?$/)?.[1]
  if (!uid || uid === "index.html") return showLanding()
  try {
    const data = await getJson(API + "screens/" + encodeURIComponent(uid))
    id = uid
    take(data)
    showScreen()
  } catch (error) {
    showLanding(error.status === 404 ? "web.missing" : "web.loadFailed")
  }
}

// ---- Picking.
function toggle(name) {
  if (!id) return
  if (!picked(name) && screen.resorts.length >= MAX) {
    hint = t("web.full", MAX)
    return render()
  }
  hint = ""
  selected = name
  change({ resorts: Model.toggleFavorite(screen.resorts, name) })
}

function listed() {
  return Model.sortRows(Model.filterRows(rows, filter), sort, pinned)
}

function setSort(mode) {
  sort = mode
  hint = ""
  pinned = screen.resorts.slice()
  selected = null
  if (mode === "near" && !home) locate()
  render()
  $("rows").scrollTop = 0
}

function locate() {
  const denied = () => { hint = t("web.noLocation"); render() }
  if (!navigator.geolocation) return denied()
  hint = t("web.locating")
  navigator.geolocation.getCurrentPosition(at => {
    // Stays on this page; it is neither saved nor sent anywhere.
    home = { latitude: at.coords.latitude, longitude: at.coords.longitude }
    hint = ""
    if (points) rows = buildRows()
    render()
  }, denied, { maximumAge: 60 * MINUTE, timeout: 10000 })
}

function openPanel() {
  pinned = screen.resorts.slice()
  hint = ""
  closeThemes()
  $("panel").hidden = false
  $("openPanel").setAttribute("aria-expanded", "true")
  wake()
  render()
  if (matchMedia("(pointer: fine)").matches) $("rows").querySelector(".current .pick")?.focus({ preventScroll: true })
}
function closePanel() {
  if ($("panel").hidden) return
  const inside = $("panel").contains(document.activeElement)
  $("panel").hidden = true
  $("openPanel").setAttribute("aria-expanded", "false")
  if (inside) $("openPanel").focus()
  wake()
}
function openThemes() {
  $("themes").hidden = false
  $("colors").setAttribute("aria-expanded", "true")
}
function closeThemes() {
  const inside = $("themes").contains(document.activeElement)
  $("themes").hidden = true
  $("colors").setAttribute("aria-expanded", "false")
  if (inside) $("colors").focus()
}

// ---- Drawing the page.
function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

function render() {
  const colors = theme()
  const style = document.documentElement.style
  style.setProperty("--bg", colors.bg)
  style.setProperty("--fg", colors.fg)
  style.setProperty("--accent", colors.accent)
  const on = color => contrast(rgb(color), rgb(colors.accent))
  style.setProperty("--on-accent", on(colors.bg) > on(colors.fg) ? colors.bg : colors.fg)
  document.querySelector("meta[name=theme-color]").content = colors.bg

  const shown = peaks()
  scene.set({ peaks: shown, look: screen.look, theme: colors, t, format, dayLetter })
  $("scene").setAttribute("aria-label", t("web.scene", shown.map(row => `${row.name} ${t("scene.cm", format(row.next))}`).join(", ")))
  $("notice").hidden = forecastState === "ready" || !$("landing").hidden
  $("notice").textContent = t(forecastState === "failed" ? "web.failed" : "state.fetching")

  for (const button of $("looks").children) button.setAttribute("aria-pressed", button.dataset.look === screen.look)
  for (const button of $("themes").children) button.setAttribute("aria-pressed", button.dataset.theme === colors.id)
  $("themeName").textContent = colors.name
  if (!$("panel").hidden) renderPanel()
}

function renderStatus() {
  $("status").textContent = status ? t(status) : ""
}

function renderPanel() {
  const list = listed()
  if (!list.some(row => row.name === selected)) selected = list[0]?.name ?? null
  const row = list.find(item => item.name === selected)
  const maxDay = Math.max(15, Model.maxDayCm(rows))

  for (const button of $("tabs").children) button.setAttribute("aria-pressed", button.dataset.sort === sort)
  $("figureUnit").textContent = sort === "near" ? "km" : "cm"
  $("hint").textContent = hint || (filter && list.length === 0 && rows.length > 0 ? t("search.none")
    : screen.resorts.length === 0 && rows.length > 0 ? t("web.empty") : "")

  // Rebuilding the list drops the focus; put it back where it was.
  const focus = document.activeElement?.closest?.("#rows button")
  const focused = focus && [focus.parentNode.dataset.name, focus.className]
  $("rows").replaceChildren(...list.map(item => {
    const on = picked(item.name)
    const star = el("button", { className: "star", textContent: on ? "★" : "☆", ariaPressed: String(on) })
    star.setAttribute("aria-label", t(on ? "web.removeNamed" : "web.addNamed", item.name))
    const figure = sort === "near" ? cm(item.km) : cm(item[sort])
    const spark = el("span", { className: "spark" }, ...item.days.map((day, d) => {
      const bar = el("i", { className: (d < item.today ? "past" : "") + (day.cm < 0.5 ? " dry" : "") })
      bar.style.height = Math.max(1, Math.round(16 * Math.min(1, day.cm / maxDay))) + "px"
      return bar
    }))
    const pick = el("button", { className: "pick", title: `${item.peak} ${item.summit} m` },
      el("span", { textContent: item.name }), spark, el("b", { textContent: figure }))
    const li = el("li", { className: item.name === selected ? "current" : "" }, star, pick)
    li.dataset.name = item.name
    return li
  }))
  if (focused) {
    const li = [...$("rows").children].find(node => node.dataset.name === focused[0])
    li?.querySelector("." + focused[1])?.focus({ preventScroll: true })
  }

  document.querySelector(".detail").style.visibility = row ? "" : "hidden"
  if (row) renderDetail(row, maxDay)
  renderMap(list, row)
  $("count").textContent = t("web.count", screen.resorts.length, MAX)
  $("lang").textContent = lang === "de" ? "English" : "Deutsch"
  $("source").textContent = updatedAt
    ? t("source", new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit" }).format(updatedAt)) : "Open-Meteo"
  renderStatus()
}

function renderDetail(row, maxDay) {
  $("name").textContent = row.name
  $("where").textContent = t("web.where", row.peak, row.summit, row.country, row.base, row.top)
    + (row.km === null ? "" : " · " + t("web.km", format(row.km)))
  $("next").textContent = cm(row.next)
  $("next").parentNode.classList.toggle("lots", row.next >= 20)
  $("fresh").textContent = cm(row.fresh) + " cm"
  $("depth").textContent = `${cm(row.depth)} / ${cm(row.depthValley)} cm`
  $("tempLabel").textContent = t("hero.temp", row.upper)
  $("temp").textContent = row.temp === null ? "–" : format(Math.round(row.temp)) + "°"
  $("toggle").textContent = t(picked(row.name) ? "web.remove" : "web.add")
  $("report").href = Model.reportUrl(row)
  $("chart").replaceChildren(...row.days.map((day, d) => {
    const bar = el("i")
    bar.style.height = Math.max(2, Math.round(66 * Math.min(1, day.cm / maxDay))) + "px"
    return el("div", { className: [d < row.today && "past", d === row.today && "today", day.cm < 0.5 && "dry"].filter(Boolean).join(" ") },
      el("span", { textContent: day.cm >= 0.5 ? cm(day.cm) : "" }), bar, el("span", { textContent: dayLetter(day.date) }))
  }))
}

function renderMap(list, row) {
  const box = $("map")
  if (matchMedia("(max-width: 820px)").matches) box.style.height = Math.round(box.clientWidth / Model.mapAspect()) + "px"
  else box.style.height = ""
  // The map keeps its shape inside whatever room is left.
  const w = Math.min(box.clientWidth, box.clientHeight * Model.mapAspect())
  const h = w / Model.mapAspect()
  const dx = (box.clientWidth - w) / 2
  const at = (lon, lat) => {
    const p = Model.project(lon, lat, w, h)
    return { x: p.x + dx, y: p.y }
  }
  const colors = theme()
  const canvas = box.querySelector("canvas")
  const ratio = devicePixelRatio || 1
  canvas.width = box.clientWidth * ratio
  canvas.height = box.clientHeight * ratio
  const ctx = canvas.getContext("2d")
  ctx.scale(ratio, ratio)
  ctx.lineJoin = "round"
  for (const country of ["AT", "CH"]) {
    ctx.beginPath()
    for (const [lon, lat] of Data.BORDERS[country]) {
      const p = at(lon, lat)
      ctx.lineTo(p.x, p.y)
    }
    ctx.closePath()
    ctx.fillStyle = colors.fg + "0d"
    ctx.fill()
    ctx.strokeStyle = colors.fg + "59"
    ctx.stroke()
  }
  if (home) {
    const p = at(home.longitude, home.latitude)
    ctx.translate(p.x, p.y)
    ctx.rotate(Math.PI / 4)
    ctx.fillStyle = colors.fg
    ctx.fillRect(-3.5, -3.5, 7, 7)
  }

  const most = Math.max(20, Model.bestNext(rows)?.next ?? 0)
  $("dots").replaceChildren(...list.map(item => {
    const p = at(item.lon, item.lat)
    const current = item === row
    const dot = el("button", { tabIndex: -1, title: item.name, className: (current ? "current" : "") + (picked(item.name) ? " picked" : "") })
    dot.dataset.name = item.name
    dot.setAttribute("aria-hidden", "true")
    const size = 5 + 12 * item.next / most
    dot.style.cssText = `left:${p.x}px;top:${p.y}px;width:${size}px;height:${size}px;`
      + `--c:var(${item.next >= 1 ? "--accent" : "--fg"});--o:${current ? 95 : item.next >= 1 ? 55 : 30}%`
    return dot
  }))
  const label = $("mapLabel")
  label.textContent = row ? row.name : ""
  if (row) {
    const p = at(row.lon, row.lat)
    const offset = 8 + 6 * row.next / most
    const right = p.x + offset + label.offsetWidth <= box.clientWidth
    label.style.left = (right ? p.x + offset : p.x - offset - label.offsetWidth) + "px"
    label.style.top = p.y + "px"
  }
}

function translate() {
  document.documentElement.lang = lang
  document.title = t("title")
  for (const node of document.querySelectorAll("[data-t]")) node.textContent = t(node.dataset.t)
  for (const node of document.querySelectorAll("[data-label]")) {
    node.setAttribute("aria-label", t(node.dataset.label))
    if (node.tagName === "BUTTON") node.title = t(node.dataset.label)
  }
  for (const node of document.querySelectorAll("[data-placeholder]")) {
    node.placeholder = t(node.dataset.placeholder)
    node.setAttribute("aria-label", node.placeholder)
  }
  $("looks").replaceChildren(...Model.SCENE_STYLES.map(look => {
    const button = el("button", { textContent: t("web.look." + look) })
    button.dataset.look = look
    return button
  }))
  $("tabs").replaceChildren(...Model.SORT_MODES.map(mode => {
    const button = el("button", { textContent: t("sort." + mode) })
    button.dataset.sort = mode
    return button
  }))
  render()
}

// ---- The bar slips away when nothing happens, and leaves the mountains.
let idleTimer = null
function wake() {
  document.body.classList.remove("idle")
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    const busy = !$("panel").hidden || !$("themes").hidden || !$("landing").hidden
    if (busy) wake()
    else document.body.classList.add("idle")
  }, 4000)
}

async function copyLink(button) {
  let said = "web.copied"
  try {
    await navigator.clipboard.writeText(location.href)
  } catch {
    said = "web.copyFailed"
  }
  if (button === $("keepCopy")) {
    button.textContent = t(said)
    setTimeout(() => { button.textContent = t("web.copy") }, 2500)
  } else {
    const note = el("span", { textContent: t(said) })
    note.setAttribute("role", "status")
    button.querySelector("span")?.remove()
    button.append(note)
    setTimeout(() => note.remove(), 2500)
  }
}

function fullscreen() {
  if (document.fullscreenElement) document.exitFullscreen()
  else document.documentElement.requestFullscreen?.().catch(error => console.warn(error))
}

// ---- Events.
$("create").onclick = () => create($("create"))
$("another").onclick = () => create($("another"))
$("openPanel").onclick = () => $("panel").hidden ? openPanel() : closePanel()
$("closePanel").onclick = closePanel
$("colors").onclick = () => $("themes").hidden ? openThemes() : closeThemes()
$("copy").onclick = () => copyLink($("copy"))
$("keepCopy").onclick = () => copyLink($("keepCopy"))
$("keepClose").onclick = () => { $("keep").hidden = true; render() }
$("full").onclick = fullscreen
$("full").hidden = !document.documentElement.requestFullscreen
$("toggle").onclick = () => toggle(selected)
$("lang").onclick = () => {
  lang = lang === "de" ? "en" : "de"
  localStorage.setItem("snow-lang", lang)
  hint = ""
  translate()
}
$("looks").onclick = event => {
  const look = event.target.closest("button")?.dataset.look
  if (look) change({ look })
}
$("tabs").onclick = event => {
  const mode = event.target.closest("button")?.dataset.sort
  if (mode) setSort(mode)
}
$("search").oninput = event => {
  filter = event.target.value
  selected = null
  render()
}
$("rows").onclick = event => {
  const name = event.target.closest("li")?.dataset.name
  if (!name) return
  if (event.target.closest(".star")) toggle(name)
  else { selected = name; render() }
}
$("dots").onclick = event => {
  const name = event.target.closest("button")?.dataset.name
  if (!name) return
  selected = name
  render()
  $("rows").querySelector(".current")?.scrollIntoView({ block: "nearest" })
}
$("themes").append(...THEMES.map(item => {
  const stripes = el("i", {}, ...[item.bg, item.fg, item.accent].map(color => {
    const stripe = el("b")
    stripe.style.background = color
    return stripe
  }))
  const button = el("button", {}, stripes, item.name)
  button.dataset.theme = item.id
  return button
}))
$("themes").onclick = event => {
  const next = event.target.closest("button")?.dataset.theme
  if (next) change({ theme: next })
}
$("scene").onclick = () => { closeThemes(); closePanel() }

function step(by) {
  const list = listed()
  const at = list.findIndex(row => row.name === selected)
  selected = list[Math.max(0, Math.min(list.length - 1, at + by))]?.name ?? null
  render()
  $("rows").querySelector(".current")?.scrollIntoView({ block: "nearest" })
}

// The plugin's keys.
addEventListener("keydown", event => {
  if (event.ctrlKey || event.metaKey || event.altKey || !id) return
  wake()
  const open = !$("panel").hidden
  if (event.key === "Escape") {
    if (!$("themes").hidden) closeThemes()
    else if (filter) { filter = $("search").value = ""; render() }
    else closePanel()
    return
  }
  if (event.target === $("search")) {
    if (event.key === "ArrowDown") { step(1); event.preventDefault() }
    if (event.key === "ArrowUp") { step(-1); event.preventDefault() }
    if (event.key === "Enter" && selected) toggle(selected)
    return
  }
  const modes = Model.SORT_MODES
  const turn = by => setSort(modes[(modes.indexOf(sort) + by + modes.length) % modes.length])
  const keys = {
    m: () => open ? closePanel() : openPanel(),
    b: () => change({ look: Model.SCENE_STYLES[(Model.SCENE_STYLES.indexOf(screen.look) + 1) % 3] }),
    r: refresh,
    "/": () => { if (!open) openPanel(); $("search").focus() }
  }
  if (open) Object.assign(keys, {
    j: () => step(1), ArrowDown: () => step(1), k: () => step(-1), ArrowUp: () => step(-1),
    l: () => turn(1), s: () => turn(1), h: () => turn(-1),
    g: () => step(-Infinity), G: () => step(Infinity),
    f: () => selected && toggle(selected)
  })
  const act = keys[event.key]
  if (act) { event.preventDefault(); act() }
})
for (const type of ["pointermove", "pointerdown", "focusin"]) addEventListener(type, wake, { passive: true })
addEventListener("popstate", async () => { await save(); route() })
addEventListener("resize", () => render())
addEventListener("pagehide", save)
document.addEventListener("visibilitychange", () => {
  if (document.hidden) save()
  else { pull(); tick() }
})

// A screen may stay up for weeks: keep the forecast and the picks current.
function tick() {
  if (document.hidden) return
  if (Date.now() - checkedAt > (forecastState === "failed" ? 2 : 30) * MINUTE) refresh()
}
setInterval(tick, MINUTE)
setInterval(() => { if (!document.hidden) pull() }, 10 * MINUTE)

document.fonts.load('700 12px "JetBrains Mono"').then(() => document.fonts.load('12px "JetBrains Mono"')).then(() => scene.draw(), () => {})
translate()
route()
refresh()
