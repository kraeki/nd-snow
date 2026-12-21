// Pure logic for nd-snow: which resorts are in reach, the Open-Meteo request
// for them, and turning its answer into rows the panel draws. No QML here, so
// it runs under node for tests (see test.js).

var PAST_DAYS = 3
var FORECAST_DAYS = 7
var SORT_MODES = ["next", "fresh", "depth", "near"]

// Map window: the Alps from Geneva to Salzburg.
var MAP = { lon0: 5.8, lon1: 13.2, lat0: 45.7, lat1: 47.95 }

function num(value, lo, hi) {
  var n = typeof value === "number" ? value : parseFloat(String(value))
  if (!isFinite(n)) return null
  return Math.max(lo, Math.min(hi, n))
}

function mapAspect() {
  var midLat = (MAP.lat0 + MAP.lat1) / 2
  return ((MAP.lon1 - MAP.lon0) * Math.cos(midLat * Math.PI / 180)) / (MAP.lat1 - MAP.lat0)
}

function project(lon, lat, width, height) {
  return {
    x: (lon - MAP.lon0) / (MAP.lon1 - MAP.lon0) * width,
    y: (MAP.lat1 - lat) / (MAP.lat1 - MAP.lat0) * height
  }
}

function distanceKm(lat1, lon1, lat2, lon2) {
  var rad = Math.PI / 180
  var dLat = (lat2 - lat1) * rad
  var dLon = (lon2 - lon1) * rad
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

// {latitude, longitude, name} from weather.json, geo.omarchy.org or settings;
// null when it holds no usable coordinates.
function parseHome(raw) {
  try {
    var data = typeof raw === "string" ? JSON.parse(raw) : raw
    if (!data || typeof data !== "object") return null
    var lat = num(data.latitude, -90, 90)
    var lon = num(data.longitude, -180, 180)
    if (lat === null || lon === null) return null
    if (data.latitude === null || data.longitude === null) return null
    return { latitude: lat, longitude: lon, name: typeof data.name === "string" ? data.name.slice(0, 60) : "" }
  } catch (e) {
    return null
  }
}

// The elevation the mountain reading is taken at: three quarters up the lifts.
function upperElevation(resort) {
  return Math.round(resort.base + (resort.top - resort.base) * 0.75)
}

function resortsInReach(resorts, home, radiusKm) {
  var out = []
  if (!home) return out
  for (var i = 0; i < resorts.length; i++) {
    var r = resorts[i]
    var km = distanceKm(home.latitude, home.longitude, r.lat, r.lon)
    if (km <= radiusKm) out.push({ name: r.name, country: r.country, lat: r.lat, lon: r.lon, base: r.base, top: r.top, q: r.q, peak: r.peak, summit: r.summit, km: Math.round(km) })
  }
  return out
}

// One request for all resorts: two points each, valley then mountain.
function forecastUrl(resorts) {
  var lat = [], lon = [], elev = []
  for (var i = 0; i < resorts.length; i++) {
    var r = resorts[i]
    lat.push(r.lat, r.lat)
    lon.push(r.lon, r.lon)
    elev.push(r.base, upperElevation(r))
  }
  return "https://api.open-meteo.com/v1/forecast"
    + "?latitude=" + lat.join(",")
    + "&longitude=" + lon.join(",")
    + "&elevation=" + elev.join(",")
    + "&daily=snowfall_sum,temperature_2m_max,temperature_2m_min,weather_code"
    + "&current=snow_depth,temperature_2m,snowfall,weather_code,cloud_cover,is_day"
    + "&past_days=" + PAST_DAYS
    + "&forecast_days=" + FORECAST_DAYS
    + "&timezone=Europe%2FZurich"
}

function depthCm(point) {
  var d = point && point.current ? num(point.current.snow_depth, 0, 20) : null
  return d === null ? null : Math.round(d * 100)
}

function sum(days, from, to) {
  var total = 0
  for (var i = Math.max(0, from); i < Math.min(days.length, to); i++) total += days[i].cm
  return Math.round(total)
}

// Open-Meteo's answer → one row per resort. Returns [] when the answer is not
// what was asked for, so a bad response never replaces good rows.
function parseForecast(raw, resorts, todayString) {
  var data
  try {
    data = typeof raw === "string" ? JSON.parse(raw) : raw
  } catch (e) {
    return []
  }
  if (data && !Array.isArray(data) && data.daily) data = [data]
  if (!Array.isArray(data) || data.length !== resorts.length * 2) return []

  var rows = []
  for (var i = 0; i < resorts.length; i++) {
    var r = resorts[i]
    var valley = data[i * 2]
    var mountain = data[i * 2 + 1]
    var daily = mountain && mountain.daily
    if (!daily || !Array.isArray(daily.time) || !Array.isArray(daily.snowfall_sum)) continue

    var days = []
    var today = -1
    var count = Math.min(daily.time.length, PAST_DAYS + FORECAST_DAYS)
    for (var d = 0; d < count; d++) {
      var date = String(daily.time[d]).slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
      if (date === todayString) today = days.length
      days.push({
        date: date,
        cm: num(daily.snowfall_sum[d], 0, 500) || 0,
        tmax: daily.temperature_2m_max ? num(daily.temperature_2m_max[d], -60, 50) : null,
        tmin: daily.temperature_2m_min ? num(daily.temperature_2m_min[d], -60, 50) : null,
        code: daily.weather_code ? num(daily.weather_code[d], 0, 99) : null
      })
    }
    if (days.length === 0) continue
    if (today < 0) today = Math.min(PAST_DAYS, days.length - 1)

    var current = mountain.current || {}
    rows.push({
      name: r.name, country: r.country, lat: r.lat, lon: r.lon, base: r.base, top: r.top, q: r.q, km: r.km,
      peak: String(r.peak || ""), summit: Math.max(r.top, num(r.summit, 0, 9000) || 0),
      upper: upperElevation(r),
      days: days,
      today: today,
      fresh: sum(days, today - PAST_DAYS, today),
      next: sum(days, today, days.length),
      todayCm: days[today].cm,
      depth: depthCm(mountain),
      depthValley: depthCm(valley),
      temp: num(current.temperature_2m, -60, 50),
      snowing: (num(current.snowfall, 0, 100) || 0) > 0,
      code: num(current.weather_code, 0, 99),
      cloud: num(current.cloud_cover, 0, 100),
      night: num(current.is_day, 0, 1) === 0
    })
  }
  return rows
}

function sortValue(row, mode) {
  if (mode === "fresh") return row.fresh
  if (mode === "depth") return row.depth === null ? -1 : row.depth
  if (mode === "near") return -row.km
  return row.next
}

// Favorites first, each group ordered by the sort mode.
function sortRows(rows, mode, favorites) {
  var out = rows.slice()
  var favs = favorites || []
  out.sort(function(a, b) {
    var pinned = (favs.indexOf(b.name) !== -1 ? 1 : 0) - (favs.indexOf(a.name) !== -1 ? 1 : 0)
    if (pinned !== 0) return pinned
    var diff = sortValue(b, mode) - sortValue(a, mode)
    if (diff !== 0) return diff
    if (b.next !== a.next) return b.next - a.next
    return a.km - b.km
  })
  return out
}

// The resort with the most snow coming; null when nothing is forecast.
function bestNext(rows) {
  var best = null
  for (var i = 0; i < rows.length; i++)
    if (rows[i].next > 0 && (!best || rows[i].next > best.next)) best = rows[i]
  return best
}

function maxDayCm(rows) {
  var max = 0
  for (var i = 0; i < rows.length; i++)
    for (var d = 0; d < rows[i].days.length; d++) max = Math.max(max, rows[i].days[d].cm)
  return max
}

// How many flakes fall in the hero for a day's snowfall: none for a dry day.
function flakeCount(todayCm) {
  if (!(todayCm >= 0.5)) return 0
  return Math.max(8, Math.min(70, Math.round(todayCm * 2.5)))
}

function reportUrl(row) {
  return "https://www.bergfex.ch/suchen/?q=" + encodeURIComponent(String(row && row.q || ""))
}

// Lower case without accents, so "kuhtai" finds Kühtai and "zurs" Lech Zürs.
function fold(text) {
  var plain = { "ä": "a", "ö": "o", "ü": "u", "é": "e", "è": "e", "ê": "e", "à": "a", "â": "a", "ß": "ss", "ç": "c", "î": "i", "ô": "o" }
  return String(text || "").toLowerCase().replace(/[äöüéèêàâßçîô]/g, function(c) { return plain[c] })
}

// Rows whose resort, mountain or country has every word of the query.
function filterRows(rows, query) {
  var words = fold(query).split(/\s+/).filter(function(word) { return word !== "" })
  if (words.length === 0) return rows
  return rows.filter(function(row) {
    var hay = fold(row.name + " " + (row.peak || "") + " " + row.country)
    return words.every(function(word) { return hay.indexOf(word) !== -1 })
  })
}

function favoriteRows(rows, favorites) {
  var favs = favorites || []
  return rows.filter(function(row) { return favs.indexOf(row.name) !== -1 })
}

// ---- Settings file: {favorites, radiusKm, refreshMinutes, alerts, alertCm,
//      scene, latitude, longitude}. Anything missing or odd takes its default.
// The wallpaper's looks, least to most on screen: the resort's name and the
// snow coming; those with the ten-day strip; those with the facts on the
// mountains.
var SCENE_STYLES = ["names", "bars", "details"]

// What b steps to next: through the styles, then off, then round again.
function nextScene(on, style) {
  if (!on) return { scene: true, sceneStyle: SCENE_STYLES[0] }
  var at = SCENE_STYLES.indexOf(style)
  if (at === SCENE_STYLES.length - 1) return { scene: false, sceneStyle: style }
  return { scene: true, sceneStyle: SCENE_STYLES[at + 1] }
}

function parseSettings(raw) {
  var data = {}
  try {
    var parsed = JSON.parse(String(raw || "{}"))
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed
  } catch (e) {}
  var favorites = []
  if (Array.isArray(data.favorites))
    for (var i = 0; i < data.favorites.length && favorites.length < 100; i++)
      if (typeof data.favorites[i] === "string" && favorites.indexOf(data.favorites[i]) === -1)
        favorites.push(data.favorites[i].slice(0, 80))
  var radius = num(data.radiusKm, 20, 1000)
  var refresh = num(data.refreshMinutes, 0, 1440)
  var alertCm = num(data.alertCm, 1, 300)
  return {
    favorites: favorites,
    radiusKm: radius === null ? 350 : Math.round(radius),
    refreshMinutes: refresh === null ? 120 : Math.round(refresh),
    alerts: data.alerts !== false,
    alertCm: alertCm === null ? 20 : Math.round(alertCm),
    // Off until asked for: a plugin does not take over the wallpaper unasked.
    scene: data.scene === true,
    sceneStyle: SCENE_STYLES.indexOf(data.sceneStyle) !== -1 ? data.sceneStyle : "bars",
    latitude: num(data.latitude, -90, 90),
    longitude: num(data.longitude, -180, 180)
  }
}

function toggleFavorite(favorites, name) {
  var out = (favorites || []).slice()
  var at = out.indexOf(name)
  if (at === -1) out.push(name)
  else out.splice(at, 1)
  return out
}

// ---- Alerts for favorites. `sent` is the list of keys already notified;
//      `hour` is the local hour. Returns [{key, kind, name, cm, date}], plus
//      `covers`: further keys the same notification speaks for.
//      dump: a day from today on with at least alertCm forecast (one per
//      resort: its biggest day). bluebird: from 17:00, a clear tomorrow after
//      at least three quarters of alertCm fell yesterday and today.
function alertsFor(rows, sent, alertCm, hour) {
  var out = []
  var done = sent || []
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i]
    var best = null
    var keys = []
    for (var d = row.today; d < row.days.length; d++) {
      var day = row.days[d]
      if (day.cm < alertCm) continue
      var key = "dump:" + row.name + ":" + day.date
      if (done.indexOf(key) !== -1) continue
      keys.push(key)
      if (!best || day.cm > best.cm) best = { key: key, kind: "dump", name: row.name, cm: Math.round(day.cm), date: day.date }
    }
    if (best) {
      best.covers = keys
      out.push(best)
    }

    var tomorrow = row.days[row.today + 1]
    if (hour >= 17 && tomorrow && tomorrow.code !== null && tomorrow.code <= 1) {
      var fresh = row.days[row.today].cm + (row.today > 0 ? row.days[row.today - 1].cm : 0)
      var blue = "bluebird:" + row.name + ":" + tomorrow.date
      if (fresh >= alertCm * 0.75 && done.indexOf(blue) === -1)
        out.push({ key: blue, kind: "bluebird", name: row.name, cm: Math.round(fresh), date: tomorrow.date, covers: [blue] })
    }
  }
  return out
}

