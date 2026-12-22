// A made-up Open-Meteo answer for every resort: every kind of sky, snow in
// some valleys and none in others.
import { createRequire } from "node:module"
const require = createRequire(import.meta.url)
const Model = require("../Model.js")
const { RESORTS } = require("../Data.js")

export function sample(night = false) {
  const days = []
  for (let d = -Model.PAST_DAYS; d < Model.FORECAST_DAYS; d++)
    days.push(new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Zurich" }).format(Date.now() + d * 86400000))
  const skies = [[0, 5], [2, 45], [3, 95], [73, 100], [45, 80], [61, 100]]
  return RESORTS.flatMap((resort, i) => {
    const next = Model.rng(resort.name + "/sample")
    const [weather_code, cloud_cover] = skies[i % skies.length]
    const snow = days.map(() => next() < 0.45 ? 0 : Math.round(next() ** 2 * 320) / 10)
    const point = (depth, temperature_2m) => ({
      current: { snow_depth: depth, temperature_2m, snowfall: weather_code === 73 ? 0.6 : 0, weather_code, cloud_cover, is_day: night ? 0 : 1 },
      daily: { time: days, snowfall_sum: snow, temperature_2m_max: days.map(() => -1), temperature_2m_min: days.map(() => -9), weather_code: days.map(() => weather_code) }
    })
    return [point(i % 4 === 0 ? 0 : next() * 0.6, 1), point(0.2 + next() * 1.2, -8)]
  })
}
