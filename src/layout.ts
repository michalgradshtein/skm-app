import cytoscape from 'cytoscape';
import fcose from 'cytoscape-fcose';

cytoscape.use(fcose);

export interface LNode { id: string; name: string; x: number; y: number; tag?: string }
export interface LEdge { id: string; from: string; to: string }

// Box sizes as drawn on the map (font 13px, 9px padding, 28px high), plus breathing room.
const textW = (name: string) => Math.max(40, name.length * 7.4);
const boxW = (name: string) => textW(name) + 18;
const BOX_H = 30;
const GAP = 28; // minimum free space between two POIs

function headless(nodes: LNode[], edges: LEdge[]) {
  return cytoscape({
    headless: true,
    styleEnabled: true,
    elements: [
      ...nodes.map((n) => ({ data: { id: n.id, w: boxW(n.name) + GAP, h: BOX_H + GAP }, position: { x: n.x, y: n.y } })),
      ...edges.filter((e) => nodes.some((n) => n.id === e.from) && nodes.some((n) => n.id === e.to))
        .map((e) => ({ data: { id: e.id, source: e.from, target: e.to } })),
    ],
    style: [{ selector: 'node', style: { width: 'data(w)', height: 'data(h)' } }],
  });
}

function run(cy: cytoscape.Core, opts: Record<string, unknown>): Promise<void> {
  return new Promise((resolve) => {
    const l = cy.layout({
      name: 'fcose', quality: 'proof', randomize: false, animate: false, fit: false,
      nodeDimensionsIncludeLabels: false, uniformNodeDimensions: false,
      nodeRepulsion: 60000, idealEdgeLength: 140, edgeElasticity: 0.45, gravity: 0.2, gravityRange: 3.8,
      nodeSeparation: 120, numIter: 4000, tile: false, ...opts,
    } as cytoscape.LayoutOptions);
    l.one('layoutstop', () => resolve());
    l.run();
  });
}

type Box = { id: string; x: number; y: number; w: number; h: number; fixed: boolean };
const boxOf = (n: LNode, fixed: boolean): Box => ({ id: n.id, x: n.x, y: n.y, w: boxW(n.name), h: BOX_H, fixed });
const overlap = (a: Box, b: Box) => {
  const ox = (a.w + b.w) / 2 + GAP - Math.abs(a.x - b.x);
  const oy = (a.h + b.h) / 2 + GAP - Math.abs(a.y - b.y);
  return ox > 0 && oy > 0 ? { ox, oy } : null;
};

/** Push apart any POIs whose boxes overlap, moving only the ones not fixed. Deterministic. */
function separate(boxes: Box[]) {
  for (let iter = 0; iter < 400; iter++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.fixed && b.fixed) continue;
      const o = overlap(a, b);
      if (!o) continue;
      moved = true;
      // push along the axis that needs the smaller move; tie-break by id so every screen agrees
      const alongX = o.ox < o.oy * 2.5;
      const sign = (alongX ? a.x - b.x : a.y - b.y) || (a.id < b.id ? 1 : -1);
      const d = (alongX ? o.ox : o.oy) + 1;
      const share = a.fixed || b.fixed ? 1 : 0.5;
      const dir = Math.sign(sign);
      if (!a.fixed) { if (alongX) a.x += dir * d * share; else a.y += dir * d * share; }
      if (!b.fixed) { if (alongX) b.x -= dir * d * share; else b.y -= dir * d * share; }
    }
    if (!moved) break;
  }
}

/** Nearest free spot to p for a new box, searching outward in rings. */
function freeSpot(fresh: Box, others: Box[]): { x: number; y: number } {
  const ok = (x: number, y: number) => others.every((o) => !overlap({ ...fresh, x, y }, o));
  if (ok(fresh.x, fresh.y)) return { x: fresh.x, y: fresh.y };
  for (let r = 30; r < 2000; r += 30) {
    for (let k = 0; k < 16; k++) {
      const a = (Math.PI * 2 * k) / 16;
      const x = fresh.x + Math.cos(a) * r * 1.6, y = fresh.y + Math.sin(a) * r;
      if (ok(x, y)) return { x, y };
    }
  }
  return { x: fresh.x, y: fresh.y };
}

/**
 * Place one new POI without moving the others (spec 8.2): start near its linked POIs,
 * else near POIs sharing its first tag, else the centre; existing POIs are fixed.
 */
export async function placeNewPoi(nodes: LNode[], edges: LEdge[], fresh: { id: string; name: string; tag?: string }, linkedTo: string[] = []): Promise<{ x: number; y: number }> {
  if (nodes.length === 0) return { x: 0, y: 0 };
  const mean = (ns: LNode[]) => ({ x: ns.reduce((s, n) => s + n.x, 0) / ns.length, y: ns.reduce((s, n) => s + n.y, 0) / ns.length });
  const linked = nodes.filter((n) => linkedTo.includes(n.id));
  const sameTag = fresh.tag ? nodes.filter((n) => n.tag === fresh.tag) : [];
  const base = linked.length ? mean(linked) : sameTag.length ? mean(sameTag) : mean(nodes);
  const jitter = () => (Math.random() - 0.5) * 80;
  let p = { x: base.x + jitter(), y: base.y + jitter() };
  try {
    const cy = headless([...nodes, { ...fresh, x: p.x, y: p.y }], edges);
    await run(cy, { fixedNodeConstraint: nodes.map((n) => ({ nodeId: n.id, position: { x: n.x, y: n.y } })) });
    const q = cy.getElementById(fresh.id).position();
    if (Number.isFinite(q.x) && Number.isFinite(q.y)) p = { x: q.x, y: q.y };
    cy.destroy();
  } catch { /* fall back to the start spot */ }
  const spot = freeSpot({ id: fresh.id, x: p.x, y: p.y, w: boxW(fresh.name), h: BOX_H, fixed: false }, nodes.map((n) => boxOf(n, true)));
  return { x: Math.round(spot.x), y: Math.round(spot.y) };
}

/** "סידור המפה": re-run the layout for the whole map (one undo), then remove any overlap. */
export async function relayout(nodes: LNode[], edges: LEdge[]): Promise<Record<string, { x: number; y: number }>> {
  const start = nodes;
  let pos: Record<string, { x: number; y: number }> = {};
  try {
    // a full re-arrange: fCoSE's spectral start finds the network's shape; the player can undo
    const cy = headless(start, edges);
    await run(cy, { randomize: true });
    cy.nodes().forEach((n) => { const q = n.position(); pos[n.id()] = { x: q.x, y: q.y }; });
    cy.destroy();
  } catch { pos = Object.fromEntries(start.map((n) => [n.id, { x: n.x, y: n.y }])); }
  const boxes = nodes.map((n) => ({ ...boxOf(n, false), x: pos[n.id]?.x ?? n.x, y: pos[n.id]?.y ?? n.y }));
  separate(boxes);
  const out: Record<string, { x: number; y: number }> = {};
  boxes.forEach((b) => { out[b.id] = { x: Math.round(b.x), y: Math.round(b.y) }; });
  return out;
}
