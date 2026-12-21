import QtQuick
import qs.Commons
import qs.Ui

// The bar pill for Panel.qml: a snowflake, and the most snow coming to any
// resort in reach. Left click opens the panel, middle click refreshes.
BarWidget {
  id: root
  moduleName: "nd-snow"

  function injectPanel() {
    var target = panelLoader.item
    if (!target) return
    target.bar = root.bar
    target.settings = root.settings
    target.anchorItem = button
    target.hostWidget = root
    target.store = root.store
  }

  // The plugin's service holds the data. It can come up after the bar does,
  // so look until it is there.
  property var store: null
  onStoreChanged: injectPanel()
  function findStore() {
    var shell = root.bar ? root.bar.shell : null
    var found = shell && typeof shell.serviceFor === "function" ? shell.serviceFor("nd-snow") : null
    if (found) root.store = found
  }
  Timer {
    interval: 500
    repeat: true
    triggeredOnStart: true
    running: !root.store && !!root.bar
    onTriggered: root.findStore()
  }

  // What the bar needs to summon, hide and switch this panel by its widget.
  readonly property bool opened: panelLoader.item ? panelLoader.item.opened === true : false
  readonly property bool popoutSwitchClosing: panelLoader.item ? panelLoader.item.popoutSwitchClosing === true : false
  function open() { if (panelLoader.item) panelLoader.item.open() }
  function close() { if (panelLoader.item) panelLoader.item.close() }
  function closeForPopoutSwitch() { if (panelLoader.item) panelLoader.item.closeForPopoutSwitch() }

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  onBarChanged: injectPanel()
  onSettingsChanged: injectPanel()

  Loader {
    id: panelLoader
    active: true
    source: Qt.resolvedUrl("Panel.qml")
    visible: false
    onLoaded: {
      root.injectPanel()
      Qt.callLater(root.injectPanel)
    }
  }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: panelLoader.item ? panelLoader.item.label : "\u{F0717}"
    tooltipText: panelLoader.item && !root.opened ? panelLoader.item.tooltip : ""

    onPressed: function(mouseButton) {
      if (!panelLoader.item) return
      if (mouseButton === Qt.MiddleButton) panelLoader.item.refresh()
      else panelLoader.item.toggle()
    }
  }
}
