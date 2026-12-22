// Puts the deployable site in dist/: the page, the functions, and the plugin's
// own Model.js, Data.js and translations, so both draw the same mountains.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { join } from "node:path"

const web = fileURLToPath(new URL(".", import.meta.url))
const root = join(web, "..")
const dist = join(web, "dist")
const page = join(dist, "public/snow")

rmSync(dist, { recursive: true, force: true })
mkdirSync(join(dist, "lib"), { recursive: true })
cpSync(join(web, "public"), page, { recursive: true })
cpSync(join(web, "fonts"), join(page, "fonts"), { recursive: true })
cpSync(join(web, "netlify"), join(dist, "netlify"), { recursive: true })
for (const file of ["package.json", "netlify.toml"]) cpSync(join(web, file), join(dist, file))

// The plugin's files are plain scripts: CommonJS for the functions, wrapped
// as ES modules for the browser.
for (const name of ["Model", "Data"]) {
  const source = readFileSync(join(root, name + ".js"), "utf8")
  writeFileSync(join(dist, "lib", name + ".js"), source)
  writeFileSync(join(page, name.toLowerCase() + ".js"),
    "const module = { exports: {} }\n" + source + "\nexport default module.exports\n")
}

const strings = {}
for (const lang of ["en", "de"])
  strings[lang] = {
    ...JSON.parse(readFileSync(join(root, "i18n", lang + ".json"), "utf8")),
    ...JSON.parse(readFileSync(join(web, "i18n", lang + ".json"), "utf8"))
  }
writeFileSync(join(page, "strings.js"), "export default " + JSON.stringify(strings) + "\n")
