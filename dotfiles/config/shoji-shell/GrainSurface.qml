import QtQuick

Rectangle {
    id: surface
    property real surfaceOpacity: 1
    property real grainOpacity: 0.25
    radius: 10
    clip: true
    readonly property color baseColor: Qt.darker(Theme.surface, 1.12)
    color: Qt.rgba(baseColor.r, baseColor.g, baseColor.b, surfaceOpacity)
    border.width: 1
    border.color: Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.08)

    Image {
        anchors { fill: parent; margins: 1 }
        source: Qt.resolvedUrl("assets/panel-grain.png")
        fillMode: Image.Tile
        opacity: surface.grainOpacity
        asynchronous: true
    }
}
