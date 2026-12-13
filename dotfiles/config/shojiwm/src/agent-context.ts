import { COMPOSITOR, read } from "shoji_wm";
import type { PointerMoveEvent } from "shoji_wm";
import type { ManagedWindowRect, WaylandWindow } from "shoji_wm/types";
import { WINDOW_STATE_RECT, WINDOW_STATE_WORKSPACE_OFFSET_Y, type HybridWindowManager } from "./window-manager";
import { outputSnapshot } from "./output-snapshot";

export function registerAgentContext(
  wm: HybridWindowManager,
  naturalRect: (window: WaylandWindow) => ManagedWindowRect,
  configHome: string,
): void {
  let pointer: PointerMoveEvent | undefined;
  // Native mouse shortcuts refresh this synchronous snapshot before invoking the binding.
  COMPOSITOR.event.onPointerMove(event => { pointer = event; });
  COMPOSITOR.key.bind("agent-context-menu", "MouseForward", () => {
    const event = pointer;
    const windowId = event?.target.kind === "window" ? event.target.windowId : undefined;
    const window = windowId && wm.listWindows().find(item => item.id === windowId);
    const output = event?.outputName && outputSnapshot()[event.outputName];
    if (!event || !output) return;
    const target = {
      version: 1, title: window ? window.title() : "Рабочий стол", output: event.outputName,
      menu: { x: event.position.x - output.position.x, y: event.position.y - output.position.y },
    };
    if (window) {
      const root = window.state[WINDOW_STATE_RECT]();
      const natural = naturalRect(window);
      const width = read(root.width), height = read(root.height);
      if (width > 0 && height > 0 && read(natural.width) > 0 && read(natural.height) > 0) {
        const x = (event.position.x - read(root.x)) * read(natural.width) / width
          - (window.position.x - read(natural.x));
        const y = (event.position.y - read(root.y) - window.state[WINDOW_STATE_WORKSPACE_OFFSET_Y]())
          * read(natural.height) / height - (window.position.y - read(natural.y));
        if (x >= 0 && y >= 0 && x < window.position.width && y < window.position.height) {
          Object.assign(target, { windowId: window.id, appId: window.appId() ?? "",
            client: { width: window.position.width, height: window.position.height }, point: { x, y } });
        }
      }
    }
    COMPOSITOR.process.spawn({ command: ["quickshell", "ipc", "--path", `${configHome}/shoji-shell`,
      "call", "agent-context", "prepare", JSON.stringify(target)] });
  });
}
