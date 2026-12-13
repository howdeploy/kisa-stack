import QtQuick
import QtQuick.Controls

// Native QML adaptation of SL UI Library matte-steps-slider (steps-slider).
Slider {
    id: slider
    from: 0; to: 1
    property bool roundHandle: false
    implicitHeight: 32
    leftPadding: 0; rightPadding: 0
    hoverEnabled: true

    background: Rectangle {
        x: slider.leftPadding + slider.handle.width / 2
        y: (slider.height - height) / 2
        width: slider.availableWidth - slider.handle.width
        height: 4; radius: 2
        color: Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.14)
        Rectangle {
            width: parent.width * slider.visualPosition
            height: parent.height; radius: parent.radius
            color: slider.enabled ? Theme.accent : Theme.muted
        }
    }

    handle: Item {
        x: slider.leftPadding + slider.visualPosition * (slider.availableWidth - width)
        y: (slider.height - height) / 2
        width: 22; height: 22

        // Soft active/hover ring (0 0 0 5px)
        Rectangle {
            anchors { fill: parent; margins: -4 }
            radius: slider.roundHandle ? 15 : 10
            color: Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, slider.pressed ? 0.22 : 0.10)
            opacity: slider.pressed || slider.hovered ? 1 : 0
            Behavior on opacity { NumberAnimation { duration: Theme.duration(200) } }
        }

        Rectangle {
            anchors.fill: parent
            radius: slider.roundHandle ? 11 : slider.pressed ? 6 : 8
            scale: slider.pressed && !Theme.reducedMotion ? 1.06 : 1
            color: slider.enabled ? Theme.accent : Theme.muted
            border.width: 1
            border.color: slider.visualFocus ? Theme.ink : Qt.rgba(1, 1, 1, 0.35)
            Behavior on radius { NumberAnimation { duration: Theme.duration(260); easing.type: Easing.OutCubic } }
            Behavior on scale { NumberAnimation { duration: Theme.duration(200); easing.type: Easing.OutCubic } }
        }
    }
}
