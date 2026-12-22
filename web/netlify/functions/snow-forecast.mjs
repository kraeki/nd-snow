// The Open-Meteo forecast for every resort, fetched once for all visitors and
// kept at the edge for half an hour. If Open-Meteo is down, the last good
// answer is served for up to a day.
import { getStore } from "@netlify/blobs"
import Model from "../../lib/Model.js"
import Data from "../../lib/Data.js"

const DAY = 24 * 60 * 60 * 1000

function answer(body, seconds) {
  return new Response(body, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=0, must-revalidate",
      "Netlify-CDN-Cache-Control": `public, durable, s-maxage=${seconds}, stale-while-revalidate=3600`
    }
  })
}

export default async () => {
  const store = getStore("snow-forecast")
  try {
    const res = await fetch(Model.forecastUrl(Data.RESORTS), { signal: AbortSignal.timeout(15000) })
    if (!res.ok) throw new Error("Open-Meteo answered " + res.status)
    const points = await res.json()
    if (!Array.isArray(points) || points.length !== Data.RESORTS.length * 2) throw new Error("Unexpected answer")
    const body = JSON.stringify({ at: Date.now(), points })
    await store.set("latest", body).catch(error => console.error("Keeping the forecast failed:", error))
    return answer(body, 1800)
  } catch (error) {
    console.error("Forecast failed:", error)
    const kept = await store.get("latest").catch(() => null)
    if (kept && Date.now() - JSON.parse(kept).at < DAY) return answer(kept, 120)
    return Response.json({ error: "forecast" }, { status: 502, headers: { "Cache-Control": "no-store" } })
  }
}

export const config = { path: "/snow/api/forecast" }
