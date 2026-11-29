import cytoscape from 'cytoscape';
import fcose from 'cytoscape-fcose';

cytoscape.use(fcose);

export interface LNode { id: string; name: string; x: number; y: number; tag?: string; pinned?: boolean }
export interface LEdge { id: string; from: string; to: string }

// Box sizes as drawn on the map (font 13px, 9px padding, 28px high).
const textW = (name: string) => Math.max(40, name.length * 8.6);
const boxW = (name: string) => textW(name) + 26 + 22; // the frame on the map (text + 13px each side), with room for a star
const BOX_H = 34;
const GAP = 36;        // minimum free space between two POIs
const EDGE_LEN = 200;  // ideal centre-to-centre length of a causeway: room for the arrow and the +/− badge
const MIN_FREE = 70;   // a causeway needs at least this much visible line between its two POIs

type Pt = { x: number; y: number };
type Box = { id: string; x: number; y: number; w: number; h: number; fixed: boolean };
const boxOf = (n: LNode, fixed = false): Box => ({ id: n.id, x: n.x, y: n.y, w: boxW(n.name), h: BOX_H, fixed: fixed || !!n.pinned });

// ---------- geometry ----------
const overlap = (a: Box, b: Box) => {
  const ox = (a.w + b.w) / 2 + GAP - Math.abs(a.x - b.x);
  const oy = (a.h + b.h) / 2 + GAP - Math.abs(a.y - b.y);
  return ox > 0 && oy > 0 ? { ox, oy } : null;
};
const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
function segsCross(p1: Pt, p2: Pt, p3: Pt, p4: Pt) {
  const d1 = cross(p3, p4, p1), d2 = cross(p3, p4, p2), d3 = cross(p1, p2, p3), d4 = cross(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
/** Does the segment p→q pass through box b (grown by pad)? */
function segHitsBox(p: Pt, q: Pt, b: Box, pad = 10) {
  const x1 = b.x - b.w / 2 - pad, x2 = b.x + b.w / 2 + pad, y1 = b.y - b.h / 2 - pad, y2 = b.y + b.h / 2 + pad;
  let t0 = 0, t1 = 1;
  const dx = q.x - p.x, dy = q.y - p.y;
  for (const [pp, qq] of [[-dx, p.x - x1], [dx, x2 - p.x], [-dy, p.y - y1], [dy, y2 - p.y]] as const) {
    if (pp === 0) { if (qq < 0) return false; continue; }
    const r = qq / pp;
    if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}
/** Visible line between two boxes along the centre line. */
function freeLength(a: Box, b: Box) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
  const exit = (bx: Box) => Math.min(Math.abs(dx) > 0 ? (bx.w / 2) / (Math.abs(dx) / d) : Infinity, Math.abs(dy) > 0 ? (bx.h / 2) / (Math.abs(dy) / d) : Infinity);
  return d - exit(a) - exit(b);
}

/** Lower is better: crossings, lines through POIs, too-short lines, overlaps. */
function score(boxes: Map<string, Box>, edges: LEdge[]) {
  let s = 0;
  const es = edges.filter((e) => boxes.has(e.from) && boxes.has(e.to));
  for (let i = 0; i < es.length; i++) {
    const a = boxes.get(es[i].from)!, b = boxes.get(es[i].to)!;
    for (const o of boxes.values()) if (o.id !== a.id && o.id !== b.id && segHitsBox(a, b, o)) s += 60;
    const free = freeLength(a, b);
    if (free < MIN_FREE) s += (MIN_FREE - free) * 0.6;
    for (let j = i + 1; j < es.length; j++) {
      const c = boxes.get(es[j].from)!, d = boxes.get(es[j].to)!;
      if ([a.id, b.id].some((id) => id === c.id || id === d.id)) continue;
      if (segsCross(a, b, c, d)) s += 12;
    }
  }
  const bs = [...boxes.values()];
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) if (overlap(bs[i], bs[j])) s += 80;
  return s;
}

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
      const alongX = o.ox < o.oy * 2.5;
      const dir = Math.sign((alongX ? a.x - b.x : a.y - b.y) || (a.id < b.id ? 1 : -1));
      const d = (alongX ? o.ox : o.oy) + 1;
      const share = a.fixed || b.fixed ? 1 : 0.5;
      if (!a.fixed) { if (alongX) a.x += dir * d * share; else a.y += dir * d * share; }
      if (!b.fixed) { if (alongX) b.x -= dir * d * share; else b.y -= dir * d * share; }
    }
    if (!moved) break;
  }
}

