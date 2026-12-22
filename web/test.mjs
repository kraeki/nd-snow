// node test.mjs   Checks the functions against a local Netlify Blobs server.
import assert from "node:assert"
import { start } from "./dev.mjs"

const site = await start({ port: 0, offline: true })
const api = site.url + "/snow/api/"
const send = (method, path, body) => fetch(api + path, { method, body: typeof body === "string" ? body : JSON.stringify(body) })

try {
  const made = await send("POST", "screens", { resorts: [], look: "bars", theme: "nord" })
  assert.strictEqual(made.status, 201)
  const { id } = await made.json()
  assert.match(id, /^[0-9a-f-]{36}$/)

  const screen = { resorts: ["Zermatt", "Stoos"], look: "details", theme: "latte" }
  assert.strictEqual((await send("PUT", "screens/" + id, { ...screen, extra: "dropped" })).status, 200)
  assert.deepStrictEqual(await (await fetch(api + "screens/" + id)).json(), { id, ...screen })

  // Nothing is made up for an address nobody was given.
  const unknown = "screens/" + crypto.randomUUID()
  assert.strictEqual((await fetch(api + unknown)).status, 404)
  assert.strictEqual((await send("PUT", unknown, screen)).status, 404)
  assert.strictEqual((await fetch(api + "screens/latest")).status, 404)
  assert.strictEqual((await fetch(api + "screens")).status, 405)
  assert.strictEqual((await send("DELETE", "screens/" + id)).status, 405)

  for (const bad of ["{", "null", { resorts: "Zermatt", look: "bars", theme: "nord" }, { ...screen, look: "<b>" },
    { ...screen, resorts: [1] }, { ...screen, resorts: Array.from({ length: 13 }, (_, i) => "R" + i) },
    { ...screen, resorts: ["x".repeat(5000)] }])
    assert.strictEqual((await send("PUT", "screens/" + id, bad)).status, 400)
  assert.deepStrictEqual((await (await fetch(api + "screens/" + id)).json()).resorts, screen.resorts)

  const forecast = await (await fetch(api + "forecast")).json()
  assert.strictEqual(forecast.points.length, 128)

  // Open-Meteo down: the last good answer.
  const real = globalThis.fetch
  globalThis.fetch = (url, options) => String(url).includes("open-meteo") ? Promise.reject(new Error("down")) : real(url, options)
  const log = console.error
  console.error = () => {}
  assert.strictEqual((await (await fetch(api + "forecast")).json()).at, forecast.at)
  console.error = log
  console.log("ok")
} finally {
  await site.stop()
}
