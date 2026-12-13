import QtQuick

// Native QML adaptation of SL UI Library matte-glide-toggle (glide-toggle).
ActionButton {
    id: control
    property bool selected: false
    signal requested(bool selected)
    implicitWidth: 52; implicitHeight: 30
    padding: 0
    Accessible.role: Accessible.CheckBox
    Accessible.checkable: true
    Accessible.checked: selected
    onClicked: requested(!selected)
    contentItem: Item {}
    background: Rectangle {
        id: track
        radius: 10
        color: control.selected
            ? Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, control.hovered ? 0.34 : 0.26)
            : Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, control.hovered ? 0.09 : 0.05)
        border.width: control.visualFocus ? 2 : 1
        border.color: control.visualFocus ? Theme.accent
            : control.selected ? Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.55)
            : Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.16)
        Behavior on color { ColorAnimation { duration: Theme.duration(300) } }
        Behavior on border.color { ColorAnimation { duration: Theme.duration(260) } }

        // Sliding thumb with press elongation and inner .sl-toggle__dot indicator
        Rectangle {
            id: thumb
            readonly property real baseWidth: 22
            readonly property real pressedWidth: 26
            width: control.down && !Theme.reducedMotion ? pressedWidth : baseWidth
            height: 22
            radius: 7
            anchors.verticalCenter: parent.verticalCenter
            x: control.selected ? (track.width - width - 4) : 4
            color: control.selected ? Theme.accent : Theme.ink
            opacity: control.enabled ? (control.selected ? 1.0 : 0.78) : 0.45
            Behavior on x { NumberAnimation { duration: Theme.duration(360); easing.type: Easing.OutCubic } }
            Behavior on width { NumberAnimation { duration: Theme.duration(200); easing.type: Easing.OutCubic } }
            Behavior on color { ColorAnimation { duration: Theme.duration(260) } }

            Rectangle {
                anchors.centerIn: parent
                width: control.selected ? 10 : 5
                height: 5
                radius: 2.5
                color: control.selected ? Theme.surface : Qt.rgba(Theme.surface.r, Theme.surface.g, Theme.surface.b, 0.55)
                Behavior on width { NumberAnimation { duration: Theme.duration(320); easing.type: Easing.OutCubic } }
                Behavior on color { ColorAnimation { duration: Theme.duration(240) } }
            }
        }
    }
}
