import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Networking
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Model.js" as Model
import "Data.js" as Data

// Snow in the ski resorts within reach of home: a map of the Alps, the resorts
// ranked, and the selected one's ten days of snowfall. Data is Open-Meteo's
// model forecast at each resort's valley and mountain elevation.
Panel {
  id: root
  moduleName: "nd-snow"
  ipcTarget: "nd-snow"
  manageIpc: false

  property var anchorItem: null
  property var hostWidget: null
  readonly property var barIdentity: hostWidget || root

  readonly property string userAgent: "omarchy-shell (+https://github.com/omacom/omarchy)"
  readonly property color fg: bar ? bar.foreground : Commons.Color.foreground
  readonly property color dim: Qt.darker(fg, 1.5)
  readonly property color accent: Commons.Color.accent
  readonly property string fontFamily: bar ? bar.fontFamily : Style.font.family

  Commons.Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  // ---- Everything the panel shows lives in the plugin's service.
  property var store: null
  readonly property var home: store ? store.home : null
  readonly property var reach: store ? store.reach : []
  readonly property var rows: store ? store.rows : []
  readonly property var favorites: store ? store.favorites : []
  readonly property bool failed: store ? store.failed : false
  readonly property double updatedAt: store ? store.updatedAt : 0
  readonly property int radiusKm: store ? store.radiusKm : 0
  readonly property var best: store ? store.best : null

  property string sortMode: "next"
  property int selectedIndex: 0
  // Search: / opens the field, typing narrows the list and the map.
  property bool searching: false
  property string filter: ""
  onFilterChanged: {
    selectedName = ""
    selectedIndex = 0
  }
  readonly property var sorted: Model.sortRows(Model.filterRows(rows, filter), sortMode, favorites)

  function searchInput() { return panel.loadedContent ? panel.loadedContent.searchField : null }
  function startSearch() {
    searching = true
    Qt.callLater(function() {
      var field = root.searchInput()
      if (!field) return
      field.text = root.filter
      field.selectAll()
      field.forceActiveFocus()
    })
  }
  // Keeps the filter; the keys go back to the list.
  function leaveSearch() {
    searching = false
    Qt.callLater(function() { if (panel.loadedContent) panel.loadedContent.forceActiveFocus() })
  }
  function clearSearch() {
    filter = ""
    var field = searchInput()
    if (field) field.text = ""
    leaveSearch()
  }
  readonly property var selected: sorted.length > 0 ? sorted[Math.max(0, Math.min(selectedIndex, sorted.length - 1))] : null
  readonly property real maxDayCm: Math.max(15, Model.maxDayCm(rows))
  readonly property real maxNext: Math.max(20, Model.bestNext(rows) ? Model.bestNext(rows).next : 0)

  // Keep the same resort selected when a refresh or a new favorite reorders the list.
  property string selectedName: ""
  onSelectedChanged: if (selected && !reselecting) selectedName = selected.name
  property bool reselecting: false
  onSortedChanged: {
    reselecting = true
    if (selectedName) selectByName(selectedName)
    reselecting = false
  }

  // What the bar shows: a snowflake, and the most snow coming to a favorite
  // (to any resort when there are none).
  readonly property string label: "\u{F0717}" + (best && best.next >= 5 ? " " + Commons.I18n.formatNumber(best.next) : "")
  readonly property string tooltip: !store ? strings.t("state.noService")
    : !home ? strings.t("tooltip.noHome")
    : best ? strings.t("tooltip.best").arg(Commons.I18n.formatNumber(best.next)).arg(best.name)
    : rows.length > 0 ? strings.t("tooltip.dry") : strings.t("title")

  function open() {
    root.controller.show()
    if (store) store.refreshIfStale()
  }
  function openFromHotkey() { open() }
  function close() {
    if (searching || filter !== "") clearSearch()
    root.controller.hide()
  }
  function toggle() { root.opened ? root.close() : root.open() }
  function switchPanel(direction) {
    if (root.bar && typeof root.bar.switchPanelFrom === "function")
      return root.bar.switchPanelFrom(root.barIdentity, direction)
    return false
  }

  function refresh() { if (store) store.refresh() }

  function toggleFavorite() {
    if (store && selected) store.toggleFavorite(selected.name)
  }

  function select(index) {
    selectedIndex = Math.max(0, Math.min(index, sorted.length - 1))
  }

  function selectByName(name) {
    for (var i = 0; i < sorted.length; i++)
      if (sorted[i].name === name) { selectedIndex = i; return }
  }

  function setSortMode(mode) {
    if (mode === sortMode) return
    sortMode = mode
    selectedName = ""
    selectedIndex = 0
  }

  function cycleSort(step) {
    var modes = Model.SORT_MODES
    setSortMode(modes[(modes.indexOf(sortMode) + step + modes.length) % modes.length])
  }

  function openReport() {
    if (selected) Quickshell.execDetached(["xdg-open", Model.reportUrl(selected)])
  }

  function cm(value) {
    return value === null || value === undefined ? "–" : Commons.I18n.formatNumber(Math.round(value))
  }

  function sortFigure(row) {
    if (sortMode === "near") return Commons.I18n.formatNumber(row.km)
    if (sortMode === "fresh") return cm(row.fresh)
    if (sortMode === "depth") return cm(row.depth)
    return cm(row.next)
  }

  function dayLetter(dateString) {
    var date = new Date(dateString + "T12:00:00")
    return isNaN(date.getTime()) ? "" : Qt.locale(Commons.I18n.formatLocale).standaloneDayName(date.getDay(), Locale.NarrowFormat)
  }

  ShellIpc {
    target: root.ipcTarget
    function open(): void { root.open() }
    function close(): void { root.close() }
    function show(): void { root.open() }
    function hide(): void { root.close() }
    function toggle(): void { root.toggle() }
    function refresh(): void { root.refresh() }
  }

  component Label: Text {
    textFormat: Text.PlainText
    color: root.fg
    font.family: root.fontFamily
    font.pixelSize: Style.font.body
  }

  component Caption: Label {
    color: root.dim
    font.pixelSize: Style.font.caption
    font.letterSpacing: 1
  }

  component Stat: Column {
    property alias title: statTitle.text
    property alias value: statValue.text
    spacing: Style.space(3)
    Caption { id: statTitle }
    Label { id: statValue; font.pixelSize: Style.font.subtitle }
  }

  KeyboardPanel {
    id: panel
    anchorItem: root.anchorItem
    owner: root.barIdentity
    bar: root.bar
    open: root.opened
    centerOnBar: false
    focusTarget: panel.loadedContent
    contentWidth: panel.fittedContentWidth(Style.space(900))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight)

    content: PanelKeyCatcher {
      id: keys
      anchors.fill: parent
      implicitHeight: detail.implicitHeight
      property alias searchField: searchField
      blocked: root.searching

      // Esc first drops a filter, then closes.
      onCloseRequested: root.filter !== "" ? root.clearSearch() : root.close()
      onTabRequested: function(direction) { root.switchPanel(direction) }
      onActivateRequested: root.openReport()
      onMoveRequested: function(dx, dy) {
        if (dy !== 0) root.select(root.selectedIndex + dy)
        else root.cycleSort(dx)
      }
      onTextKey: function(key) {
        if (key === "/") { root.startSearch(); return }
        if (key === "s") root.cycleSort(1)
        else if (key === "r") root.refresh()
        else if (key === "f") root.toggleFavorite()
        else if (key === "b" && root.store) {
          root.store.cycleScene()
          styleNote.restart()
        }
        else if (key === "g") root.select(0)
        else if (key === "G") root.select(root.sorted.length - 1)
      }

      // ---- Left: sort tabs over the ranked resorts.
      Item {
        id: listPane
        width: Style.space(300)
        anchors { left: parent.left; top: parent.top; bottom: parent.bottom }

        Row {
          id: tabs
          spacing: Style.space(4)

          Repeater {
            model: Model.SORT_MODES

            Rectangle {
              id: tab
              required property string modelData
              readonly property bool current: modelData === root.sortMode
              width: tabLabel.implicitWidth + Style.space(16)
              height: tabLabel.implicitHeight + Style.space(8)
              radius: Style.cornerRadius
              color: current ? Style.hoverFillFor(root.fg, root.accent) : "transparent"

              Caption {
                id: tabLabel
                anchors.centerIn: parent
                text: strings.t("sort." + tab.modelData).toUpperCase()
                color: tab.current ? Style.hoverStateColor(root.fg, root.accent) : root.dim
              }
              MouseArea {
                anchors.fill: parent
                cursorShape: Qt.PointingHandCursor
                onClicked: root.setSortMode(tab.modelData)
              }
            }
          }
        }

        Caption {
          anchors { right: parent.right; rightMargin: Style.space(8); verticalCenter: tabs.verticalCenter }
          text: root.sortMode === "near" ? "km" : "cm"
        }

        TextField {
          id: searchField
          visible: root.searching || root.filter !== ""
          anchors { left: parent.left; right: parent.right; top: tabs.bottom; topMargin: Style.space(8) }
          placeholderText: strings.t("search")
          foreground: root.fg
          font.family: root.fontFamily
          onTextChanged: if (root.searching) root.filter = text
          onActiveFocusChanged: if (!activeFocus && root.searching) root.searching = false
          TapHandler { onTapped: root.startSearch() }

          Keys.onPressed: function(event) {
            if (event.key === Qt.Key_Escape) {
              root.clearSearch()
              event.accepted = true
            } else if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter) {
              root.leaveSearch()
              event.accepted = true
            } else if (event.key === Qt.Key_Down) {
              root.select(root.selectedIndex + 1)
              event.accepted = true
            } else if (event.key === Qt.Key_Up) {
              root.select(root.selectedIndex - 1)
              event.accepted = true
            }
          }
        }

        Label {
          visible: root.filter !== "" && root.sorted.length === 0
          anchors { horizontalCenter: list.horizontalCenter; top: list.top; topMargin: Style.space(16) }
          color: root.dim
          font.italic: true
          text: strings.t("search.none")
        }

        ListView {
          id: list
          anchors { left: parent.left; right: parent.right; top: searchField.visible ? searchField.bottom : tabs.bottom; bottom: parent.bottom; topMargin: Style.space(8) }
          clip: true
          boundsBehavior: Flickable.StopAtBounds
          model: root.sorted
          currentIndex: root.selectedIndex
          highlightMoveDuration: 0
          highlightFollowsCurrentItem: true

          delegate: Rectangle {
            id: row
            required property var modelData
            required property int index
            readonly property bool current: index === root.selectedIndex
            width: list.width
            height: Style.space(30)
            radius: Style.cornerRadius
            color: current ? Style.hoverFillFor(root.fg, root.accent) : "transparent"

            Label {
              anchors { left: parent.left; leftMargin: Style.space(8); right: spark.left; rightMargin: Style.space(8); verticalCenter: parent.verticalCenter }
              text: (root.favorites.indexOf(row.modelData.name) !== -1 ? "\u2605 " : "") + row.modelData.name
              elide: Text.ElideRight
              color: row.current ? Style.hoverStateColor(root.fg, root.accent) : root.fg
            }

            // Ten days of snowfall: past, then today onward.
            Row {
              id: spark
              anchors { right: figure.left; rightMargin: Style.space(10); bottom: parent.bottom; bottomMargin: Style.space(7) }
              height: Style.space(16)
              spacing: Style.space(2)
              LayoutMirroring.enabled: false

              Repeater {
                model: row.modelData.days

                Rectangle {
                  required property var modelData
                  required property int index
                  width: Style.space(4)
                  height: Math.max(1, Math.round(spark.height * Math.min(1, modelData.cm / root.maxDayCm)))
                  anchors.bottom: parent.bottom
                  radius: 1
                  color: index < row.modelData.today ? root.fg : root.accent
                  opacity: modelData.cm < 0.5 ? 0.25 : (index < row.modelData.today ? 0.5 : 1)
                }
              }
            }

            Label {
              id: figure
              width: Style.space(40)
              anchors { right: parent.right; rightMargin: Style.space(8); verticalCenter: parent.verticalCenter }
              horizontalAlignment: Text.AlignRight
              text: root.sortFigure(row.modelData)
              font.bold: true
            }

            MouseArea {
              anchors.fill: parent
              cursorShape: Qt.PointingHandCursor
              onClicked: root.select(row.index)
              onDoubleClicked: root.openReport()
            }
          }
        }
      }

      // ---- Right: the selected resort, then the map.
      Column {
        id: detail
        anchors { left: listPane.right; leftMargin: Style.space(20); right: parent.right; top: parent.top }
        spacing: Style.space(12)

        Item {
          id: hero
          width: parent.width
          height: Style.space(180)
          clip: true

          Label {
            visible: !root.selected
            anchors.centerIn: parent
            color: root.dim
            font.italic: true
            text: root.filter !== "" && root.rows.length > 0 ? strings.t("search.none")
              : !root.store ? strings.t("state.noService")
              : !root.home ? strings.t("state.noHome")
              : root.reach.length === 0 ? strings.t("state.noResorts").arg(Commons.I18n.formatNumber(root.radiusKm))
              : root.failed ? strings.t("state.failed") : strings.t("state.fetching")
          }

          // Snow falls here when it is forecast to fall there today.
          Item {
            id: flakes
            anchors.fill: parent
            readonly property int count: root.selected ? Model.flakeCount(root.selected.todayCm) : 0
            property real t: 0
            NumberAnimation on t {
              from: 0; to: 1
              duration: 24000
              loops: Animation.Infinite
              running: root.opened && flakes.count > 0 && !Style.reduceMotion
            }

            Repeater {
              model: flakes.count

              Rectangle {
                required property int index
                // Fixed per flake, so the fall loops without a seam.
                readonly property real seed: (index * 0.61803398875) % 1
                readonly property int speed: 2 + (index % 3)
                readonly property real fall: (seed * 7 + flakes.t * speed) % 1
                width: Style.space(2) + (index % 3)
                height: width
                radius: width / 2
                color: root.fg
                opacity: 0.18 + 0.12 * (index % 4)
                x: seed * flakes.width + Math.sin((flakes.t * speed + seed) * 2 * Math.PI) * Style.space(8)
                y: fall * (flakes.height + height) - height
              }
            }
          }

          Column {
            visible: !!root.selected
            anchors { left: parent.left; top: parent.top }
            spacing: Style.space(4)

            Label {
              text: root.selected ? (root.favorites.indexOf(root.selected.name) !== -1 ? "\u2605 " : "") + root.selected.name : ""
              font.pixelSize: Style.font.title
              font.bold: true
            }
            Caption {
              text: root.selected
                ? strings.t("hero.where").arg(root.selected.country).arg(root.selected.base).arg(root.selected.top).arg(Commons.I18n.formatNumber(root.selected.km))
                : ""
            }

            Row {
              topPadding: Style.space(4)
              spacing: Style.space(6)
              LayoutMirroring.enabled: false

              Label {
                id: bigFigure
                text: root.selected ? root.cm(root.selected.next) : ""
                font.pixelSize: 52
                font.bold: true
                color: root.selected && root.selected.next >= 20 ? root.accent : root.fg
              }
              Column {
                anchors.bottom: bigFigure.bottom
                anchors.bottomMargin: Style.space(10)
                Label { text: "cm"; font.pixelSize: Style.font.subtitle }
                Caption { text: strings.t("hero.next").toUpperCase() }
              }
            }
          }

          Row {
            id: stats
            visible: !!root.selected
            anchors { left: parent.left; bottom: parent.bottom }
            spacing: Style.space(28)

            Stat {
              title: strings.t("hero.fresh").toUpperCase()
              value: root.selected ? root.cm(root.selected.fresh) + " cm" : ""
            }
            Stat {
              title: strings.t("hero.depth").toUpperCase()
              value: root.selected ? root.cm(root.selected.depth) + " / " + root.cm(root.selected.depthValley) + " cm" : ""
            }
            Stat {
              title: strings.t("hero.temp").arg(root.selected ? root.selected.upper : 0).toUpperCase()
              value: root.selected && root.selected.temp !== null ? Commons.I18n.formatNumber(Math.round(root.selected.temp)) + "°" : "–"
            }
          }

          // Ten days of snowfall, day by day.
          Row {
            id: chart
            visible: !!root.selected
            anchors { right: parent.right; top: parent.top; bottom: stats.top; bottomMargin: Style.space(14) }
            spacing: Style.space(5)
            LayoutMirroring.enabled: false

            Repeater {
              model: root.selected ? root.selected.days : []

              Item {
                id: day
                required property var modelData
                required property int index
                readonly property bool past: index < root.selected.today
                readonly property bool isToday: index === root.selected.today
                readonly property real room: chart.height - dayName.height - amount.height - Style.space(8)
                width: Style.space(22)
                height: chart.height

                Caption {
                  id: amount
                  anchors { horizontalCenter: parent.horizontalCenter; bottom: dayBar.top; bottomMargin: Style.space(2) }
                  visible: day.modelData.cm >= 0.5
                  text: Commons.I18n.formatNumber(Math.round(day.modelData.cm))
                  font.letterSpacing: 0
                  color: day.past ? root.dim : root.fg
                }
                Rectangle {
                  id: dayBar
                  anchors { horizontalCenter: parent.horizontalCenter; bottom: dayName.top; bottomMargin: Style.space(4) }
                  width: Style.space(14)
                  height: Math.max(Style.space(2), Math.round(day.room * Math.min(1, day.modelData.cm / root.maxDayCm)))
                  radius: Style.space(2)
                  color: day.past ? root.fg : root.accent
                  opacity: day.modelData.cm < 0.5 ? 0.2 : (day.past ? 0.45 : 1)
                  Behavior on height { NumberAnimation { duration: Style.duration(160); easing.type: Easing.OutCubic } }
                }
                Caption {
                  id: dayName
                  anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom }
                  text: root.dayLetter(day.modelData.date)
                  font.letterSpacing: 0
                  font.bold: day.isToday
                  color: day.isToday ? root.fg : root.dim
                }
              }
            }
          }
        }

        Rectangle { width: parent.width; height: Style.spacing.hairline; color: root.fg; opacity: 0.12 }

        // ---- Map: a dot per resort, sized by the snow coming.
        Item {
          id: map
          width: parent.width
          height: Math.round(width / Model.mapAspect())
          clip: true
          LayoutMirroring.enabled: false

          function point(lon, lat) { return Model.project(lon, lat, width, height) }

          Canvas {
            id: borders
            anchors.fill: parent
            property color stroke: root.fg
            onStrokeChanged: requestPaint()
            onWidthChanged: requestPaint()
            onHeightChanged: requestPaint()

            onPaint: {
              var ctx = getContext("2d")
              ctx.reset()
              ctx.lineJoin = "round"
              var countries = ["AT", "CH"]
              for (var c = 0; c < countries.length; c++) {
                var ring = Data.BORDERS[countries[c]]
                ctx.beginPath()
                for (var i = 0; i < ring.length; i++) {
                  var p = map.point(ring[i][0], ring[i][1])
                  if (i === 0) ctx.moveTo(p.x, p.y)
                  else ctx.lineTo(p.x, p.y)
                }
                ctx.closePath()
                ctx.fillStyle = Qt.rgba(stroke.r, stroke.g, stroke.b, 0.05)
                ctx.fill()
                ctx.strokeStyle = Qt.rgba(stroke.r, stroke.g, stroke.b, 0.35)
                ctx.lineWidth = 1
                ctx.stroke()
              }
            }
          }

          Repeater {
            model: root.sorted

            Rectangle {
              id: dot
              required property var modelData
              required property int index
              readonly property bool current: index === root.selectedIndex
              readonly property var at: map.point(modelData.lon, modelData.lat)
              width: Style.space(5) + Style.spaceReal(12) * modelData.next / root.maxNext
              height: width
              radius: width / 2
              x: at.x - width / 2
              y: at.y - height / 2
              z: current ? 3 : (favorite ? 2 : 1)
              color: Util.alpha(modelData.next >= 1 ? root.accent : root.fg, current ? 0.95 : (modelData.next >= 1 ? 0.55 : 0.3))
              readonly property bool favorite: root.favorites.indexOf(modelData.name) !== -1
              border.width: current ? Math.max(1, Style.space(2)) : (favorite ? 1 : 0)
              border.color: root.fg
              Behavior on width { NumberAnimation { duration: Style.duration(160); easing.type: Easing.OutCubic } }

              MouseArea {
                anchors.fill: parent
                anchors.margins: -Style.space(3)
                cursorShape: Qt.PointingHandCursor
                onClicked: root.select(dot.index)
              }
            }
          }

          // Home.
          Rectangle {
            visible: !!root.home
            readonly property var at: root.home ? map.point(root.home.longitude, root.home.latitude) : Qt.point(0, 0)
            width: Style.space(7)
            height: width
            rotation: 45
            x: at.x - width / 2
            y: at.y - height / 2
            z: 3
            color: root.fg
          }

          Label {
            visible: !!root.selected
            readonly property var at: root.selected ? map.point(root.selected.lon, root.selected.lat) : Qt.point(0, 0)
            readonly property real offset: Style.space(8) + (root.selected ? Style.spaceReal(6) * root.selected.next / root.maxNext : 0)
            text: root.selected ? root.selected.name : ""
            font.pixelSize: Style.font.bodySmall
            font.bold: true
            style: Text.Outline
            styleColor: Commons.Color.popups.background
            z: 4
            x: Math.max(0, Math.min(map.width - width, at.x + offset > map.width - width ? at.x - offset - width : at.x + offset))
            y: Math.max(0, Math.min(map.height - height, at.y - height / 2))
          }
        }

        Item {
          width: parent.width
          height: hints.implicitHeight

          Caption {
            id: hints
            anchors { left: parent.left; right: source.left; rightMargin: Style.space(12) }
            elide: Text.ElideRight
            text: strings.t("hints")
            font.letterSpacing: 0
          }
          Caption {
            id: source
            anchors.right: parent.right
            font.letterSpacing: 0
            // Says which wallpaper b just chose, then goes back to the source.
            Timer { id: styleNote; interval: 2500 }
            color: styleNote.running ? root.fg : root.dim
            text: styleNote.running && root.store
              ? strings.t("scene.is").arg(strings.t(root.store.sceneOn ? "scene.style." + root.store.sceneStyle : "scene.style.off"))
              : root.updatedAt > 0
              ? strings.t("source").arg(Qt.locale(Commons.I18n.formatLocale).toString(new Date(root.updatedAt), "HH:mm"))
              : ""
          }
        }
      }
    }
  }
}
