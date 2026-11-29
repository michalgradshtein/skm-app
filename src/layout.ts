import cytoscape from 'cytoscape';
import fcose from 'cytoscape-fcose';

cytoscape.use(fcose);

export interface LNode { id: string; name: string; x: number; y: number; tag?: string }
export interface LEdge { id: string; from: string; to: string }

const nodeW = (name: string) => Math.max(60, name.length * 7.5 + 22);

function headless(nodes: LNode[], edges: LEdge[]) {
  return cytoscape({
    headless: true,
    styleEnabled: true,
    elements: [
      ...nodes.map((n) => ({ data: { id: n.id }, position: { x: n.x, y: n.y } })),
      ...edges.filter((e) => nodes.some((n) => n.id === e.from) && nodes.some((n) => n.id === e.to))
        .map((e) => ({ data: { id: e.id, source: e.from, target: e.to } })),
    ],
    style: [{ selector: 'node', style: { width: 80, height: 28 } }],
  });
}

function run(cy: cytoscape.Core, opts: Record<string, unknown>): Promise<void> {
  return new Promise((resolve) => {
    const l = cy.layout({
      name: 'fcose', quality: 'proof', randomize: false, animate: false, fit: false,
      nodeRepulsion: 6000, idealEdgeLength: 90, nodeSeparation: 90, ...opts,
    } as cytoscape.LayoutOptions);
    l.one('layoutstop', () => resolve());
    l.run();
  });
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
  const jitter = () => (Math.random() - 0.5) * 60;
  const start = { x: base.x + jitter(), y: base.y + jitter() };
  const cy = headless([...nodes, { ...fresh, x: start.x, y: start.y }], edges);
  cy.nodes().forEach((n) => { n.style('width', nodeW((nodes.find((x) => x.id === n.id())?.name) || fresh.name)); });
  await run(cy, { fixedNodeConstraint: nodes.map((n) => ({ nodeId: n.id, position: { x: n.x, y: n.y } })) });
  const p = cy.getElementById(fresh.id).position();
  cy.destroy();
  return { x: Math.round(p.x), y: Math.round(p.y) };
}

/** "סידור המפה": re-run the layout for the whole map from current positions. */
export async function relayout(nodes: LNode[], edges: LEdge[]): Promise<Record<string, { x: number; y: number }>> {
  const cy = headless(nodes, edges);
  cy.nodes().forEach((n) => { n.style('width', nodeW(nodes.find((x) => x.id === n.id())?.name || '')); });
  await run(cy, {});
  const out: Record<string, { x: number; y: number }> = {};
  cy.nodes().forEach((n) => { const p = n.position(); out[n.id()] = { x: Math.round(p.x), y: Math.round(p.y) }; });
  cy.destroy();
  return out;
}
