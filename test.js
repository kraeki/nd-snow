// node test.js [saved-response.json]   Checks Model.js; with a saved Open-Meteo
// response for all resorts in reach of the test home, parses that too.
const assert = require("assert")
const fs = require("fs")
const Model = require("./Model.js")
const Data = require("./Data.js")

const home = { latitude: 47.378, longitude: 8.54, name: "Zürich" }

assert(Math.abs(Model.distanceKm(47.378, 8.54, 46.02, 7.749) - 162) < 5)
assert.strictEqual(Model.parseHome("nope"), null)
assert.strictEqual(Model.parseHome('{"name":"x","latitude":null,"longitude":null}'), null)
assert.deepStrictEqual(Model.parseHome('{"name":"Zürich","latitude":47.38,"longitude":8.54}'),
  { latitude: 47.38, longitude: 8.54, name: "Zürich" })

const near = Model.resortsInReach(Data.RESORTS, home, 100)
const all = Model.resortsInReach(Data.RESORTS, home, 1000)
assert(near.length > 5 && near.length < all.length)
assert.strictEqual(all.length, Data.RESORTS.length)
assert(near.every(r => r.km <= 100))

// Every resort sits inside the map window.
for (const r of Data.RESORTS) {
  const p = Model.project(r.lon, r.lat, 100, 100)
  assert(p.x > 0 && p.x < 100 && p.y > 0 && p.y < 100, r.name)
  assert(r.top > r.base, r.name)
}

function point(snow, depth) {
  return {
    current: { snow_depth: depth, temperature_2m: -4.2, snowfall: 0.3 },
    daily: {
      time: ["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"],
      snowfall_sum: snow,
      temperature_2m_max: [1, 2, 3, 4, 5, 6],
      temperature_2m_min: [-1, -2, -3, -4, -5, -6]
    }
  }
}
const two = near.slice(0, 2)
const answer = [point([0, 0, 0, 0, 0, 0], 0.1), point([1, 2, 3, 10, 20.4, "<b>x</b>"], 1.234),
                point([0, 0, 0, 0, 0, 0], null), point([0, 0, 9999, 0, 0, 0], "junk")]
const rows = Model.parseForecast(JSON.stringify(answer), two, "2026-12-21")
assert.strictEqual(rows.length, 2)
assert.strictEqual(rows[0].today, 3)
assert.strictEqual(rows[0].fresh, 6)
assert.strictEqual(rows[0].next, 30)       // markup-shaped value counts as 0
assert.strictEqual(rows[0].depth, 123)
assert.strictEqual(rows[0].depthValley, 10)
assert.strictEqual(rows[0].snowing, true)
assert.strictEqual(rows[1].fresh, 500)     // clamped
assert.strictEqual(rows[1].depth, null)
assert.deepStrictEqual(Model.parseForecast("<html>", two, "2026-12-21"), [])
assert.deepStrictEqual(Model.parseForecast(JSON.stringify(answer.slice(1)), two, "2026-12-21"), [])

assert.strictEqual(Model.sortRows(rows, "next")[0].name, rows[0].name)
assert.strictEqual(Model.sortRows(rows, "fresh")[0].name, rows[1].name)
assert.strictEqual(Model.bestNext(rows).name, rows[0].name)
assert.strictEqual(Model.bestNext([rows[1]]), null)
assert.strictEqual(Model.flakeCount(0), 0)
assert.strictEqual(Model.flakeCount(1), 8)
assert.strictEqual(Model.flakeCount(500), 70)
assert(Model.reportUrl({ q: "st. anton&x=<y>" }).endsWith("?q=st.%20anton%26x%3D%3Cy%3E"))

// Search: accents and case do not matter; resort, mountain and country match.
const found = [{ name: "Kühtai", peak: "Sulzkogel", country: "AT" }, { name: "Sölden", peak: "Wildspitze", country: "AT" }, { name: "Laax", peak: "Vorab", country: "CH" }]
assert.deepStrictEqual(Model.filterRows(found, "KUHT").map(r => r.name), ["Kühtai"])
assert.deepStrictEqual(Model.filterRows(found, "wild").map(r => r.name), ["Sölden"])
assert.deepStrictEqual(Model.filterRows(found, "at so").map(r => r.name), ["Sölden"])
assert.strictEqual(Model.filterRows(found, "  ").length, 3)
assert.strictEqual(Model.filterRows(found, "<b>").length, 0)

