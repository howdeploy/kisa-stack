import QtQuick
import QtQuick.Controls
import QtQuick.Shapes

// Native QML adaptation of SL UI Library matte-text-input (text-input).
TextField {
    id: control
    property bool clearable: true
    implicitHeight: 40
    color: Theme.ink
    placeholderTextColor: Theme.muted
    selectionColor: Theme.accent
    selectedTextColor: Theme.surface
    font.family: Theme.font
    font.pixelSize: 12
    leftPadding: 13
    rightPadding: clearable && text.length > 0 ? 36 : 13
    hoverEnabled: true

    background: Rectangle {
        radius: 11
        color: Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b,
            control.activeFocus ? 0.065 : control.hovered ? 0.05 : 0.03)
        border.width: control.activeFocus ? 1.5 : 1
        border.color: control.activeFocus ? Theme.accent
            : Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, control.hovered ? 0.16 : 0.10)
        Behavior on color { ColorAnimation { duration: Theme.duration(260) } }
        Behavior on border.color { ColorAnimation { duration: Theme.duration(220) } }
    }

    Item {
        visible: control.clearable && control.text.length > 0 && control.enabled
        anchors { right: parent.right; rightMargin: 6; verticalCenter: parent.verticalCenter }
        width: 26; height: 26

        Rectangle {
            anchors.fill: parent
            radius: 7
            color: clearArea.containsMouse ? Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.12) : "transparent"
            Behavior on color { ColorAnimation { duration: Theme.duration(160) } }
        }
        Shape {
            anchors.centerIn: parent
            width: 14; height: 14
            preferredRendererType: Shape.CurveRenderer
            ShapePath {
                fillColor: "transparent"
                strokeColor: clearArea.containsMouse ? Theme.ink : Theme.muted
                strokeWidth: 1.6
                capStyle: ShapePath.RoundCap
                joinStyle: ShapePath.RoundJoin
                PathSvg { path: "M 3.5 3.5 L 10.5 10.5 M 10.5 3.5 L 3.5 10.5" }
            }
        }
        MouseArea {
            id: clearArea
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: { control.text = ""; control.forceActiveFocus(); }
        }
    }
}
