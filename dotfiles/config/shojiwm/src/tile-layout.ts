export type TileLayout = string | {
  axis: "x" | "y";
  ratio: number;
  first: TileLayout;
  second: TileLayout;
};

export interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function mapTiles(layout: TileLayout, replace: (id: string) => TileLayout): TileLayout {
  return typeof layout === "string" ? replace(layout) : {
    ...layout,
    first: mapTiles(layout.first, replace),
    second: mapTiles(layout.second, replace),
  };
}

export function retainTiles(layout: TileLayout | null, ids: ReadonlySet<string>): TileLayout | null {
  if (layout === null || typeof layout === "string") {
    return layout !== null && ids.has(layout) ? layout : null;
  }
  const first = retainTiles(layout.first, ids);
  const second = retainTiles(layout.second, ids);
  return first === null ? second : second === null ? first : { ...layout, first, second };
}

export function splitTile(
  layout: TileLayout, target: string, id: string, axis: "x" | "y", before: boolean,
): TileLayout {
  return mapTiles(layout, (current) => current === target
    ? { axis, ratio: 0.5, first: before ? id : current, second: before ? current : id }
    : current);
}

function tileChildren(layout: Exclude<TileLayout, string>, rect: TileRect, gap: number): [TileRect, TileRect] {
  const size = layout.axis === "x" ? "width" : "height";
  const available = Math.max(0, rect[size] - gap);
  const firstSize = available * layout.ratio;
  return [
    { ...rect, [size]: firstSize },
    { ...rect, [layout.axis]: rect[layout.axis] + firstSize + gap, [size]: available - firstSize },
  ];
}

export function tileRects(layout: TileLayout | null, rect: TileRect, gap: number): Map<string, TileRect> {
  const result = new Map<string, TileRect>();
  const visit = (node: TileLayout, area: TileRect) => {
    if (typeof node === "string") {
      result.set(node, area);
      return;
    }
    const [first, second] = tileChildren(node, area, gap);
    visit(node.first, first);
    visit(node.second, second);
  };
  if (layout !== null) visit(layout, rect);
  return result;
}

// Build the existing grid once so the first drag preserves the other cells.
export function layoutFromGrid(ids: string[], rects: ReadonlyMap<string, TileRect>): TileLayout | null {
  if (ids.length === 0) return null;
  if (ids.length === 1) return ids[0];
  const first = rects.get(ids[0])!;
  const nextRow = ids.findIndex((id) => rects.get(id)!.y !== first.y);
  const boundary = nextRow > 0 ? nextRow : 1;
  const axis = nextRow > 0 ? "y" : "x";
  const size = axis === "x" ? "width" : "height";
  const start = first[axis];
  const end = Math.max(...ids.map((id) => rects.get(id)![axis] + rects.get(id)![size]));
  const firstEnd = Math.max(...ids.slice(0, boundary).map((id) => rects.get(id)![axis] + rects.get(id)![size]));
  const secondStart = rects.get(ids[boundary])![axis];
  return {
    axis,
    ratio: (firstEnd - start) / (firstEnd - start + end - secondStart),
    first: layoutFromGrid(ids.slice(0, boundary), rects)!,
    second: layoutFromGrid(ids.slice(boundary), rects)!,
  };
}

export function resizeTileLayout(
  layout: TileLayout, id: string, rect: TileRect, gap: number,
  axis: "x" | "y", negativeEdge: boolean, position: number,
  leafLimits: (id: string, axis: "x" | "y") => { min: number; max: number },
): TileLayout {
  if (!Number.isFinite(position)) return layout;
  const contains = (node: TileLayout): boolean => typeof node === "string"
    ? node === id : contains(node.first) || contains(node.second);
  const limits = (node: TileLayout): { min: number; max: number } => {
    if (typeof node === "string") return leafLimits(node, axis);
    const a = limits(node.first), b = limits(node.second);
    return node.axis === axis
      ? {
          min: Math.max(a.min / node.ratio, b.min / (1 - node.ratio)) + gap,
          max: Math.min(a.max / node.ratio, b.max / (1 - node.ratio)) + gap,
        }
      : { min: Math.max(a.min, b.min), max: Math.min(a.max, b.max) };
  };
  const visit = (node: TileLayout, area: TileRect): { node: TileLayout; resized: boolean } => {
    if (typeof node === "string") return { node, resized: false };
    const inFirst = contains(node.first);
    const [firstRect, secondRect] = tileChildren(node, area, gap);
    const child = visit(inFirst ? node.first : node.second, inFirst ? firstRect : secondRect);
    if (child.resized) return {
      node: { ...node, [inFirst ? "first" : "second"]: child.node }, resized: true,
    };
    if (node.axis !== axis || inFirst === negativeEdge) return { node, resized: false };
    const available = area[axis === "x" ? "width" : "height"] - gap;
    const a = limits(node.first), b = limits(node.second);
    const min = Math.max(a.min, available - b.max);
    const max = Math.min(a.max, available - b.min);
    if (available <= 0 || min > max) return { node, resized: true };
    const size = Math.min(max, Math.max(min, position - area[axis]));
    return { node: { ...node, ratio: size / available }, resized: true };
  };
  return contains(layout) ? visit(layout, rect).node : layout;
}
