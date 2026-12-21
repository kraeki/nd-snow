import QtQuick
import Quickshell.Services.UPower
import qs.Commons
import qs.Commons as Commons
import "Model.js" as Model

// The wallpaper: the favorite resorts as a paper-cut mountain range, west to
// east, in the theme's colours. Each peak is as tall as its lifts go, snowed
// down as far as the snow lies (brighter when it is fresh), and under the sky
// it has right now: clear, cloud, fog, rain, or falling snow.
Item {
  id: root

  property var store: null

  readonly property var rows: store ? store.rows : []
  readonly property var favorites: store ? store.favorites : []
  readonly property int maxPeaks: Math.max(3, Math.min(8, Math.floor(width / 250)))
  readonly property var peaks: Model.sceneRows(rows, favorites, maxPeaks)
  readonly property bool night: peaks.length > 0 && peaks[0].night
  // How much is written on the scene: "names" (the resort and the snow
  // coming), "bars" (and the ten-day strip) or "details" (and the facts on
  // the mountains themselves).
  readonly property string look: store ? store.sceneStyle : "bars"
  readonly property bool detailed: look === "details"
  readonly property bool strips: look !== "names"

  // Paper and ink from the theme, whichever way round it is.
  readonly property color themeBg: Commons.Color.background
  readonly property color themeFg: Commons.Color.foreground
  readonly property color accent: Commons.Color.accent
  readonly property bool darkTheme: lum(themeBg) < lum(themeFg)
  readonly property color dark: darkTheme ? themeBg : themeFg
  readonly property color light: darkTheme ? themeFg : themeBg
  readonly property color skyTop: night ? mix(dark, "#000000", 0.35) : mix(dark, accent, 0.28)
  readonly property color skyLow: night ? mix(dark, accent, 0.16) : mix(dark, accent, 0.62)
  readonly property color rock: mix(dark, light, 0.2)
  readonly property color ground: mix(dark, light, 0.07)

  // A strip of ground under the range, clear of the bar wherever it sits.
  // The facts stand on the mountains themselves, so the range gets the rest.
  readonly property real barInset: Style.bar.sizeHorizontal + unit * 0.5
  readonly property real footRoom: unit * (strips ? 4.8 : 2.6)
  // The strips share one scale, so a taller bar is more snow on any peak.
  readonly property real stripScale: Math.max(15, Model.maxDayCm(peaks))
  readonly property real groundY: Math.round(height - footRoom - barInset)
  readonly property real room: Math.min(height * 0.66, width / Math.max(1, peaks.length) * 2.9)

  // Where an elevation sits on screen, on the one scale all peaks share.
  function altitudeY(metres) {
    return groundY - room * (metres - Model.GROUND_M) / (Model.SUMMIT_M - Model.GROUND_M)
  }
  readonly property real unit: Math.max(11, Math.round(Math.min(height / 95, width / 85)))
  readonly property string fontFamily: Style.font.family

  // Flakes drift only on mains power and with animations on.
  readonly property bool animate: !UPower.onBattery && !Style.reduceMotion && snowing
  readonly property bool snowing: {
    for (var i = 0; i < peaks.length; i++)
      if (Model.skyKind(peaks[i]) === "snow") return true
    return false
  }
  property real t: 0

  Commons.Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  function dayLetter(dateString) {
    var date = new Date(dateString + "T12:00:00")
    return isNaN(date.getTime()) ? "" : Qt.locale(Commons.I18n.formatLocale).standaloneDayName(date.getDay(), Locale.NarrowFormat)
  }

  function lum(c) { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b }
  function mix(a, b, amount) {
    var from = Qt.color(a)
    var to = Qt.color(b)
    return Qt.rgba(from.r + (to.r - from.r) * amount, from.g + (to.g - from.g) * amount, from.b + (to.b - from.b) * amount, 1)
  }
  function alpha(c, a) { return Qt.rgba(c.r, c.g, c.b, a) }

  // Where peak i stands: its slot centre, width and height in pixels.
  function geometry(i) {
    var slot = width / Math.max(1, peaks.length)
    var peakWidth = slot * 1.9
    var peakHeight = room * Model.peakHeight(peaks[i])
    return { cx: slot * (i + 0.5), x0: slot * (i + 0.5) - peakWidth / 2, w: peakWidth, h: peakHeight, slot: slot }
  }

  // Where things stand on peak i: its summit, its village and the top
  // station, which is on the ridge where the lifts end.
  function spots(i) {
    var row = peaks[i]
    var g = geometry(i)
    var profile = Model.peakProfile(row.name, 41)
    var size = unit * 0.95
    var summitX = g.x0 + profile.summit * g.w
    var villageAt = Model.villageHeight(row)
    // The village: on the lit side, part way out from under the summit,
    // where the mountain is still wide enough to carry it.
    var need = Math.min(0.95, villageAt + 0.12)
    var edge = 0
    while (edge < 40 && profile.heights[edge] < need) edge++
    var stationAt = Model.stationHeight(row)
    return {
      size: size,
      summitX: summitX,
      summitY: groundY - g.h,
      villageX: summitX - (summitX - (g.x0 + edge / 40 * g.w)) * 0.5,
      villageY: Math.round(groundY - g.h * villageAt),
      stationX: g.x0 + Model.ridgeAt(profile, stationAt) * g.w,
      stationY: groundY - g.h * stationAt + (stationAt > 0.97 ? size * 0.9 : size * 0.25)
    }
  }

  Timer {
    interval: 33
    repeat: true
    running: root.animate && root.visible
    onTriggered: root.t = (root.t + 0.0011) % 1
  }

  // The sun moves and day turns to night without new data.
  Timer {
    interval: 10 * 60 * 1000
    repeat: true
    running: true
    onTriggered: canvas.requestPaint()
  }

  onPeaksChanged: canvas.requestPaint()
  onDarkChanged: canvas.requestPaint()
  onLightChanged: canvas.requestPaint()
  onAccentChanged: canvas.requestPaint()
  onNightChanged: canvas.requestPaint()
  onDetailedChanged: canvas.requestPaint()
  onStripsChanged: canvas.requestPaint()

  Canvas {
    id: canvas
    anchors.fill: parent
    onWidthChanged: requestPaint()
    onHeightChanged: requestPaint()

    function ridge(ctx, seed, baseY, amp, color) {
      var next = Model.rng(seed)
      var p1 = next() * 6.28, p2 = next() * 6.28, p3 = next() * 6.28
      ctx.beginPath()
      ctx.moveTo(0, root.groundY)
      for (var x = 0; x <= width + 24; x += 24) {
        var u = x / width
        var n = Math.sin(u * 5 + p1) * 0.5 + Math.sin(u * 13 + p2) * 0.3 + Math.sin(u * 31 + p3) * 0.2
        ctx.lineTo(x, baseY - amp * (0.55 + 0.45 * n))
      }
      ctx.lineTo(width, root.groundY)
      ctx.closePath()
      ctx.fillStyle = color
      ctx.fill()
    }

    function cloud(ctx, seed, cx, cy, span, puffs, opacity) {
      var next = Model.rng(seed)
      ctx.fillStyle = root.alpha(root.light, opacity)
      for (var i = 0; i < puffs; i++) {
        var w = span * (0.35 + next() * 0.3)
        var h = w * (0.26 + next() * 0.1)
        var x = cx + (next() - 0.5) * span - w / 2
        var y = cy + (next() - 0.5) * h * 1.2 - h / 2
        ctx.beginPath()
        ctx.roundedRect(x, y, w, h, h / 2, h / 2)
        ctx.fill()
      }
    }

    // The resort's village, at its base elevation on the peak: a ledge, a
    // church and a few houses. Roofs carry snow when it lies in the valley,
    // and the windows are lit at night.
    function village(ctx, row, at) {
      var next = Model.rng(row.name + "/village")
      var size = at.size
      var y = at.villageY
      var cx = at.villageX
      var snowy = row.depthValley !== null && row.depthValley >= 3
      var roofSnow = snowy ? Math.max(2, Math.min(size * 0.45, row.depthValley / 60 * size * 0.45 + 2)) : 0
      var wall = root.mix(root.dark, root.light, 0.1)
      var roof = root.mix(root.dark, root.light, 0.32)
      var windowColor = root.night ? root.accent : root.alpha(root.dark, 0.55)

      // The lift, from the village to the top station: as high as you can ski.
      var topX = at.stationX
      var topY = at.stationY
      ctx.strokeStyle = root.alpha(root.accent, 0.9)
      ctx.lineWidth = Math.max(1, size * 0.09)
      ctx.beginPath()
      ctx.moveTo(cx, y - size * 1.2)
      ctx.lineTo(topX, topY - size * 0.5)
      ctx.stroke()
      var span = Math.sqrt((topX - cx) * (topX - cx) + (topY - y) * (topY - y))
      var pylons = Math.max(1, Math.round(span / (size * 5)))
      for (var p = 1; p <= pylons; p++) {
        var along = p / (pylons + 1)
        var px = cx + (topX - cx) * along
        var py = (y - size * 1.2) + (topY - size * 0.5 - (y - size * 1.2)) * along
        ctx.fillStyle = root.alpha(root.dark, 0.75)
        ctx.fillRect(px - 1, py, 2, size * 0.9)
        // A cabin hanging between this pylon and the next.
        var gx = px + (topX - cx) / (pylons + 1) * 0.5
        var gy = py + (topY - y) / (pylons + 1) * 0.5
        ctx.fillStyle = root.accent
        ctx.fillRect(gx - size * 0.2, gy + 1, size * 0.4, size * 0.38)
      }
      // The top station, just under the summit.
      ctx.fillStyle = wall
      ctx.fillRect(topX - size * 0.75, topY - size * 0.6, size * 1.5, size * 0.6)
      ctx.fillStyle = roof
      ctx.fillRect(topX - size * 0.95, topY - size * 0.78, size * 1.9, size * 0.2)
      ctx.fillStyle = windowColor
      ctx.fillRect(topX - size * 0.45, topY - size * 0.42, size * 0.9, Math.max(2, size * 0.2))

      // The ledge it stands on.
      ctx.beginPath()
      ctx.ellipse(cx - size * 4.2, y - size * 0.25, size * 8.4, size * 0.9)
      ctx.fillStyle = snowy ? root.light : root.mix(root.rock, root.dark, 0.35)
      ctx.fill()

      function house(x, w, h, steeple) {
        var top = y - h
        ctx.fillStyle = wall
        ctx.fillRect(x, top, w, h)
        var rise = steeple ? w * 1.5 : w * 0.55
        ctx.beginPath()
        ctx.moveTo(x - w * 0.12, top)
        ctx.lineTo(x + w / 2, top - rise)
        ctx.lineTo(x + w * 1.12, top)
        ctx.closePath()
        ctx.fillStyle = roof
        ctx.fill()
        if (roofSnow > 0) {
          // Snow lies on the roof as a band along its ridge.
          var part = Math.min(0.85, roofSnow / rise + 0.35)
          ctx.beginPath()
          ctx.moveTo(x + w / 2 - (w * 0.62) * part, top - rise * (1 - part))
          ctx.lineTo(x + w / 2, top - rise - 1)
          ctx.lineTo(x + w / 2 + (w * 0.62) * part, top - rise * (1 - part))
          ctx.closePath()
          ctx.fillStyle = root.light
          ctx.fill()
        }
        ctx.fillStyle = windowColor
        var pane = Math.max(2, Math.round(size * 0.22))
        if (steeple) ctx.fillRect(x + w / 2 - pane / 2, top + h * 0.2, pane, pane * 1.6)
        else {
          ctx.fillRect(x + w * 0.2, top + h * 0.35, pane, pane)
          if (w > size * 1.1) ctx.fillRect(x + w * 0.8 - pane, top + h * 0.35, pane, pane)
        }
      }

      var x = cx - size * 3.4
      var church = 1 + Math.floor(next() * 3)
      for (var i = 0; i < 5; i++) {
        if (i === church) {
          house(x, size * 0.6, size * 1.7, true)
          x += size * 0.95
        } else {
          var w = size * (1 + next() * 0.5)
          house(x, w, size * (0.75 + next() * 0.35), false)
          x += w + size * 0.3
        }
      }
    }

    function peak(ctx, row, g) {
      var count = 41
      var profile = Model.peakProfile(row.name, count)
      var next = Model.rng(row.name + "/snow")
      var summitX = g.x0 + profile.summit * g.w
      var summitY = root.groundY - g.h

      function outline() {
        ctx.beginPath()
        ctx.moveTo(g.x0, root.groundY)
        for (var j = 0; j < count; j++)
          ctx.lineTo(g.x0 + j / (count - 1) * g.w, root.groundY - profile.heights[j] * g.h)
        ctx.lineTo(g.x0 + g.w, root.groundY)
        ctx.closePath()
      }

      outline()
      ctx.fillStyle = root.rock
      ctx.fill()

      ctx.save()
      outline()
      ctx.clip()

      // Snow from the summit down to the snowline, with a torn lower edge.
      var cover = Model.snowCover(row)
      if (cover > 0) {
        var line = summitY + g.h * cover
        var tear = g.h * 0.07
        ctx.beginPath()
        ctx.moveTo(g.x0, summitY - 10)
        ctx.lineTo(g.x0 + g.w, summitY - 10)
        var steps = 26
        for (var s = steps; s >= 0; s--)
          ctx.lineTo(g.x0 + s / steps * g.w, line + (s % 2 === 0 ? -1 : 1) * tear * (0.3 + next() * 0.7))
        ctx.closePath()
        ctx.fillStyle = row.fresh >= 10 ? root.light : root.mix(root.light, root.rock, 0.3)
        ctx.fill()
      }

      // The side away from the light, down a crooked ridge from the summit.
      ctx.beginPath()
      ctx.moveTo(summitX, summitY - 4)
      var ridgeX = summitX
      for (var k = 1; k <= 8; k++) {
        ridgeX += (next() - 0.35) * g.w * 0.045
        ctx.lineTo(ridgeX, summitY + g.h * k / 8)
      }
      ctx.lineTo(g.x0 + g.w, root.groundY)
      ctx.lineTo(g.x0 + g.w, summitY - 4)
      ctx.closePath()
      ctx.fillStyle = root.alpha(root.dark, 0.32)
      ctx.fill()
      ctx.restore()

      // The sky over it.
      var kind = Model.skyKind(row)
      var span = g.slot * 0.9
      if (kind === "snow" || kind === "rain" || kind === "cloud")
        cloud(ctx, row.name + "/cloud", g.cx, summitY + g.h * 0.06, span, 6, 0.55)
      else if (kind === "partly")
        cloud(ctx, row.name + "/cloud", g.cx + span * 0.2, summitY - g.h * 0.08, span * 0.6, 3, 0.4)
      else if (kind === "fog")
        cloud(ctx, row.name + "/cloud", g.cx, summitY + g.h * 0.55, span * 1.2, 7, 0.4)
      if (kind === "rain") {
        ctx.strokeStyle = root.alpha(root.light, 0.45)
        ctx.lineWidth = 1.5
        for (var r = 0; r < 26; r++) {
          var rx = g.cx + (next() - 0.5) * span * 0.8
          var ry = summitY + g.h * (0.15 + next() * 0.7)
          ctx.beginPath()
          ctx.moveTo(rx, ry)
          ctx.lineTo(rx - 4, ry + 14)
          ctx.stroke()
        }
      }
    }

    onPaint: {
      var ctx = getContext("2d")
      ctx.reset()

      var sky = ctx.createLinearGradient(0, 0, 0, root.groundY)
      sky.addColorStop(0, root.skyTop)
      sky.addColorStop(1, root.skyLow)
      ctx.fillStyle = sky
      ctx.fillRect(0, 0, width, height)

      if (root.night) {
        var star = Model.rng("stars")
        ctx.fillStyle = root.alpha(root.light, 0.55)
        for (var i = 0; i < 140; i++) {
          var size = 1 + star() * 1.6
          ctx.fillRect(star() * width, star() * root.groundY * 0.7, size, size)
        }
        ctx.beginPath()
        ctx.arc(width * 0.82, height * 0.14, root.unit * 2.2, 0, Math.PI * 2)
        ctx.fillStyle = root.alpha(root.light, 0.9)
        ctx.fill()
      } else {
        var now = new Date()
        var across = Math.max(0, Math.min(1, (now.getHours() + now.getMinutes() / 60 - 7) / 11))
        ctx.beginPath()
        ctx.arc(width * (0.12 + 0.76 * across), height * (0.3 - 0.18 * Math.sin(across * Math.PI)), root.unit * 2.6, 0, Math.PI * 2)
        ctx.fillStyle = root.alpha(root.light, 0.85)
        ctx.fill()
      }

      // The altitude scale, behind the range.
      ctx.fillStyle = root.alpha(root.light, 0.1)
      if (root.detailed)
        for (var m = 1000; m <= 4000; m += 1000) ctx.fillRect(0, Math.round(root.altitudeY(m)), width, 1)

      ridge(ctx, "far", root.groundY - root.room * 0.18, root.room * 0.32, root.mix(root.skyLow, root.light, 0.1))
      ridge(ctx, "near", root.groundY - root.room * 0.05, root.room * 0.22, root.mix(root.skyLow, root.dark, 0.35))

      // Tallest first, so the lower peaks stand in front.
      var order = []
      for (var p = 0; p < root.peaks.length; p++) order.push(p)
      order.sort(function(a, b) { return root.peaks[b].top - root.peaks[a].top })
      for (var o = 0; o < order.length; o++) peak(ctx, root.peaks[order[o]], root.geometry(order[o]))
      // Villages last, so no neighbouring peak stands in front of one.
      for (var v = 0; v < root.peaks.length; v++) village(ctx, root.peaks[v], root.spots(v))

      ctx.fillStyle = root.ground
      ctx.fillRect(0, root.groundY, width, height - root.groundY)
    }
  }

  // Falling snow over the peaks where it snows now.
  Repeater {
    model: root.peaks

    Item {
      id: fall
      required property var modelData
      required property int index
      readonly property var g: root.geometry(index)
      visible: Model.skyKind(modelData) === "snow"
      x: g.cx - g.slot * 0.45
      y: root.groundY - g.h
      width: g.slot * 0.9
      height: g.h
      clip: true

      Repeater {
        model: fall.visible ? 46 : 0

        Rectangle {
          required property int index
          readonly property real seed: (index * 0.61803398875) % 1
          readonly property int speed: 3 + (index % 4)
          width: 2 + (index % 3)
          height: width
          radius: width / 2
          color: root.light
          opacity: 0.35 + 0.15 * (index % 4)
          x: seed * fall.width + Math.sin((root.t * speed * 2 + seed) * 2 * Math.PI) * 10
          y: ((seed * 11 + root.t * speed) % 1) * fall.height
        }
      }
    }
  }

  // Always there, under each mountain: whose it is, what is coming, and ten
  // days of snowfall on a baseline, with a mark under today.
  Repeater {
    model: root.peaks

    Column {
      id: foot
      required property var modelData
      required property int index
      readonly property var g: root.geometry(index)
      x: Math.max(root.unit * 0.5, Math.min(root.width - width - root.unit * 0.5, g.cx - width / 2))
      y: root.groundY + (root.footRoom - height) / 2
      spacing: Math.round(root.unit * 0.2)

      Row {
        anchors.horizontalCenter: parent.horizontalCenter
        spacing: root.unit * 0.7

        Text {
          textFormat: Text.PlainText
          text: foot.modelData.name
          color: root.light
          font.family: root.fontFamily
          font.pixelSize: root.unit * 1.2
          font.bold: true
        }
        Text {
          visible: foot.modelData.next >= 1
          textFormat: Text.PlainText
          text: strings.t("scene.cm").arg(Commons.I18n.formatNumber(foot.modelData.next))
          color: foot.modelData.next >= 20 ? root.accent : root.alpha(root.light, 0.7)
          font.family: root.fontFamily
          font.pixelSize: root.unit * 1.2
          font.bold: true
        }
      }

      Item {
        id: strip
        visible: root.strips
        readonly property real barWidth: Math.round(root.unit * 0.4)
        readonly property real step: barWidth + Math.round(root.unit * 0.2)
        readonly property real gap: Math.round(root.unit * 0.45)
        readonly property real chart: Math.round(root.unit * 1.3)
        anchors.horizontalCenter: parent.horizontalCenter
        width: foot.modelData.days.length * step + gap
        height: chart + Math.round(root.unit * 0.55)

        // The baseline the snow piles up on.
        Rectangle {
          y: strip.chart
          width: parent.width
          height: 1
          color: root.alpha(root.light, 0.3)
        }

        Repeater {
          model: foot.modelData.days

          Rectangle {
            required property var modelData
            required property int index
            readonly property bool past: index < foot.modelData.today
            visible: modelData.cm >= 0.5
            x: index * strip.step + (past ? 0 : strip.gap)
            width: strip.barWidth
            height: Math.max(2, Math.round(strip.chart * Math.min(1, modelData.cm / root.stripScale)))
            y: strip.chart - height
            radius: Math.min(2, width / 3)
            color: past ? root.alpha(root.light, 0.45) : root.accent
          }
        }

        // Today.
        Rectangle {
          x: foot.modelData.today * strip.step + strip.gap
          y: strip.chart + Math.round(root.unit * 0.25)
          width: strip.barWidth
          height: Math.max(2, Math.round(root.unit * 0.2))
          radius: 1
          color: root.light
        }
      }
    }
  }

  // The altitude scale's figures, once, at the edge.
  Repeater {
    model: [1000, 2000, 3000, 4000]

    Text {
      required property int modelData
      textFormat: Text.PlainText
      x: root.unit * 0.6
      y: root.altitudeY(modelData) - height - 2
      visible: root.detailed
      text: strings.t("scene.metres").arg(modelData)
      color: root.alpha(root.light, 0.45)
      font.family: root.fontFamily
      font.pixelSize: root.unit * 0.85
    }
  }

  component Plaque: Rectangle {
    property alias text: plaqueText.text
    width: plaqueText.implicitWidth + root.unit
    height: plaqueText.implicitHeight + root.unit * 0.45
    radius: root.unit * 0.3
    color: root.alpha(root.dark, 0.82)
    border.width: 1
    border.color: root.alpha(root.light, 0.25)

    Text {
      id: plaqueText
      textFormat: Text.PlainText
      anchors.centerIn: parent
      color: root.light
      font.family: root.fontFamily
      font.pixelSize: root.unit * 0.9
    }
  }

  // The facts, each where it is true.
  Repeater {
    model: root.peaks

    Item {
      id: facts
      required property var modelData
      required property int index
      readonly property var at: root.spots(index)
      opacity: root.detailed ? 1 : 0
      visible: opacity > 0
      Behavior on opacity { NumberAnimation { duration: Style.duration(180); easing.type: Easing.OutCubic } }

      // In the valley: how high the village is and the snow lying there.
      Plaque {
        x: Math.max(4, Math.min(root.width - width - 4, facts.at.villageX + facts.at.size * 4.6))
        y: facts.at.villageY - facts.at.size * 0.7 - height / 2
        text: strings.t("plaque.reading")
          .arg(facts.modelData.base)
          .arg(facts.modelData.depthValley === null ? "–" : Commons.I18n.formatNumber(facts.modelData.depthValley))
      }

      // Where the lifts end: how high, and the snow and cold on the mountain.
      Plaque {
        x: Math.max(4, Math.min(root.width - width - 4, facts.at.stationX + facts.at.size * 1.5))
        y: facts.at.stationY - facts.at.size * 0.4 - height / 2
        text: strings.t("plaque.readingCold")
          .arg(facts.modelData.top)
          .arg(facts.modelData.depth === null ? "–" : Commons.I18n.formatNumber(facts.modelData.depth))
          .arg(facts.modelData.temp === null ? "–" : Commons.I18n.formatNumber(Math.round(facts.modelData.temp)))
      }

      // Over the summit: what is coming out of the sky, then whose peak it is.
      Column {
        x: Math.max(4, Math.min(root.width - width - 4, facts.at.summitX - width / 2))
        y: facts.at.summitY - height - root.unit * 0.7
        spacing: Math.round(root.unit * 0.25)

        Text {
          visible: facts.modelData.next >= 1
          anchors.horizontalCenter: parent.horizontalCenter
          textFormat: Text.PlainText
          text: strings.t("scene.coming").arg(Commons.I18n.formatNumber(facts.modelData.next))
          color: facts.modelData.next >= 20 ? root.accent : root.light
          style: Text.Outline
          styleColor: root.alpha(root.dark, 0.85)
          font.family: root.fontFamily
          font.pixelSize: root.unit * 1.35
          font.bold: true
        }

        // Ten days of snowfall, a bar a day over its weekday: the last three
        // days dim, then today (its letter bright) and the six to come.
        Row {
          id: bars
          visible: facts.modelData.next >= 1 || facts.modelData.fresh >= 1
          anchors.horizontalCenter: parent.horizontalCenter
          spacing: 0
          LayoutMirroring.enabled: false

          Repeater {
            model: facts.modelData.days

            Column {
              id: day
              required property var modelData
              required property int index
              readonly property bool past: index < facts.modelData.today
              readonly property bool isToday: index === facts.modelData.today
              width: Math.round(root.unit * 0.95)
              spacing: 1

              Item {
                width: parent.width
                height: root.unit * 2.2

                Rectangle {
                  anchors { bottom: parent.bottom; horizontalCenter: parent.horizontalCenter }
                  width: Math.round(root.unit * 0.55)
                  height: Math.max(2, Math.round(parent.height * Math.min(1, day.modelData.cm / 50)))
                  radius: 1
                  color: day.past ? root.light : root.accent
                  opacity: day.modelData.cm < 0.5 ? 0.25 : (day.past ? 0.5 : 1)
                }
              }
              Text {
                anchors.horizontalCenter: parent.horizontalCenter
                textFormat: Text.PlainText
                text: root.dayLetter(day.modelData.date)
                color: root.alpha(root.light, day.isToday ? 1 : (day.past ? 0.4 : 0.65))
                font.family: root.fontFamily
                font.pixelSize: root.unit * 0.7
                font.bold: day.isToday
              }
            }
          }
        }

        Text {
          anchors.horizontalCenter: parent.horizontalCenter
          textFormat: Text.PlainText
          text: facts.modelData.name
          color: root.light
          style: Text.Outline
          styleColor: root.alpha(root.dark, 0.85)
          font.family: root.fontFamily
          font.pixelSize: root.unit * 1.25
          font.bold: true
        }

        Text {
          anchors.horizontalCenter: parent.horizontalCenter
          textFormat: Text.PlainText
          text: strings.t("scene.peak").arg(facts.modelData.peak).arg(facts.modelData.summit)
          color: root.alpha(root.light, 0.8)
          style: Text.Outline
          styleColor: root.alpha(root.dark, 0.85)
          font.family: root.fontFamily
          font.pixelSize: root.unit * 0.9
        }
      }
    }
  }
}
