pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Quickshell.Io

Item {
    id: root
    implicitWidth: 336
    implicitHeight: content.implicitHeight + 32
    width: implicitWidth
    height: implicitHeight
    readonly property real pixelScale: (width - 32) / 128
    property var assets: ({ scenes: {}, unknown: [], icons: [] })
    property var homeImages: []
    property bool bridgeAvailable: false
    property bool fresh: false
    property double receivedAt: 0
    property double sourceUpdatedAt: 0
    property double now: Date.now()
    property string scene: "template"
    property double startedAt: Date.now()
    property double elapsed: 0
    property var control: ({ board: {} })
    property string actionError: ""
    readonly property bool boardFresh: !feedStale && control.board && control.board.usbConnected === true
        && typeof control.board.updatedAt === "number" && now - control.board.updatedAt * 1000 >= -2000
        && now - control.board.updatedAt * 1000 <= 5000
    readonly property bool feedStale: !receivedAt || now - receivedAt > 7000
    readonly property bool stale: feedStale || !sourceUpdatedAt || now - sourceUpdatedAt > 20000
        || now - sourceUpdatedAt < -2000
    readonly property var entry: assets.scenes[scene] || {}
    readonly property bool home: scene.indexOf("home-") === 0 && scene !== "home-transition"
    readonly property int page: home ? Number(scene.slice(-1)) : 0
    readonly property var animation: entry.animation || null
    readonly property int animationDuration: animation ? animation.steps.reduce((sum, step) => sum + step.duration, 0) : 0
    readonly property int currentFrame: frameAt(elapsed)
    readonly property string homeImage: (!stale && fresh ? homeImages : assets.unknown)[page] || ""
    readonly property string errorText: feedStale || !bridgeAvailable ? "Мост недоступен"
        : !boardFresh ? "Нет подтверждения от платы" : actionError
            || (home && (stale || !fresh) ? "Нет свежих данных" : "")
    readonly property var tabs: home || scene === "home-transition" ? [
        { scene: "template", icon: -1, label: "На главный экран" },
        { scene: "home-0", icon: 1, label: "Обзор дома" },
        { scene: "home-1", icon: 2, label: "Смартфон" },
        { scene: "home-2", icon: 3, label: "Сеть" },
        { scene: "home-3", icon: 4, label: "Расписание — демо" }
    ] : scene === "template" ? [
        { scene: "template", icon: 0, label: "NekoOS" },
        { scene: "home-0", icon: 1, label: "Дом" },
        { scene: "game", icon: 5, label: "Minecraft — демо" }
    ] : [{ scene: "template", icon: -1, label: "На главный экран" }]

    function frameAt(time) {
        if (!animation || Theme.reducedMotion) return 0;
        const steps = animation.steps;
        let remaining = animation.loop === false ? Math.min(time, animationDuration - 1) : time % animationDuration;
        for (const step of steps) {
            if (remaining < step.duration) return step.frame;
            remaining -= step.duration;
        }
        return 0;
    }
    function choose(value, offset = 0) {
        scene = value;
        startedAt = Date.now() - offset;
        elapsed = offset;
    }
    function open(value) {
        if (!boardFresh || action.running) return;
        const mode = value === "template" ? "idle" : value === "game" ? "game" : "house";
        const page = mode === "house" ? Number(value.slice(-1)) : 0;
        actionError = "";
        action.command = ["node", Settings.lilygoFeed, "select", mode, String(page)];
        action.running = true;
    }
    function synchronize(value) {
        if (!value || !value.board) return;
        control = value;
        now = Date.now();
        if (!boardFresh) return;
        const board = value.board;
        let next = board.mode === "idle" ? "template" : board.mode === "house"
            ? (board.phase === "enter" ? "home-transition" : "home-" + board.page)
            : board.mode === "game" ? (board.phase === "enter" ? "game-transition" : "game") : "";
        if (!next) return;
        const offset = board.elapsed + Math.max(0, now - board.updatedAt * 1000);
        if (board.phase === "enter") {
            const transition = assets.scenes[next];
            const duration = transition ? transition.animation.steps.reduce((sum, step) => sum + step.duration, 0) : 0;
            if (Theme.reducedMotion || (duration && offset >= duration))
                next = board.mode === "house" ? "home-" + board.page : "game";
        }
        // Ignore USB receipt jitter instead of rewinding a running animation on every poll.
        if (next !== scene || (animation && Math.abs(offset - (now - startedAt)) > 120)) choose(next, offset);
    }

    WidgetSurface { anchors.fill: parent }
    ColumnLayout {
        id: content
        anchors { left: parent.left; right: parent.right; top: parent.top; margins: 16 }
        spacing: 12
        Rectangle {
            Layout.fillWidth: true
            implicitHeight: 64 * root.pixelScale
            color: "black"
            Image {
                anchors.fill: parent
                visible: root.home
                source: root.home ? root.homeImage : ""
                sourceSize: Qt.size(width, height)
                retainWhileLoading: true
                smooth: false
                fillMode: Image.PreserveAspectFit
            }
            Repeater {
                model: Object.keys(root.assets.scenes)
                delegate: Item {
                    id: cachedScene
                    required property string modelData
                    anchors.fill: parent
                    visible: root.scene === modelData
                    Repeater {
                        model: root.assets.scenes[cachedScene.modelData].frames
                        delegate: Image {
                            required property string modelData
                            required property int index
                            anchors.fill: parent
                            source: modelData
                            sourceSize: Qt.size(width, height)
                            smooth: false
                            fillMode: Image.PreserveAspectFit
                            visible: index === root.currentFrame
                        }
                    }
                }
            }
            Repeater {
                model: root.scene === "template" ? [
                    { x: 72, y: 18, target: "home-0", label: "Открыть дом" },
                    { x: 72, y: 42, target: "game", label: "Открыть Minecraft — демо" }
                ] : []
                delegate: ActionButton {
                    required property var modelData
                    x: modelData.x * root.pixelScale; y: modelData.y * root.pixelScale
                    width: 20 * root.pixelScale; height: 20 * root.pixelScale
                    hint: modelData.label
                    enabled: root.boardFresh && !action.running
                    padding: 0
                    contentItem: Item {}
                    background: Rectangle {
                        radius: Theme.surfaceRadius
                        color: parent.hovered ? Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.16) : "transparent"
                        border.width: parent.visualFocus ? 2 : 0
                        border.color: Theme.accent
                    }
                    onClicked: root.open(modelData.target)
                }
            }
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: 6
            Repeater {
                model: root.tabs
                delegate: ActionButton {
                    id: tab
                    required property var modelData
                    required property int index
                    Layout.fillWidth: root.tabs.length > 1
                    Layout.preferredWidth: root.tabs.length === 1 ? 40 : 1
                    Layout.minimumWidth: 0
                    implicitHeight: 40
                    padding: 6
                    translucent: true
                    hint: modelData.label
                    enabled: root.assets.icons.length === 6 && root.boardFresh && !action.running
                    highlighted: root.boardFresh && (root.scene === modelData.scene
                        || (modelData.scene === "home-0" && root.scene === "home-transition"))
                    Accessible.role: Accessible.RadioButton
                    Accessible.checkable: true
                    Accessible.checked: highlighted
                    contentItem: Item {
                        Image {
                            anchors.fill: parent
                            visible: tab.modelData.icon >= 0
                            source: root.assets.icons[tab.modelData.icon] || ""
                            sourceSize: Qt.size(32, 24)
                            fillMode: Image.PreserveAspectFit
                            smooth: false
                        }
                        PanelIcon {
                            anchors.centerIn: parent
                            visible: tab.modelData.icon === -1
                            name: "chevron-right"
                            rotation: 180
                        }
                    }
                    onClicked: root.open(modelData.scene)
                }
            }
        }
        UiText {
            Layout.fillWidth: true
            visible: root.errorText !== "" || root.scene === "game"
            text: root.errorText || "Minecraft · DEMO"
            font.pixelSize: 16
            color: Theme.muted
        }
    }
    Process {
        id: feed
        running: true
        command: ["node", Settings.lilygoFeed]
        stdout: SplitParser {
            onRead: data => {
                try {
                    const value = JSON.parse(data);
                    if (value.type === "assets" && value.scenes && value.unknown.length === 4 && value.icons.length === 6)
                        root.assets = value;
                    else if (value.type === "home" && typeof value.available === "boolean" && typeof value.fresh === "boolean") {
                        if (Array.isArray(value.images) && value.images.length === 4) root.homeImages = value.images;
                        root.bridgeAvailable = value.available === true;
                        root.fresh = value.fresh === true;
                        root.sourceUpdatedAt = typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt)
                            ? value.updatedAt : 0;
                        root.receivedAt = Date.now();
                        root.now = Date.now();
                        root.synchronize(value.control);
                    }
                } catch (error) { /* Malformed output never supplies live values. */ }
            }
        }
        onExited: root.receivedAt = 0
    }
    Process {
        id: action
        property bool received: false
        onStarted: received = false
        stdout: SplitParser {
            onRead: data => {
                try {
                    const value = JSON.parse(data);
                    action.received = true;
                    root.actionError = value.ok === true ? "" : "Переключение не подтверждено";
                    root.synchronize(value.control);
                } catch (error) { root.actionError = "Переключение не подтверждено"; }
            }
        }
        onExited: { if (!received) root.actionError = "Мост недоступен"; }
    }
    Timer {
        interval: 2500; running: !feed.running; repeat: true
        onTriggered: feed.running = true
    }
    Timer { interval: 1000; running: true; repeat: true; onTriggered: root.now = Date.now() }
    Timer {
        interval: 40
        running: root.visible && root.boardFresh && !!root.animation && !Theme.reducedMotion
        repeat: true
        onTriggered: {
            root.elapsed = Date.now() - root.startedAt;
            if (root.animation.loop === false && root.elapsed >= root.animationDuration)
                root.choose(root.scene === "home-transition" ? "home-" + root.control.board.page : root.animation.next);
        }
    }
    Connections {
        target: Theme
        function onReducedMotionChanged() {
            if (Theme.reducedMotion && root.animation && root.animation.next)
                root.choose(root.scene === "home-transition" ? "home-" + root.control.board.page : root.animation.next);
        }
    }
}
