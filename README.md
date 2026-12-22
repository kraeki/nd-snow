# Snow

Snowfall, powder and snow depth in the ski resorts of Switzerland and Austria
within reach of home, for the [Omarchy](https://omarchy.org) shell: a bar
widget, a keyboard-driven panel, powder alerts, and a mountain wallpaper that
shows your favorite resorts as a range of peaks.

![The wallpaper: one mountain per favorite resort](preview.png)

![The panel](screenshots/panel.png)

## What it shows

- **Bar:** a snowflake, and the snow coming in the next seven days at your best
  favorite when that is 5 cm or more.
- **Panel:** 64 resorts ranked by snow coming, fresh snow of the last three
  days, snow depth, or distance. For the selected resort: ten days of snowfall,
  depth on the mountain and in the valley, the temperature, and a map.
- **Favorites:** starred resorts are pinned to the top and drawn on the
  wallpaper.
- **Powder alerts:** a notification when a favorite expects a dump (20 cm or
  more in a day), and in the evening before a clear day after fresh snow.
- **Wallpaper:** one mountain per favorite, as high as its real summit, with the
  snowline, the village at valley height, the lift up to the top station, and
  the sky as it is there now (sun or moon, cloud, fog, falling snow). Three
  styles: names only, names with a ten-day snowfall strip, or all the details
  on the mountains.

![The wallpaper with details](screenshots/details.png)

Colors and fonts follow the Omarchy theme. English and German are included.

## Install

```bash
omarchy plugin add https://github.com/kraeki/nd-snow.git --enable
```

Made for the Omarchy 4.6 shell; needs `curl`, which Omarchy ships. Move the widget with
`omarchy bar put nd-snow --section center`.

## Remove

```bash
omarchy plugin remove nd-snow
rm -rf ~/.config/nd-snow ~/.local/state/nd-snow   # settings, favorites, sent alerts
```

## Keys in the panel

| Key | Does |
| --- | --- |
| `j` / `k`, `g` / `G` | move through the list |
| `h` / `l` or `s` | change the sort order |
| `/` | search by resort, mountain or country |
| `f` | star or unstar the resort |
| `b` | next wallpaper style: names, names and bars, details, off |
| `r` | refresh |
| `Enter` | open the resort's snow report on bergfex.ch in the browser |
| `Esc` | clear the search, then close |

## Commands

```bash
omarchy-shell nd-snow toggle                # open or close the panel
omarchy-shell nd-snow refresh
omarchy-shell nd-snow-scene cycle           # next wallpaper style
omarchy-shell nd-snow-scene style bars      # names, bars or details
omarchy-shell nd-snow-scene toggle          # wallpaper on or off
omarchy-shell nd-snow-scene peek            # show it over the windows for 5 s
```

## Settings

`~/.config/nd-snow/settings.json`, written by the panel and safe to edit:

| Key | Default | Meaning |
| --- | --- | --- |
| `favorites` | `[]` | resort names |
| `radiusKm` | `350` | how far from home a resort may be |
| `refreshMinutes` | `120` | how often to fetch the forecast; `0` = only when the panel opens |
| `alerts` | `true` | powder alerts for favorites |
| `alertCm` | `20` | snow in one day that counts as a dump |
| `scene` | `false` | draw the wallpaper |
| `sceneStyle` | `"bars"` | `names`, `bars` or `details` |
| `latitude`, `longitude` | unset | home; see below |

The wallpaper is off until you press `b` in the panel. It is drawn above your
own background and below the windows, and leaves your background untouched:
turn it off and yours is back. With no favorites it shows the resorts with the
most snow coming. Snow falls on it only on mains power and when animations are
on.

## Network and privacy

The plugin makes these requests, and no others:

- **api.open-meteo.com** — the forecast for the resorts in reach, every
  `refreshMinutes` and when the panel opens. The request carries the resorts'
  coordinates, not yours.
- **geo.omarchy.org** — once at start, to find roughly where home is, and only
  if neither `latitude`/`longitude` in the settings nor the Omarchy Weather
  panel's location is set. This is the same lookup Omarchy's own Weather panel
  makes.
- **bergfex.ch** — only when you press `Enter`, in your browser.

Nothing is installed, downloaded or executed, and no configuration outside
`~/.config/nd-snow` and `~/.local/state/nd-snow` is written.

## About the numbers

Snowfall and snow depth come from Open-Meteo's weather models at two points per
resort, the valley and three quarters of the way up. They are modelled, not
measured by the resorts, so take them as a guide to where it is snowing and
check the resort's own report before you drive.

## Data

- Forecast: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0)
- Summit heights: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL)
- Country outlines: [Natural Earth](https://www.naturalearthdata.com/) (public domain)

## On the web

[kraeki-fun.netlify.app/snow](https://kraeki-fun.netlify.app/snow/) shows the
same wallpaper in a browser: make a screen, star up to 12 resorts, and switch
between the three styles and a dozen color themes. A screen has no account; it
lives at `/snow/<uid>`, and whoever has that address can see and change it.

The source is in `web/` and uses this plugin's `Model.js`, `Data.js` and
translations. `npm run build` there writes the site to `web/dist`: static files,
two Netlify Functions (screens and the forecast) and their storage in Netlify
Blobs.

## Development

```bash
node test.js                   # the logic in Model.js
omarchy plugin validate .
cd web && npm install
npm test                       # the web version's functions
npm run dev                    # the web version on http://localhost:8787/snow/
```

## License

MIT, see [LICENSE](LICENSE).
