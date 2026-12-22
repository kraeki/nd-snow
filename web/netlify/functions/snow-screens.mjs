// Screens, one small JSON document each, kept under a random uid. Whoever has
// the uid can read and change the screen; there is no way to list them.
import { getStore } from "@netlify/blobs"

const UID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const WORD = /^[a-z0-9-]{1,30}$/
const MAX_RESORTS = 12
const MAX_BODY = 4000

// Only the fields a screen has, or null. The page ignores names it doesn't know.
function clean(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.resorts)) return null
  const resorts = [...new Set(data.resorts)]
  if (resorts.length > MAX_RESORTS) return null
  if (!resorts.every(name => typeof name === "string" && name.length > 0 && name.length <= 80)) return null
  if (!WORD.test(data.look) || !WORD.test(data.theme)) return null
  return { resorts, look: data.look, theme: data.theme }
}

async function body(req) {
  const text = await req.text()
  if (text.length > MAX_BODY) return null
  try {
    return clean(JSON.parse(text))
  } catch {
    return null
  }
}

const reply = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } })

export default async (req, context) => {
  const store = getStore({ name: "snow-screens", consistency: "strong" })
  const id = context.params.id

  if (id === undefined) {
    if (req.method !== "POST") return reply({ error: "method" }, 405)
    const screen = await body(req)
    if (!screen) return reply({ error: "invalid" }, 400)
    const uid = crypto.randomUUID()
    await store.setJSON(uid, screen)
    return reply({ id: uid, ...screen }, 201)
  }

  if (!UID.test(id)) return reply({ error: "missing" }, 404)
  if (req.method === "GET") {
    const screen = await store.get(id, { type: "json" })
    return screen ? reply({ id, ...screen }) : reply({ error: "missing" }, 404)
  }
  if (req.method === "PUT") {
    const screen = await body(req)
    if (!screen) return reply({ error: "invalid" }, 400)
    if (!(await store.getMetadata(id))) return reply({ error: "missing" }, 404)
    await store.setJSON(id, screen)
    return reply({ id, ...screen })
  }
  return reply({ error: "method" }, 405)
}

export const config = {
  path: ["/snow/api/screens", "/snow/api/screens/:id"],
  rateLimit: { windowSize: 60, windowLimit: 120, aggregateBy: ["ip", "domain"] }
}
