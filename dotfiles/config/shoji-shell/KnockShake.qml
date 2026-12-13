pragma Singleton
pragma ComponentBehavior: Bound
import QtQuick
import Quickshell
import Quickshell.Io

// Ani knocks on the glass of the screen and the desktop feels it: every knock makes the pieces of
// the top bar, the dock and its icons hop and tilt (ShakeBody), a few may come off and fall to the
// bottom of the screen, and when she walks away everything goes back to its place.
//
// Her player writes one event per knock, and one when she leaves, to
// ~/.local/state/animates/desktop-shake.json: {"seq", "at" (ms since the epoch), "kind": "knock" |
// "restore", "strength": 0..1}. Nothing is polled: the file is watched, and the motion is finite.
// SHOJI_REDUCED_MOTION=1 turns the whole thing off.
Singleton {
    id: root
    signal knocked(real strength)
    signal restored()
    property int knocks: 0
    property int fallen: 0
    readonly property int mostFallen: 3
    // Pieces that have come off: a picture of each falls in a layer over the whole screen
    // (ScreenShell), lands on the bottom edge of the monitor and flies back when she leaves.
    readonly property ListModel pieces: ListModel {}
    property int serial: 0
    signal returned(int pid)
    function drop(shot: string, x: real, y: real, width: real, height: real, turn: real): int {
        serial += 1;
        pieces.append({ pid: serial, shot: shot, px: x, py: y, pw: width, ph: height, turn: turn });
        return serial;
    }
    function land(pid: int): void {
        for (let i = 0; i < pieces.count; i++)
            if (pieces.get(i).pid === pid) { pieces.remove(i); break; }
        returned(pid);
    }
    property double seen: -1

    function take(raw: string): void {
        let event;
        try { event = JSON.parse(raw); } catch (error) { return; }
        if (!event || typeof event.seq !== "number" || typeof event.at !== "number" || event.seq === seen) return;
        seen = event.seq;
        received += 1;
        // What was in the file before the shell started, or a knock that arrives late, is not replayed.
        if (Theme.reducedMotion || Math.abs(Date.now() - event.at) > 3000) return;
        if (event.kind === "knock") {
            knocks += 1;
            settle.restart();
            knocked(Math.max(0.2, Math.min(1, Number(event.strength) || 0.6)));
        } else if (event.kind === "restore") put();
    }
    function put(): void {
        settle.stop();
        if (knocks === 0 && fallen === 0) return;
        knocks = 0;
        fallen = 0;
        restored();
    }
    property int received: 0
    // `quickshell ipc call knock status` tells whether her knocks arrive here.
    IpcHandler {
        target: "knock"
        function status(): string {
            return JSON.stringify({ received: root.received, knocks: root.knocks, fallen: root.fallen, falling: root.pieces.count, reducedMotion: Theme.reducedMotion });
        }
    }
    // If her player goes away mid-knock nothing is left hanging.
    Timer { id: settle; interval: 9000; onTriggered: root.put() }
    FileView {
        path: Quickshell.env("HOME") + "/.local/state/animates/desktop-shake.json"
        preload: true
        watchChanges: true
        printErrors: false
        onFileChanged: reload()
        onLoaded: root.take(text())
    }
}
