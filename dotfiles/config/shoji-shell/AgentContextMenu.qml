pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import "AgentWheelFaces.js" as WheelFaces

PanelWindow {
    id: menu
    property var snapshot: null
    property var target: null
    property bool opened: false
    property string captureError: ""
    property int revision: 0
    readonly property var targetScreen: target ? Quickshell.screens.find(s => s.name === target.output) || null : null
    readonly property bool blocked: Quickshell.env("SHOJI_ENABLE_AGENT_CONTEXT") !== "1" || !VoiceSystem.enabled || Lock.locked || Lock.secure
    readonly property string backend: Qt.resolvedUrl("agent-context.py").toString().replace("file://", "")
    screen: targetScreen
    anchors { top: true; bottom: true; left: true; right: true }
    visible: opened && !!targetScreen && !blocked
    color: "transparent"
    surfaceFormat.opaque: false
    exclusionMode: ExclusionMode.Ignore
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.namespace: "shoji-agent-context"
    WlrLayershell.keyboardFocus: visible ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None
    onVisibleChanged: {
        if (visible) Qt.callLater(() => { if (menu.visible) wheel.forceActiveFocus(); });
    }
    onTargetScreenChanged: { if (!targetScreen) cancel(); }

    function notify(message) {
        Quickshell.execDetached(["notify-send", "--app-name=Shoji", "Что это?", message]);
    }
    function cancel() {
        revision++;
        opened = false;
        snapshot = null;
        captureError = "";
        collector.running = false;
        collector.request = "";
    }
    function captureFailed(message) { captureError = message; notify(message); }
    function prepare(raw) {
        if (blocked || sender.running) return;
        if (opened) { cancel(); return; }
        if (collector.running) return;
        try {
            const value = JSON.parse(raw);
            if (value.version !== 1 || !value.menu || !Number.isFinite(value.menu.x)
                || !Number.isFinite(value.menu.y) || !Quickshell.screens.some(s => s.name === value.output)) return;
            target = value;
            snapshot = null;
            captureError = "";
            revision++;
            opened = true;
            if (value.windowId) {
                collector.requestRevision = revision;
                collector.request = JSON.stringify(value);
                collector.running = true;
            }
        } catch (error) { notify("Не удалось определить выбранное окно."); }
    }
    function explain() {
        if (blocked || !snapshot || sender.running) return;
        sender.request = JSON.stringify(snapshot);
        cancel();
        sender.running = true;
    }
    IpcHandler {
        target: "agent-context"
        function prepare(value: string): void { menu.prepare(value); }
        function close(): void { menu.cancel(); }
        function status(): string {
            return JSON.stringify({ opened: menu.opened, visible: menu.visible,
                collecting: collector.running, ready: !!menu.snapshot, error: menu.captureError });
        }
    }
    Connections {
        target: Lock
        function onLockedChanged(): void { if (menu.blocked) menu.cancel(); }
        function onSecureChanged(): void { if (menu.blocked) menu.cancel(); }
    }
    Process {
        id: collector
        property string request: ""
        property bool replied: false
        property int requestRevision: 0
        command: ["python3", menu.backend, "capture"]
        stdinEnabled: true
        onStarted: { replied = false; write(request + "\n"); request = ""; }
        stdout: SplitParser {
            onRead: data => {
                if (collector.requestRevision !== menu.revision) return;
                try {
                    const result = JSON.parse(data);
                    collector.replied = true;
                    if (menu.blocked || !menu.opened) return;
                    if (result.error) { menu.captureFailed(result.error); return; }
                    if (result.version !== 1 || !result.element || !Array.isArray(result.context)) throw new Error("Invalid capture");
                    menu.snapshot = result;
                } catch (error) { if (!menu.blocked) menu.captureFailed("Не удалось прочитать контекст окна."); }
            }
        }
        stderr: StdioCollector {}
        onExited: {
            request = "";
            if (!replied && requestRevision === menu.revision && !menu.blocked)
                menu.captureFailed("Чтение окна не завершилось. Попробуй ещё раз.");
        }
    }
    Timer {
        interval: 9000
        running: collector.running
        onTriggered: {
            menu.revision++;
            collector.running = false;
            collector.request = "";
            if (!menu.blocked) menu.captureFailed("Приложение не ответило через AT-SPI.");
        }
    }
    Process {
        id: sender
        property string request: ""
        property bool replied: false
        command: [Quickshell.env("SHOJI_AGENT_PYTHON") || "python3", menu.backend, "explain"]
        stdinEnabled: true
        onStarted: { replied = false; write(request + "\n"); request = ""; }
        stdout: SplitParser {
            onRead: data => {
                try {
                    const result = JSON.parse(data);
                    sender.replied = true;
                    menu.notify(result.ok ? "Запрос отправлен. Ответ появится в выбранном чате."
                        : result.error || "Не удалось отправить контекст.");
                } catch (error) { menu.notify("Результат отправки неизвестен. Проверь чат; повтора не будет."); }
            }
        }
        stderr: StdioCollector {}
        onExited: {
            request = "";
            if (!replied) menu.notify("Результат отправки неизвестен. Проверь чат; повтора не будет.");
        }
    }
    Timer { interval: 45000; running: sender.running; onTriggered: sender.running = false }
    MouseArea { anchors.fill: parent; acceptedButtons: Qt.AllButtons; onClicked: menu.cancel() }
    FocusScope {
        id: wheel
        property int hoveredIndex: -1
        property int selectedIndex: -1
        readonly property int activeIndex: hoveredIndex >= 0 ? hoveredIndex : selectedIndex
        width: Math.max(1, Math.min(360, menu.width - 24, menu.height - 24))
        height: width
        x: Math.max(12, Math.min(menu.target ? menu.target.menu.x - width / 2 : 12, menu.width - width - 12))
        y: Math.max(12, Math.min(menu.target ? menu.target.menu.y - height / 2 : 12, menu.height - height - 12))
        focus: true
        function focusFace(index) {
            const next = (index + 6) % 6;
            hoveredIndex = -1;
            selectedIndex = next;
            faces.itemAt(next).forceActiveFocus(Qt.TabFocusReason);
        }
        // One ring in 400 units: six 56-degree sectors between radii 68 and 148, 4 degrees apart.
        function sectorPath(ctx, index) {
            const start = (index * 60 - 118) * Math.PI / 180;
            const end = (index * 60 - 62) * Math.PI / 180;
            ctx.beginPath();
            ctx.arc(200, 200, 148, start, end, false);
            ctx.arc(200, 200, 68, end, start, true);
            ctx.closePath();
        }
        function inSector(index, x, y) {
            const dx = x * 400 / width - 200, dy = y * 400 / height - 200;
            const radius = Math.hypot(dx, dy);
            const turn = ((Math.atan2(dx, -dy) * 180 / Math.PI - index * 60 + 540) % 360) - 180;
            return radius >= 68 && radius <= 148 && Math.abs(turn) <= 28;
        }
        Connections {
            target: menu
            function onOpenedChanged() { wheel.hoveredIndex = -1; wheel.selectedIndex = -1; }
        }
        Keys.onEscapePressed: menu.cancel()
        Keys.onLeftPressed: focusFace((activeIndex < 0 ? 0 : activeIndex) - 1)
        Keys.onRightPressed: focusFace((activeIndex < 0 ? -1 : activeIndex) + 1)
        Keys.onUpPressed: focusFace(0)
        Keys.onDownPressed: focusFace(3)
        Keys.onReturnPressed: { if (closeButton.activeFocus) menu.cancel(); else if (activeIndex <= 0) menu.explain(); }
        Keys.onEnterPressed: { if (closeButton.activeFocus) menu.cancel(); else if (activeIndex <= 0) menu.explain(); }
        Repeater {
            id: faces
            model: 6
            // Every sector of the ring is itself a face: its outline stays the ring arcs,
            // the eyes are drawn straight into it. Only the chosen sector grows and moves its eyes.
            delegate: Button {
                id: face
                required property int index
                readonly property bool chosen: wheel.activeIndex === index
                readonly property bool expressive: chosen && menu.visible && !Theme.reducedMotion
                readonly property real middleX: 200 + 108 * Math.sin(index * Math.PI / 3)
                readonly property real middleY: 200 - 108 * Math.cos(index * Math.PI / 3)
                property real grow: chosen ? (down ? 1.04 : 1.08) : 1
                property var eyes: WheelFaces.faces[index].rest
                property double startedAt: 0
                anchors.fill: parent
                z: chosen ? 2 : 1
                hoverEnabled: true
                padding: 0
                transform: Scale {
                    origin.x: face.middleX * face.width / 400
                    origin.y: face.middleY * face.height / 400
                    xScale: face.grow
                    yScale: face.grow
                }
                Behavior on grow { NumberAnimation { duration: Theme.duration(face.down ? 100 : 180); easing.type: Easing.OutCubic } }
                containmentMask: QtObject {
                    function contains(point: point): bool { return wheel.inSector(face.index, point.x, point.y); }
                }
                onHoveredChanged: {
                    if (hovered) wheel.hoveredIndex = index;
                    else if (wheel.hoveredIndex === index) wheel.hoveredIndex = -1;
                }
                onActiveFocusChanged: { if (activeFocus) { wheel.hoveredIndex = -1; wheel.selectedIndex = index; } }
                onExpressiveChanged: {
                    if (expressive) startedAt = Date.now();
                    else eyes = WheelFaces.faces[index].rest;
                }
                onEyesChanged: art.requestPaint()
                onVisualFocusChanged: art.requestPaint()
                Timer {
                    interval: 33
                    repeat: true
                    running: face.expressive
                    onTriggered: {
                        const next = WheelFaces.eyesAt(face.index, Date.now() - face.startedAt);
                        if (next !== face.eyes) face.eyes = next;
                    }
                }
                background: null
                contentItem: Canvas {
                    id: art
                    onWidthChanged: requestPaint()
                    onHeightChanged: requestPaint()
                    onPaint: {
                        const ctx = getContext("2d"); ctx.reset(); ctx.scale(width / 400, height / 400);
                        ctx.lineJoin = "round";
                        if (face.visualFocus) {
                            wheel.sectorPath(ctx, face.index);
                            ctx.lineWidth = 8; ctx.strokeStyle = Theme.accent; ctx.stroke();
                        }
                        wheel.sectorPath(ctx, face.index);
                        const skin = ctx.createLinearGradient(face.middleX - 12, face.middleY - 44, face.middleX + 12, face.middleY + 44);
                        skin.addColorStop(0, "#e7eaf7"); skin.addColorStop(1, "#cba6f7");
                        ctx.fillStyle = skin; ctx.fill();
                        ctx.lineWidth = 2.5; ctx.strokeStyle = "#11111b"; ctx.stroke();
                        wheel.sectorPath(ctx, face.index); ctx.clip();
                        ctx.fillStyle = "#171721";
                        for (const eye of face.eyes) {
                            ctx.beginPath();
                            for (let i = 0; i < eye.length; i += 2) {
                                if (i === 0) ctx.moveTo(face.middleX + eye[i], face.middleY + eye[i + 1]);
                                else ctx.lineTo(face.middleX + eye[i], face.middleY + eye[i + 1]);
                            }
                            ctx.closePath(); ctx.fill();
                        }
                    }
                }
                Accessible.name: index === 0 ? "Что это?" : "Будущая опция " + (index + 1)
                Accessible.description: index !== 0 ? "Действие ещё не назначено"
                    : menu.captureError || (menu.snapshot ? "Объяснить элемент в выбранном чате" : "Ожидание контекста окна")
                onClicked: { wheel.selectedIndex = index; if (index === 0) menu.explain(); }
                KeyNavigation.tab: index < 5 ? faces.itemAt(index + 1) : closeButton
                KeyNavigation.backtab: index > 0 ? faces.itemAt(index - 1) : closeButton
            }
        }
        Button {
            id: closeButton
            anchors.centerIn: parent
            width: wheel.width * 0.26
            height: width
            z: 3
            hoverEnabled: true
            background: WidgetSurface {
                radius: width / 2
                border.color: closeButton.visualFocus ? Theme.accent : Qt.rgba(Theme.ink.r, Theme.ink.g, Theme.ink.b, 0.09)
            }
            contentItem: UiText {
                text: "×"
                font.pixelSize: 22
                color: closeButton.hovered || closeButton.visualFocus ? Theme.ink : Theme.muted
                horizontalAlignment: Text.AlignHCenter
                verticalAlignment: Text.AlignVCenter
            }
            Accessible.name: "Закрыть колесо"
            onClicked: menu.cancel()
            KeyNavigation.tab: faces.itemAt(0)
            KeyNavigation.backtab: faces.itemAt(5)
        }
    }
}
