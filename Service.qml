import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import Quickshell.Networking
import qs.Commons
import qs.Commons as Commons
import "Model.js" as Model
import "Data.js" as Data

// The plugin's one source of truth: settings and favorites, the Open-Meteo
// forecast for the resorts in reach, powder alerts for the favorites, and the
// wallpaper scene. The bar panel reads all of it from here.
Item {
  id: root

  property var shell: null

  readonly property string userAgent: "omarchy-shell (+https://github.com/omacom/omarchy)"
  readonly property string home_: Quickshell.env("HOME")
  readonly property string configDir: home_ + "/.config/nd-snow"
  readonly property string stateDir: home_ + "/.local/state/nd-snow"

  Commons.Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  // ---- Settings (~/.config/nd-snow/settings.json), live on hand edits too.
  property var rawSettings: ({})
  property var conf: Model.parseSettings("")
  readonly property var favorites: conf.favorites
  readonly property int radiusKm: conf.radiusKm
  readonly property bool sceneOn: conf.scene

  function loadSettings(text) {
    var raw = {}
    try {
      var parsed = JSON.parse(String(text || "{}"))
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) raw = parsed
    } catch (e) {}
    rawSettings = raw
    conf = Model.parseSettings(JSON.stringify(raw))
  }

  function saveSetting(key, value) {
    var patch = {}
    patch[key] = value
    saveSettings(patch)
  }

  function saveSettings(patch) {
    var raw = JSON.parse(JSON.stringify(rawSettings))
    for (var key in patch) raw[key] = patch[key]
    rawSettings = raw
    conf = Model.parseSettings(JSON.stringify(raw))
    settingsFile.setText(JSON.stringify(raw, null, 2) + "\n")
  }

  function isFavorite(name) { return favorites.indexOf(name) !== -1 }
  function toggleFavorite(name) { saveSetting("favorites", Model.toggleFavorite(favorites, name)) }
  function setScene(on) { saveSetting("scene", !!on) }
  readonly property string sceneStyle: conf.sceneStyle
  // The wallpaper's next look: names, bars, details, off, and round again.
  function cycleScene() { saveSettings(Model.nextScene(sceneOn, sceneStyle)) }
  function setSceneStyle(style) {
    if (Model.SCENE_STYLES.indexOf(style) !== -1) saveSettings({ scene: true, sceneStyle: style })
  }

  Process {
    id: mkdirProc
    command: ["mkdir", "-p", root.configDir, root.stateDir]
    running: true
    onExited: {
      settingsFile.reload()
      sentFile.reload()
    }
  }

  FileView {
    id: settingsFile
    path: root.configDir + "/settings.json"
    watchChanges: true
    atomicWrites: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: root.loadSettings(text())
    onLoadFailed: root.loadSettings("")
  }

  // ---- Home: settings, else the Weather panel's saved place, else where
  //      geo.omarchy.org puts this network.
  property var weatherHome: null
  property var detectedHome: null
  readonly property var settingsHome: Model.parseHome({ latitude: conf.latitude, longitude: conf.longitude, name: "" })
  readonly property var home: settingsHome || weatherHome || detectedHome
  readonly property string homeKey: home ? home.latitude + "," + home.longitude : ""
  onHomeKeyChanged: Qt.callLater(refresh)
  onRadiusKmChanged: Qt.callLater(refresh)

  readonly property var reach: Model.resortsInReach(Data.RESORTS, home, radiusKm)

  FileView {
    id: weatherFile
    path: root.home_ + "/.local/state/omarchy/settings/weather.json"
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: root.weatherHome = Model.parseHome(text())
    onLoadFailed: root.weatherHome = null
  }

  Process {
    id: geoProc
    command: ["curl", "-fsS", "--max-time", "4", "--max-filesize", "10000", "https://geo.omarchy.org/"]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var detected = Model.parseHome(String(text || ""))
        if (detected) root.detectedHome = detected
      }
    }
  }

  // ---- Forecast. Rows are kept on failure so stale data stays visible.
  property var rows: []
  property var requested: []
  property bool failed: false
  property double updatedAt: 0
  readonly property var favoriteRows: Model.favoriteRows(rows, favorites)
  // The resort the bar speaks for: the best of the favorites, or of all.
  readonly property var best: Model.bestNext(favoriteRows.length > 0 ? favoriteRows : rows)

  function refresh() {
    if (!home) {
      if (!geoProc.running) geoProc.running = true
      return
    }
    if (forecastProc.running || reach.length === 0) return
    requested = reach
    forecastProc.command = ["curl", "-fsS", "--max-time", "15", "--max-filesize", "4000000", "-A", userAgent, Model.forecastUrl(reach)]
    forecastProc.running = true
  }

  function refreshIfStale() {
    if (Date.now() - updatedAt > 20 * 60 * 1000) refresh()
  }

  Process {
    id: forecastProc
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var parsed = Model.parseForecast(String(text || ""), root.requested, Qt.formatDate(new Date(), "yyyy-MM-dd"))
        if (parsed.length === 0) {
          root.failed = true
          return
        }
        root.rows = parsed
        root.failed = false
        root.updatedAt = Date.now()
        root.sendAlerts()
      }
    }
  }

  readonly property bool online: Networking.connectivity === NetworkConnectivity.Full
  onOnlineChanged: if (online && (failed || rows.length === 0)) refresh()

  Timer {
    interval: Math.max(15, root.conf.refreshMinutes) * 60 * 1000
    running: root.conf.refreshMinutes > 0
    repeat: true
    triggeredOnStart: true
    onTriggered: root.refresh()
  }

  // ---- Powder alerts for the favorites, each sent once.
  property var sent: []
  property bool sentLoaded: false
  onFavoritesChanged: Qt.callLater(sendAlerts)

  FileView {
    id: sentFile
    path: root.stateDir + "/alerts.json"
    atomicWrites: true
    printErrors: false
    onLoaded: {
      var list = []
      try {
        var parsed = JSON.parse(text())
        if (Array.isArray(parsed)) list = parsed
      } catch (e) {}
      root.sent = Model.pruneSent(list, root.dayString(-1))
      root.sentLoaded = true
      root.sendAlerts()
    }
    onLoadFailed: {
      root.sentLoaded = true
      root.sendAlerts()
    }
  }

  function dayString(offset) {
    var date = new Date()
    date.setDate(date.getDate() + offset)
    return Qt.formatDate(date, "yyyy-MM-dd")
  }

  function dayName(dateString) {
    var date = new Date(dateString + "T12:00:00")
    return isNaN(date.getTime()) ? dateString : Qt.locale(Commons.I18n.formatLocale).standaloneDayName(date.getDay(), Locale.LongFormat)
  }

  function sendAlerts() {
    if (!conf.alerts || !sentLoaded || favoriteRows.length === 0) return
    var alerts = Model.alertsFor(favoriteRows, sent, conf.alertCm, new Date().getHours())
    if (alerts.length === 0) return

    var keys = Model.pruneSent(sent, dayString(-1))
    for (var i = 0; i < alerts.length; i++) {
      var alert = alerts[i]
      var amount = Commons.I18n.formatNumber(alert.cm)
      var title = strings.t("alert." + alert.kind + ".title").arg(alert.name)
      var body = alert.date === dayString(0) ? strings.t("alert.dump.today").arg(amount)
        : strings.t("alert." + alert.kind + ".body").arg(amount).arg(dayName(alert.date))
      Quickshell.execDetached(["omarchy-notification-send", "--app-name", "Snow", "-g", "\u{F0717}", title, body])
      keys = keys.concat(alert.covers)
    }
    sent = keys
    sentFile.setText(JSON.stringify(keys) + "\n")
  }

  // ---- The scene: the favorites as a mountain range, drawn over the
  //      wallpaper on every screen. Clicks fall through to the desktop.
  ShellIpc {
    target: "nd-snow-scene"
    function toggle(): void { root.setScene(!root.sceneOn) }
    function on(): void { root.setScene(true) }
    function off(): void { root.setScene(false) }
    function cycle(): void { root.cycleScene() }
    // names, bars or details.
    function style(name: string): void { root.setSceneStyle(name) }
    // Lift the scene over the windows for a few seconds, to look at it
    // without clearing the desktop.
    function peek(): void {
      root.peeking = true
      peekTimer.restart()
    }
  }

  property bool peeking: false
  Timer {
    id: peekTimer
    interval: 5000
    onTriggered: root.peeking = false
  }

  Variants {
    model: (root.sceneOn || root.peeking) && root.rows.length > 0 ? Quickshell.screens : []

    PanelWindow {
      required property var modelData

      screen: modelData
      color: "transparent"
      anchors { top: true; bottom: true; left: true; right: true }
      exclusionMode: ExclusionMode.Ignore
      mask: Region {}
      WlrLayershell.namespace: "nd-snow-scene"
      WlrLayershell.layer: root.peeking ? WlrLayer.Overlay : WlrLayer.Bottom
      WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

      Scene {
        anchors.fill: parent
        store: root
      }
    }
  }
}