// Sent keys end in a date; ones older than yesterday can never match again.
function pruneSent(sent, yesterdayString) {
  return (sent || []).filter(function(key) {
    return typeof key === "string" && key.slice(-10) >= yesterdayString
  }).slice(-500)
}

// ---- Scene (the wallpaper). Everything is derived from the rows, so the same
//      data always draws the same mountains.

// Small seeded generator: the same name always grows the same peak.
function rng(text) {
  var h = 2166136261
  for (var i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  var state = h >>> 0
  return function() {
    state = (state + 0x6D2B79F5) >>> 0
    var t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// The resorts the scene shows, west to east: the favorites, or with none the
// ones with the most snow coming.
function sceneRows(rows, favorites, max) {
  var picked = favoriteRows(rows, favorites)
  if (picked.length === 0) picked = sortRows(rows, "next")
  picked = sortRows(picked, "next").slice(0, Math.max(1, max))
  picked.sort(function(a, b) { return a.lon - b.lon })
  return picked
}

// A jagged ridgeline: `count` heights in 0..1 across the peak's width, one
// summit, the same every time for the same name.
function peakProfile(name, count) {
  var next = rng(name)
  var summit = 0.4 + next() * 0.2
  // A shoulder: a lower second top on one side of the summit.
  var shoulder = summit + (next() < 0.5 ? -1 : 1) * (0.2 + next() * 0.08)
  var shoulderHeight = 0.42 + next() * 0.22
  var rough = []
  for (var i = 0; i < count; i++) rough.push(next())
  var out = []
  for (var j = 0; j < count; j++) {
    var u = j / (count - 1)
    var side = u < summit ? u / summit : (1 - u) / (1 - summit)
    var base = Math.pow(side, 1.15)
    var lift = shoulderHeight * Math.max(0, 1 - Math.abs(u - shoulder) / 0.17)
    var edge = Math.min(1, Math.min(u, 1 - u) * 8)
    var jag = (rough[j] - 0.5) * 0.1 * edge
    out.push(Math.max(0, Math.min(0.97, Math.max(base, lift * edge) + jag)))
  }
  out[Math.round(summit * (count - 1))] = 1
  out[0] = 0
  out[count - 1] = 0
  return { heights: out, summit: summit }
}

// How far down the peak the snow reaches, 0 (bare) to 1 (to the valley).
// ---- One altitude scale for the whole range: the ground line is GROUND_M,
//      the tallest summit SUMMIT_M.
var GROUND_M = 400
var SUMMIT_M = 4500

// Peak height as a share of the room for mountains, from the real summit.
function peakHeight(row) {
  return Math.max(0.2, Math.min(1, (row.summit - GROUND_M) / (SUMMIT_M - GROUND_M)))
}

// How far up its own peak an elevation sits, 0 (ground line) to 1 (summit).
function heightOnPeak(row, elevation) {
  return Math.max(0, Math.min(1, (elevation - GROUND_M) / Math.max(1, row.summit - GROUND_M)))
}

// Where the top lift station stands on its peak: 1 when the lifts reach the summit.
function stationHeight(row) {
  return heightOnPeak(row, row.top)
}

// Where the ridgeline left of the summit passes a height (0..1), as a share
// of the peak's width: the spot on the skyline for something at that height.
function ridgeAt(profile, height) {
  var count = profile.heights.length
  var j = Math.round(profile.summit * (count - 1))
  while (j > 0 && profile.heights[j - 1] >= height) j--
  if (j === 0) return 0
  var above = profile.heights[j], below = profile.heights[j - 1]
  var part = above > below ? (above - height) / (above - below) : 0
  return (j - Math.max(0, Math.min(1, part))) / (count - 1)
}

// Where the village stands on its peak.
function villageHeight(row) {
  return heightOnPeak(row, row.base)
}

// The elevation the snow reaches down to, or null for a bare mountain. Only
// two readings exist, at the village and three quarters up the lifts, so this
// is an estimate: with snow in the village the line falls below it (further
// the deeper it lies), otherwise it stays above, nearer the deeper the snow
// on the mountain.
function snowlineElevation(row) {
  if (row.depth === null || row.depth < 1) return null
  var upper = upperElevation(row)
  if (row.depthValley !== null && row.depthValley >= 3)
    return Math.max(GROUND_M, row.base - 40 - (row.base - GROUND_M) * 0.8 * Math.min(1, row.depthValley / 40))
  return upper - (upper - row.base) * 0.85 * Math.min(1, row.depth / 100)
}

// How far down the peak the snow reaches, 0 (bare) to 1 (to the ground line).
function snowCover(row) {
  var line = snowlineElevation(row)
  return line === null ? 0 : 1 - heightOnPeak(row, line)
}

// What the sky does over a peak: "snow", "rain", "fog", "cloud", "partly" or "clear".
function skyKind(row) {
  var code = row.code
  if (row.snowing || (code >= 71 && code <= 77) || code === 85 || code === 86) return "snow"
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) return "rain"
  if (code === 45 || code === 48) return "fog"
  if (code === 3 || (row.cloud !== null && row.cloud >= 75)) return "cloud"
  if (code === 2 || (row.cloud !== null && row.cloud >= 35)) return "partly"
  return "clear"
}

if (typeof module !== "undefined") {
  module.exports = {
    GROUND_M: GROUND_M, SUMMIT_M: SUMMIT_M, PAST_DAYS: PAST_DAYS, FORECAST_DAYS: FORECAST_DAYS, SORT_MODES: SORT_MODES, MAP: MAP,
    num: num, mapAspect: mapAspect, project: project, distanceKm: distanceKm, parseHome: parseHome,
    upperElevation: upperElevation, resortsInReach: resortsInReach, forecastUrl: forecastUrl,
    parseForecast: parseForecast, sortRows: sortRows, bestNext: bestNext, maxDayCm: maxDayCm,
    flakeCount: flakeCount, reportUrl: reportUrl,
    SCENE_STYLES: SCENE_STYLES, nextScene: nextScene, favoriteRows: favoriteRows, fold: fold, filterRows: filterRows, parseSettings: parseSettings, toggleFavorite: toggleFavorite,
    alertsFor: alertsFor, pruneSent: pruneSent, rng: rng, sceneRows: sceneRows, peakProfile: peakProfile,
    snowCover: snowCover, peakHeight: peakHeight, villageHeight: villageHeight, stationHeight: stationHeight, ridgeAt: ridgeAt,
    snowlineElevation: snowlineElevation, heightOnPeak: heightOnPeak, skyKind: skyKind
  }
}
