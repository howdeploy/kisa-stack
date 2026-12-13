pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Shapes

// Native QML adaptation of SL UI Library matte-appearance-menu (appearance-menu).
ComboBox {
    id: control
    property string hint: ""
    implicitWidth: 224
    implicitHeight: 38
    font.family: Theme.font
    font.pixelSize: 12
    textRole: "label"
    valueRole: "value"
    hoverEnabled: true
    Accessible.name: hint

    contentItem: UiText {
        text: control.displayText
        verticalAlignment: Text.AlignVCenter
        leftPadding: 13
        rightPadding: 32
        font.pixelSize: control.font.pixelSize
        elide: Text.ElideRight
    }

    // Exact SL UI appearance-menu chevron SVG path (viewBox 0 0 28 28: m8 11 6 6 6-6)
    indicator: Item {
        x: control.width - width - 10
        y: (control.height - height) / 2
        width: 16; height: 16
        rotation: control.popup.visible ? 180 : 0
        Behavior on rotation { NumberAnimation { duration: Theme.duration(240); easing.type: Easing.OutCubic } }

        Shape {
            anchors.fill: parent
            preferredRendererType: Shape.CurveRenderer
            ShapePath {
                fillColor: "transparent"
                strokeColor: control.hovered || control.popup.visible ? Theme.ink : Theme.muted
                strokeWidth: 1.5
                capStyle: ShapePath.RoundCap
                joinStyle: ShapePath.RoundJoin
                PathSvg { path: "M 4.57 6.29 L 8.00 9.71 L 11.43 6.29" }
            }
        }
    }

    background: Rectangle {
        radius: 11
        color: Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b,
            control.popup.visible ? 0.08 : control.hovered ? 0.065 : 0.03)
        border.width: control.visualFocus || control.popup.visible ? 1.5 : 1
        border.color: control.visualFocus || control.popup.visible ? Theme.accent
            : Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, control.hovered ? 0.16 : 0.10)
        Behavior on color { ColorAnimation { duration: Theme.duration(180) } }
        Behavior on border.color { ColorAnimation { duration: Theme.duration(200) } }
    }

    popup: Popup {
        y: control.height + 6
        width: control.width
        padding: 6
        implicitHeight: Math.min(contentItem.implicitHeight + 12, 290)
        background: GrainSurface { radius: 13; grainOpacity: 1; surfaceOpacity: 0.97 }
        enter: Transition {
            ParallelAnimation {
                NumberAnimation { property: "opacity"; from: 0; to: 1; duration: Theme.duration(170); easing.type: Easing.OutCubic }
                NumberAnimation { property: "scale"; from: 0.985; to: 1; duration: Theme.duration(220); easing.type: Easing.OutCubic }
            }
        }
        exit: Transition {
            NumberAnimation { property: "opacity"; to: 0; duration: Theme.duration(110) }
        }
        contentItem: ListView {
            clip: true
            implicitHeight: contentHeight
            spacing: 2
            model: control.popup.visible ? control.delegateModel : null
            currentIndex: control.highlightedIndex
            ScrollIndicator.vertical: ScrollIndicator {}
        }
    }

    delegate: ItemDelegate {
        id: entry
        required property var modelData
        required property int index
        readonly property bool isSelected: control.currentIndex === entry.index
        width: control.width - 12
        implicitHeight: 36
        highlighted: control.highlightedIndex === entry.index
        contentItem: Item {
            UiText {
                anchors { left: parent.left; right: checkGlyph.left; rightMargin: 8; verticalCenter: parent.verticalCenter }
                text: entry.modelData.label
                font.pixelSize: control.font.pixelSize
                color: entry.isSelected ? Theme.ink : Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.88)
                elide: Text.ElideRight
            }
            // Exact SL UI appearance-menu checkmark SVG path (viewBox 0 0 28 28: m5 14 6 6L23 8)
            Shape {
                id: checkGlyph
                anchors { right: parent.right; verticalCenter: parent.verticalCenter }
                width: 15; height: 15
                opacity: entry.isSelected ? 1 : 0
                preferredRendererType: Shape.CurveRenderer
                Behavior on opacity { NumberAnimation { duration: Theme.duration(180) } }
                ShapePath {
                    fillColor: "transparent"
                    strokeColor: Theme.accent
                    strokeWidth: 1.7
                    capStyle: ShapePath.RoundCap
                    joinStyle: ShapePath.RoundJoin
                    PathSvg { path: "M 2.68 7.50 L 5.89 10.71 L 12.32 4.29" }
                }
            }
        }
        background: Rectangle {
            radius: 8
            color: entry.highlighted ? Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.14)
                : entry.isSelected ? Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.05) : "transparent"
            Behavior on color { ColorAnimation { duration: Theme.duration(150) } }
        }
    }
}