// ---------- fCoSE ----------
function headless(nodes: LNode[], edges: LEdge[]) {
  return cytoscape({
    headless: true,
    styleEnabled: true,
    elements: [
      ...nodes.map((n) => ({ data: { id: n.id, w: boxW(n.name) + GAP, h: BOX_H + GAP }, position: { x: n.x, y: n.y } })),
      ...edges.filter((e) => nodes.some((n) => n.id === e.from) && nodes.some((n) => n.id === e.to) && e.from !== e.to)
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
      nodeRepulsion: 90000, idealEdgeLength: EDGE_LEN, edgeElasticity: 0.45, gravity: 0.15, gravityRange: 3.8,
      nodeSeparation: 140, numIter: 5000, tile: true, tilingPaddingVertical: 60, tilingPaddingHorizontal: 60, ...opts,
    } as cytoscape.LayoutOptions);
    l.one('layoutstop', () => resolve());
    l.run();
  });
}

/**
 * Place one new POI without moving the others (spec 8.2).
 * Candidates around its linked POIs (else its tag group, else the map's centre) are scored:
 * no overlap, no line through another POI, no crossings, a line long enough for its badge.
 */
export async function placeNewPoi(nodes: LNode[], edges: LEdge[], fresh: { id: string; name: string; tag?: string }, linkedTo: string[] = []): Promise<Pt> {
  if (nodes.length === 0) return { x: 0, y: 0 };
  const mean = (ns: LNode[]) => ({ x: ns.reduce((s, n) => s + n.x, 0) / ns.length, y: ns.reduce((s, n) => s + n.y, 0) / ns.length });
  const linked = nodes.filter((n) => linkedTo.includes(n.id));
  const sameTag = fresh.tag ? nodes.filter((n) => n.tag === fresh.tag) : [];
  const base = linked.length ? mean(linked) : sameTag.length ? mean(sameTag) : mean(nodes);
  const fixed = new Map(nodes.map((n) => [n.id, boxOf(n, true)]));
  const newEdges = linked.map((n, i) => ({ id: `new${i}`, from: n.id, to: fresh.id }));
  const relevant = edges.concat(newEdges);
  const w = boxW(fresh.name);

  const cands: Pt[] = [];
  // fCoSE's suggestion, with the others pinned
  try {
    const cy = headless([...nodes, { ...fresh, x: base.x + 40, y: base.y + 30 }], relevant);
    await run(cy, { tile: false, fixedNodeConstraint: nodes.map((n) => ({ nodeId: n.id, position: { x: n.x, y: n.y } })) });
    const q = cy.getElementById(fresh.id).position();
    if (Number.isFinite(q.x) && Number.isFinite(q.y)) cands.push({ x: q.x, y: q.y });
    cy.destroy();
  } catch { /* candidates below still work */ }
  // rings around the base point
  for (let r = linked.length ? EDGE_LEN * 0.8 : 120; r <= EDGE_LEN * 4; r += 40) {
    for (let k = 0; k < 24; k++) {
      const a = (Math.PI * 2 * k) / 24 + r / 97;
      cands.push({ x: base.x + Math.cos(a) * r * 1.3, y: base.y + Math.sin(a) * r });
    }
  }
  let best = cands[0] || base, bestS = Infinity;
  for (const c of cands) {
    const boxes = new Map(fixed);
    const fb: Box = { id: fresh.id, x: c.x, y: c.y, w, h: BOX_H, fixed: false };
    if ([...fixed.values()].some((o) => overlap(fb, o))) continue;
    boxes.set(fresh.id, fb);
    // score only what the new POI changes, plus a pull towards its linked POIs and the map
    let s = score(boxes, relevant) - score(fixed, edges);
    for (const n of linked) s += Math.abs(Math.hypot(n.x - c.x, n.y - c.y) - EDGE_LEN) * 0.08;
    if (!linked.length) s += Math.hypot(base.x - c.x, base.y - c.y) * 0.03;
    if (s < bestS) { bestS = s; best = c; }
  }
  return { x: Math.round(best.x), y: Math.round(best.y) };
}