// Favorites pin to the top; settings fall back to defaults.
assert.strictEqual(Model.sortRows(rows, "next", [rows[1].name])[0].name, rows[1].name)
assert.deepStrictEqual(Model.parseSettings("<junk>").favorites, [])
assert.strictEqual(Model.parseSettings("[]").radiusKm, 350)
const st = Model.parseSettings('{"favorites":["Laax","Laax",7],"radiusKm":"9999","scene":false,"alertCm":30}')
assert.deepStrictEqual(st.favorites, ["Laax"])
assert.strictEqual(st.radiusKm, 1000)
assert.strictEqual(st.scene, false)
assert.strictEqual(Model.parseSettings("{}").scene, false)
assert.strictEqual(Model.parseSettings('{"scene":true}').scene, true)
assert.strictEqual(st.sceneStyle, "bars")
assert.strictEqual(Model.parseSettings('{"sceneStyle":"details"}').sceneStyle, "details")
assert.strictEqual(Model.parseSettings('{"sceneStyle":"<b>"}').sceneStyle, "bars")
// b: names, bars, details, off, and round again.
assert.deepStrictEqual(Model.nextScene(true, "names"), { scene: true, sceneStyle: "bars" })
assert.deepStrictEqual(Model.nextScene(true, "bars"), { scene: true, sceneStyle: "details" })
assert.deepStrictEqual(Model.nextScene(true, "details"), { scene: false, sceneStyle: "details" })
assert.deepStrictEqual(Model.nextScene(false, "details"), { scene: true, sceneStyle: "names" })
assert.strictEqual(st.alerts, true)
assert.deepStrictEqual(Model.toggleFavorite(["a"], "b"), ["a", "b"])
assert.deepStrictEqual(Model.toggleFavorite(["a", "b"], "a"), ["b"])

// Alerts: one dump notice per resort for its biggest day, never twice.
const dump = Model.alertsFor(rows, [], 10, 12)
assert.strictEqual(dump.length, 1)
assert.strictEqual(dump[0].key, "dump:" + rows[0].name + ":2026-12-22")
assert.strictEqual(dump[0].covers.length, 2)
assert.strictEqual(Model.alertsFor(rows, dump[0].covers, 10, 12).length, 0)
// Bluebird: evening, clear tomorrow, fresh snow yesterday and today.
const blueRow = JSON.parse(JSON.stringify(rows[0]))
blueRow.days[4].code = 0
blueRow.days[4].cm = 0
assert.strictEqual(Model.alertsFor([blueRow], [], 12, 12).filter(a => a.kind === "bluebird").length, 0)
const blue = Model.alertsFor([blueRow], [], 12, 18).filter(a => a.kind === "bluebird")
assert.strictEqual(blue.length, 1)
assert.strictEqual(blue[0].cm, 13)
assert.deepStrictEqual(Model.pruneSent(["dump:a:2026-12-01", "dump:b:2026-12-21", 5], "2026-12-20"), ["dump:b:2026-12-21"])

// Scene: the same name always grows the same peak, with one summit.
const prof = Model.peakProfile("Laax", 41)
assert.deepStrictEqual(prof, Model.peakProfile("Laax", 41))
assert.notDeepStrictEqual(prof.heights, Model.peakProfile("Davos", 41).heights)
assert.strictEqual(Math.max(...prof.heights), 1)
assert.strictEqual(prof.heights[0], 0)
// Snow in the village: the line falls below it. None on the mountain: bare.
assert(Model.snowlineElevation(rows[0]) < rows[0].base)
assert(1 - Model.snowCover(rows[0]) < Model.villageHeight(rows[0]))
assert.strictEqual(Model.snowCover(rows[1]), 0)
// Snow on the mountain only: the line stays above the village.
const dryVillage = Object.assign({}, rows[0], { depthValley: 0, depth: 300 })
assert(Model.snowlineElevation(dryVillage) > dryVillage.base)
assert(Model.peakHeight({ summit: 4500 }) === 1 && Model.peakHeight({ summit: 2450 }) === 0.5)
assert.strictEqual(Model.stationHeight({ top: 2450, summit: 4500 }), 0.5)
assert.strictEqual(Model.stationHeight({ top: 3000, summit: 3000 }), 1)
const ridge = Model.peakProfile("Zermatt", 41)
assert(Math.abs(Model.ridgeAt(ridge, 1) - ridge.summit) < 1 / 40)
assert(Model.ridgeAt(ridge, 0.5) < ridge.summit && Model.ridgeAt(ridge, 0.5) > 0)
for (const r of Data.RESORTS) assert(r.summit >= r.top && r.peak, r.name)
assert.strictEqual(Model.villageHeight({ base: 400, top: 2000, summit: 2000 }), 0)
assert.strictEqual(Model.skyKind(rows[0]), "snow")
assert.strictEqual(Model.sceneRows(rows, [rows[1].name], 8).length, 1)
assert.strictEqual(Model.sceneRows(rows, [], 8).length, 2)

if (process.argv[2]) {
  const reach = Model.resortsInReach(Data.RESORTS, home, 320)
  const live = Model.parseForecast(fs.readFileSync(process.argv[2], "utf8"), reach, process.argv[3])
  assert.strictEqual(live.length, reach.length)
  for (const r of Model.sortRows(live, "next").slice(0, 8))
    console.log(r.name.padEnd(24), String(r.km).padStart(4) + " km", "fresh", String(r.fresh).padStart(3),
      "next", String(r.next).padStart(3), "depth", r.depth, "/", r.depthValley, "temp", r.temp)
}
console.log("ok")
