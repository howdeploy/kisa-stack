pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Layouts
import Quickshell
import Quickshell.Io

ColumnLayout {
    id: root
    spacing: 16

    property var presets: []
    property var services: []
    property var states: ({})
    property string activePresetId: ""
    property string selectedPresetId: ""
    property bool busy: false
    property bool loaded: false
    property string statusText: ""
    property string errorText: ""
    property string lastAction: ""

    readonly property var selectedPreset: presets.find(p => p.id === selectedPresetId) || presets[0] || null
    readonly property string helper: decodeURIComponent(Qt.resolvedUrl("work-modes.py").toString().replace("file://", ""))

    function run(args, actionName) {
        if (worker.running) return;
        busy = true;
        errorText = "";
        lastAction = actionName || args[0] || "";
        worker.command = ["python3", helper].concat(args);
        worker.running = true;
    }

    function refresh() { run(["status"], "status"); }
    function applyPreset(id) { run(["apply", id], "apply"); }

    function savePresets(nextPresets, selectId) {
        if (selectId !== undefined) selectedPresetId = selectId;
        run(["save", JSON.stringify({ presets: nextPresets })], "save");
    }

    function toggleServiceInPreset(unit, enabled) {
        if (!selectedPreset || busy) return;
        const nextPresets = presets.map(preset => {
            if (preset.id !== selectedPreset.id) return preset;
            const list = (preset.services || []).filter(u => u !== unit);
            if (enabled) list.push(unit);
            return Object.assign({}, preset, { services: list });
        });
        savePresets(nextPresets);
    }

    function createPreset(name) {
        const trimmed = name.trim();
        if (!trimmed || busy) return;
        const id = "custom-" + Date.now().toString(36);
        const currentRunning = services.filter(s => states[s.unit] && states[s.unit].active).map(s => s.unit);
        const nextPresets = presets.concat([{
            id: id,
            name: trimmed,
            description: "Пользовательский пресет (сохранён из текущего набора сервисов)",
            builtin: false,
            services: currentRunning
        }]);
        newPresetName.text = "";
        savePresets(nextPresets, id);
    }

    function deleteSelectedPreset() {
        if (!selectedPreset || selectedPreset.builtin || busy) return;
        const nextPresets = presets.filter(p => p.id !== selectedPreset.id);
        savePresets(nextPresets, nextPresets.length ? nextPresets[0].id : "");
    }

    Component.onCompleted: refresh()

    Timer {
        id: postApplyRefresh
        interval: 1500
        onTriggered: root.refresh()
    }

    Process {
        id: worker
        stdout: SplitParser {
            onRead: data => {
                try {
                    const reply = JSON.parse(data);
                    if (Array.isArray(reply.presets)) root.presets = reply.presets;
                    if (Array.isArray(reply.services)) root.services = reply.services;
                    if (reply.states) root.states = reply.states;
                    root.activePresetId = reply.activePresetId || "";
                    root.loaded = true;
                    if (!root.selectedPresetId && root.presets.length) {
                        root.selectedPresetId = root.activePresetId || root.presets[0].id;
                    } else if (root.selectedPresetId && !root.presets.some(p => p.id === root.selectedPresetId)) {
                        root.selectedPresetId = root.presets.length ? root.presets[0].id : "";
                    }
                    if (reply.message) root.statusText = reply.message;
                    if (reply.error) root.errorText = reply.error;
                } catch (failure) {
                    root.errorText = "Не удалось прочитать статус режимов работы";
                }
            }
        }
        onExited: {
            root.busy = false;
            if (root.lastAction === "apply" || root.lastAction === "toggle-service") {
                postApplyRefresh.restart();
            }
        }
    }

    Rectangle {
        Layout.fillWidth: true
        radius: Theme.surfaceRadius
        color: Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.02)
        border.width: 1
        border.color: Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.09)
        implicitHeight: presetsBody.implicitHeight + 36

        ColumnLayout {
            id: presetsBody
            anchors { top: parent.top; left: parent.left; right: parent.right; margins: 18 }
            spacing: 12

            Repeater {
                model: root.presets
                delegate: Rectangle {
                    id: presetCard
                    required property var modelData
                    readonly property bool selected: root.selectedPreset && root.selectedPreset.id === modelData.id
                    readonly property bool active: root.activePresetId === modelData.id
                    Layout.fillWidth: true
                    radius: 11
                    color: active ? Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.16)
                        : selected ? Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.06)
                        : Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.025)
                    border.width: active ? 1.5 : 1
                    border.color: active ? Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.72)
                        : selected ? Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.28)
                        : Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.09)
                    implicitHeight: cardRow.implicitHeight + 22

                    Behavior on color { ColorAnimation { duration: Theme.duration(180) } }
                    Behavior on border.color { ColorAnimation { duration: Theme.duration(180) } }

                    Rectangle {
                        visible: presetCard.active
                        anchors { left: parent.left; top: parent.top; bottom: parent.bottom; margins: 7; leftMargin: 5 }
                        width: 3
                        radius: 2
                        color: Theme.accent
                    }

                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.selectedPresetId = presetCard.modelData.id
                    }

                    RowLayout {
                        id: cardRow
                        anchors { fill: parent; margins: 11; leftMargin: presetCard.active ? 18 : 14; rightMargin: 14 }
                        spacing: 12

                        ColumnLayout {
                            Layout.fillWidth: true
                            spacing: 4
                            RowLayout {
                                spacing: 8
                                UiText {
                                    text: presetCard.modelData.name
                                    font.pixelSize: 13
                                    font.weight: Font.DemiBold
                                }
                                Rectangle {
                                    visible: presetCard.active
                                    radius: 5
                                    color: Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.24)
                                    implicitWidth: activeLabel.implicitWidth + 12
                                    implicitHeight: 18
                                    UiText { id: activeLabel; anchors.centerIn: parent; text: "Активен"; font.pixelSize: 10; font.weight: Font.DemiBold; color: Theme.accent }
                                }
                            }
                            UiText {
                                text: presetCard.modelData.description || ""
                                visible: text !== ""
                                Layout.fillWidth: true
                                wrapMode: Text.Wrap
                                font.pixelSize: 11
                                color: Theme.muted
                            }
                        }

                        SettingsActionButton {
                            text: presetCard.active ? "Активен" : "Применить"
                            highlighted: !presetCard.active
                            enabled: !root.busy
                            implicitHeight: 32
                            font.pixelSize: 11
                            onClicked: {
                                root.selectedPresetId = presetCard.modelData.id;
                                root.applyPreset(presetCard.modelData.id);
                            }
                        }
                    }
                }
            }

            RowLayout {
                Layout.fillWidth: true
                spacing: 8
                SettingsField {
                    id: newPresetName
                    Layout.fillWidth: true
                    placeholderText: "Название нового пресета (сохранит текущие запущенные сервисы)"
                    Accessible.name: "Название нового пресета"
                    onAccepted: root.createPreset(text)
                }
                SettingsActionButton {
                    text: "Создать"
                    enabled: !root.busy && newPresetName.text.trim().length > 0
                    implicitHeight: 38
                    font.pixelSize: 11
                    onClicked: root.createPreset(newPresetName.text)
                }
            }

            UiText {
                visible: root.errorText !== "" || root.statusText !== ""
                text: root.errorText || root.statusText
                color: root.errorText !== "" ? Theme.danger : Theme.muted
                Layout.fillWidth: true
                wrapMode: Text.Wrap
                font.pixelSize: 11
            }
        }
    }

    Rectangle {
        Layout.fillWidth: true
        visible: !!root.selectedPreset
        radius: Theme.surfaceRadius
        color: Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.02)
        border.width: 1
        border.color: Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.09)
        implicitHeight: servicesBody.implicitHeight + 36

        ColumnLayout {
            id: servicesBody
            anchors { top: parent.top; left: parent.left; right: parent.right; margins: 18 }
            spacing: 12

            RowLayout {
                Layout.fillWidth: true
                ColumnLayout {
                    Layout.fillWidth: true
                    spacing: 2
                    UiText {
                        text: root.selectedPreset ? "Состав пресета «" + root.selectedPreset.name + "»" : "Сервисы"
                        font.pixelSize: 13
                        font.weight: Font.DemiBold
                    }
                    UiText {
                        text: "Выбери сервисы для этого пресета и нажми «Применить»."
                        font.pixelSize: 11
                        color: Theme.muted
                        wrapMode: Text.Wrap
                        Layout.fillWidth: true
                    }
                }
                SettingsActionButton {
                    visible: !!root.selectedPreset && !root.selectedPreset.builtin
                    text: "Удалить пресет"
                    implicitHeight: 28
                    font.pixelSize: 11
                    enabled: !root.busy
                    onClicked: root.deleteSelectedPreset()
                }
            }

            Repeater {
                model: root.services
                delegate: SettingsRow {
                    id: svcRow
                    required property var modelData
                    readonly property var info: root.states[modelData.unit] || ({ active: false, state: "unknown", loaded: false, failed: false, conditionUnmet: false })
                    readonly property bool inPreset: !!root.selectedPreset && (root.selectedPreset.services || []).includes(modelData.unit)
                    readonly property string stateBadge: info.conditionUnmet ? "✕ не выполнено условие"
                        : info.failed ? "✕ ошибка запуска"
                        : info.active && info.state === "activating" ? "◌ запускается…"
                        : info.active ? "● работает"
                        : "○ остановлен"
                    visible: info.loaded
                    label: modelData.label
                    description: svcRow.stateBadge + " · " + modelData.description

                    SettingsToggle {
                        selected: svcRow.inPreset
                        enabled: !root.busy
                        Accessible.name: svcRow.modelData.label + " в пресете"
                        onRequested: nextSelected => root.toggleServiceInPreset(svcRow.modelData.unit, nextSelected)
                    }
                }
            }
        }
    }
}
