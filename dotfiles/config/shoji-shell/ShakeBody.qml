import QtQuick

// One piece of the desktop that feels Ani's knocks (see KnockShake). It draws nothing: the piece
// binds a Translate to `offset` and a Rotation to `angle`, so layout, input regions and the piece's
// own press feedback stay as they are.
//
// A knock: a hop that falls back with a bounce, a wobble that dies out, and a small lean that stays
// and adds up. After a few knocks a piece that `canFall` may come off: it swings and drops out of
// its bar. When she leaves, every piece returns to its place.
Item {
    id: body
    visible: false
    width: 0; height: 0
    property real heft: 1            // how much it moves
    property bool down: false        // hops downwards: the dock stands on the bottom edge of the screen
    property bool turns: true        // wide pieces at the edge of their window only hop
    property bool canFall: false
    property real fallDistance: 70
    // The piece itself and where its window stands on the screen: a piece that comes off is
    // photographed and falls in the layer over the whole screen, from exactly where it was.
    property Item target: null
    property real originX: 0
    property real originY: 0
    property int piece: -1
    property var shot: null          // keeps the photograph alive while its picture is shown
    property real maxLean: 2.5
    readonly property real offset: lift + drop
    readonly property real angle: turns ? lean + kick + hang : 0
    property real lift: 0
    property real kick: 0
    property real lean: 0
    property real drop: 0
    property real hang: 0
    property bool fallen: false

    Behavior on lean { NumberAnimation { duration: 260; easing.type: Easing.OutCubic } }
    SequentialAnimation {
        id: hop
        NumberAnimation { id: rise; target: body; property: "lift"; duration: 70; easing.type: Easing.OutQuad }
        NumberAnimation { target: body; property: "lift"; to: 0; duration: 420; easing.type: Easing.OutBounce }
    }
    SpringAnimation { id: wobble; target: body; property: "kick"; to: 0; spring: 5.5; damping: 0.09; epsilon: 0.02 }
    ParallelAnimation {
        id: fall
        NumberAnimation { target: body; property: "drop"; to: body.fallDistance; duration: 520; easing.type: Easing.InQuad }
        NumberAnimation { id: swing; target: body; property: "hang"; duration: 520; easing.type: Easing.InQuad }
    }
    SequentialAnimation {
        id: back
        PauseAnimation { id: wait }
        ParallelAnimation {
            NumberAnimation { target: body; property: "drop"; to: 0; duration: 520; easing.type: Easing.OutBack }
            NumberAnimation { target: body; property: "hang"; to: 0; duration: 520; easing.type: Easing.OutBack }
            NumberAnimation { target: body; property: "lift"; to: 0; duration: 300; easing.type: Easing.OutCubic }
            NumberAnimation { target: body; property: "kick"; to: 0; duration: 300; easing.type: Easing.OutCubic }
        }
    }
    Connections {
        target: KnockShake
        function onKnocked(strength: real): void {
            back.stop();
            if (body.fallen) return;
            if (body.canFall && KnockShake.knocks >= 3 && KnockShake.fallen < KnockShake.mostFallen
                    && Math.random() < 0.08 * strength + 0.015 * KnockShake.knocks) {
                body.fallen = true;
                KnockShake.fallen += 1;
                hop.stop();
                wobble.stop();
                if (body.target) {
                    const at = body.target.mapToItem(null, 0, 0);
                    const turned = body.angle, lifted = body.offset;
                    // A piece of a hidden window (the dock tucked away) cannot be photographed: it stays put.
                    const taken = body.target.grabToImage(result => {
                        if (!body.fallen || body.piece >= 0) return;
                        body.shot = result;
                        body.piece = KnockShake.drop(result.url.toString(), body.originX + at.x, body.originY + at.y + lifted,
                            body.target.width, body.target.height, turned);
                        body.drop = 10000;   // out of its window: the one that is seen now is the falling picture
                    });
                    if (!taken) { body.fallen = false; KnockShake.fallen -= 1; }
                    return;
                }
                swing.to = (Math.random() < 0.5 ? -1 : 1) * (14 + Math.random() * 16);
                fall.restart();
                return;
            }
            const height = (3 + Math.random() * 6) * strength * body.heft;
            rise.to = body.down ? height : -height;
            hop.restart();
            wobble.stop();
            body.kick = (Math.random() * 2 - 1) * 2.6 * strength * body.heft;
            wobble.restart();
            body.lean = Math.max(-body.maxLean, Math.min(body.maxLean,
                body.lean + (Math.random() * 2 - 1) * 1.1 * strength * body.heft));
        }
        function onRestored(): void {
            hop.stop();
            wobble.stop();
            fall.stop();
            body.lean = 0;
            body.fallen = false;
            if (body.piece >= 0) return;     // its picture is flying home; onReturned puts the piece back
            wait.duration = Math.random() * 260;
            back.restart();
        }
        function onReturned(pid: int): void {
            if (pid !== body.piece) return;
            body.piece = -1;
            body.shot = null;
            body.lift = 0;
            body.kick = 0;
            body.hang = 0;
            body.drop = 0;
        }
    }
}