/** Turn and mirror a layout so it sits as close as possible to where the POIs were: less jumping. */
function alignTo(boxes: Box[], prev: Map<string, Pt>) {
  const ids = boxes.filter((b) => prev.has(b.id));
  if (ids.length < 2) return;
  const cx = (arr: Pt[]) => ({ x: arr.reduce((s, q) => s + q.x, 0) / arr.length, y: arr.reduce((s, q) => s + q.y, 0) / arr.length });
  const cNew = cx(ids), cOld = cx(ids.map((b) => prev.get(b.id)!));
  let best = { cost: Infinity, ang: 0, flip: 1 };
  for (const flip of [1, -1]) for (let k = 0; k < 24; k++) {
    const ang = (Math.PI * 2 * k) / 24, co = Math.cos(ang), si = Math.sin(ang);
    let cost = 0;
    for (const b of ids) {
      const dx = (b.x - cNew.x) * flip, dy = b.y - cNew.y;
      const o = prev.get(b.id)!;
      cost += Math.hypot(cOld.x + dx * co - dy * si - o.x, cOld.y + dx * si + dy * co - o.y);
    }
    if (cost < best.cost) best = { cost, ang, flip };
  }
  const co = Math.cos(best.ang), si = Math.sin(best.ang);
  for (const b of boxes) {
    const dx = (b.x - cNew.x) * best.flip, dy = b.y - cNew.y;
    b.x = cOld.x + dx * co - dy * si; b.y = cOld.y + dx * si + dy * co;
  }
}

async function arrange(nodes: LNode[], edges: LEdge[], randomTries: number, fromCurrent: boolean): Promise<Record<string, Pt>> {
  const prev = new Map(nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
  const tries: Box[][] = [];
  const attempt = async (randomize: boolean) => {
    try {
      const cy = headless(nodes, edges);
      const pins = nodes.filter((n) => n.pinned).map((n) => ({ nodeId: n.id, position: { x: n.x, y: n.y } }));
      await run(cy, { randomize, ...(randomize ? {} : { tile: false }), ...(pins.length ? { fixedNodeConstraint: pins, tile: false } : {}) });
      const boxes = nodes.map((n) => { const q = cy.getElementById(n.id).position(); return { ...boxOf(n), x: q.x, y: q.y }; });
      cy.destroy();
      separate(boxes);
      if (randomize && !nodes.some((n) => n.pinned)) { alignTo(boxes, prev); separate(boxes); }
      tries.push(boxes);
    } catch { /* skip this try */ }
  };
  if (fromCurrent) await attempt(false);
  for (let t = 0; t < randomTries; t++) await attempt(true);
  if (!tries.length) { const boxes = nodes.map((n) => boxOf(n)); separate(boxes); tries.push(boxes); }
  // cleanest wins; among equally clean ones, the one that moves POIs the least
  const cost = (bs: Box[]) => score(new Map(bs.map((b) => [b.id, b])), edges) * 100
    + bs.reduce((s, b) => s + Math.hypot(b.x - prev.get(b.id)!.x, b.y - prev.get(b.id)!.y), 0) / Math.max(1, bs.length) * 0.05;
  const best = tries.reduce((a, b) => (cost(b) < cost(a) ? b : a));
  const out: Record<string, Pt> = {};
  best.forEach((b) => { out[b.id] = { x: Math.round(b.x), y: Math.round(b.y) }; });
  return out;
}

/** "סידור המפה": a full re-arrange (one undo). The cleanest of several fCoSE runs wins. */
export function relayout(nodes: LNode[], edges: LEdge[]) { return arrange(nodes, edges, 8, true); }

/** Is the map messy enough to tidy at the end of a turn? (a crossing, a line under a POI, an overlap) */
export function needsTidy(nodes: LNode[], edges: LEdge[]) { return nodes.length >= 3 && layoutScore(nodes, edges) >= 12; }

/** End-of-turn tidy: same as "סידור המפה", but prefers the layout that moves POIs the least. */
export function tidy(nodes: LNode[], edges: LEdge[]) { return arrange(nodes, edges, 6, true); }

/** For tests and checks: how clean a layout is (0 = no crossings, no lines through POIs, no overlaps). */
export function layoutScore(nodes: LNode[], edges: LEdge[]) {
  return score(new Map(nodes.map((n) => [n.id, boxOf(n)])), edges);
}
