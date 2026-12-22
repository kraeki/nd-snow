// A local stand-in for Netlify: serves dist/ on http://localhost:8787, runs the
// functions, and keeps screens in a temporary folder.
//   node dev.mjs            real forecast
//   node dev.mjs --sample   made-up forecast, for working offline
import { createServer } from "node:http"
import { mkdtempSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { extname, join, normalize } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { BlobsServer } from "@netlify/blobs/server"
import { sample } from "./sample.mjs"

const dist = fileURLToPath(new URL("dist/", import.meta.url))
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" }

export async function start({ port = 8787, offline = false, night = false } = {}) {
  const blobs = new BlobsServer({ directory: mkdtempSync(join(tmpdir(), "snow-")), token: "local" })
  const { port: blobsPort } = await blobs.start()
  const edgeURL = `http://localhost:${blobsPort}`
  process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({
    edgeURL, uncachedEdgeURL: edgeURL, siteID: "local", token: "local", deployID: "local", primaryRegion: "us-east-2"
  })).toString("base64")

  if (offline) {
    const real = globalThis.fetch
    globalThis.fetch = (url, options) => String(url).startsWith("https://api.open-meteo.com/")
      ? Promise.resolve(Response.json(sample(night))) : real(url, options)
  }

  const load = name => import(pathToFileURL(join(dist, "netlify/functions", name + ".mjs")))
  const [screens, forecast] = [await load("snow-screens"), await load("snow-forecast")]

  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://localhost")
    const api = pathname.match(/^\/snow\/api\/(screens|forecast)(?:\/([^/]+))?$/)
    if (api) {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks)
      const request = new Request("http://localhost" + req.url, { method: req.method, headers: req.headers, body })
      const answer = await (api[1] === "screens" ? screens : forecast).default(request, { params: { id: api[2] } })
      res.writeHead(answer.status, Object.fromEntries(answer.headers))
      return res.end(Buffer.from(await answer.arrayBuffer()))
    }
    const path = pathname.endsWith("/") ? pathname + "index.html" : pathname
    for (const file of [normalize(path), "/snow/index.html"]) {
      try {
        const data = await readFile(join(dist, "public", file))
        res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" })
        return res.end(data)
      } catch {}
    }
    res.writeHead(404).end()
  })
  await new Promise(resolve => server.listen(port, resolve))
  return {
    url: `http://localhost:${server.address().port}`,
    stop: async () => { server.close(); server.closeAllConnections(); await blobs.stop() }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await start({ offline: process.argv.includes("--sample") })
  console.log(url + "/snow/")
}
