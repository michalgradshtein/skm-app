import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import cytoscape from 'cytoscape';

// Map styles: spec section 8.1, tokens section 3.
const T = {
  ink: '#1D3E45', text2: '#4E5A57', surface: '#FFFFFF', plus: '#2E6A4A', minus: '#C2614A',
  plusTint: '#DCEBE1', minusTint: '#F6DDD5', loop: '#2C5D85', fadedText: '#66706E', fadedLine: '#838C89', action: '#34646D',
};
const STAR = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6-4.9-4.6 6.6-.8z" fill="#CAA16C" stroke="#1D3E45" stroke-width="1.4" stroke-linejoin="round"/></svg>');

export interface CanvasPoi { id: string; name: string; x: number; y: number; dir: 'up' | 'down' | 'depends' | null }
export interface CanvasEdge { id: string; from: string; to: string; sign: '+' | '-'; status: string; thick: boolean }

export interface MapCanvasHandle { zoomIn(): void; zoomOut(): void; fit(): void; focusOn(ids: string[]): void }

interface Props {
  pois: CanvasPoi[];
  edges: CanvasEdge[];
  starred: Set<string>;
  selectedPoi: string | null;
  loop: { nodes: string[]; edges: string[] } | null;
  proposedEdge: string | null;
  canDrag: boolean;
  faded?: boolean;
  /** POIs to ring in teal (the report's leverage points) */
  marked?: Set<string>;
  /** POIs with a new name waiting for the group's vote */
  pending?: Set<string>;
  /** elements to keep in full colour while everything else fades (the report's FOG view) */
  focus?: { nodes: string[]; edges: string[] } | null;
  onSelectPoi(id: string | null): void;
  onSelectEdge(id: string): void;
  onDragEnd(id: string, x: number, y: number): void;
}

// The frame fits the name: measure it in the map's own font, plus 12px of space on each side.
let measureCtx: CanvasRenderingContext2D | null = null;
export function boxWidth(name: string) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return Math.max(60, name.length * 7.4 + 24);
  measureCtx.font = '600 15px Assistant, Arial, sans-serif';
  return Math.max(60, Math.ceil(measureCtx.measureText(name).width) + 26);
}

/** w = frame width; ws = width with a star inside; sx = where the star sits (right end, before the name) */
function sizes(name: string) { const w = boxWidth(name); return { w, ws: w + 22, sx: w + 22 - 30 }; }
/** Fit the frame to the label as the map engine itself measures it (it can differ from our canvas measure while the web font settles). */
function fitFrame(n: cytoscape.NodeSingular) {
  const lw = n.boundingBox({ includeLabels: true, includeNodes: false, includeOverlays: false }).w;
  const w = Math.max(boxWidth(n.data('name')), Math.ceil(lw) + 24);
  if (w !== n.data('w')) n.data({ w, ws: w + 22, sx: w + 22 - 30 });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const style: any[] = [
  { selector: 'node', style: {
    shape: 'round-rectangle', 'corner-radius': 17, width: 'data(w)', height: 34, 'text-max-width': '1000px',
    label: 'data(name)', 'font-family': 'Assistant, Arial, sans-serif', 'font-size': 15, 'font-weight': 600, color: T.ink,
    'text-valign': 'center', 'text-halign': 'center', 'background-color': T.surface, 'border-width': 1, 'border-color': T.text2,
    'text-wrap': 'none', 'transition-property': 'opacity', 'transition-duration': 150,
  } },
  { selector: 'node[dir = "up"]', style: { 'background-color': T.plusTint, 'border-color': T.plus, 'border-width': 1.5 } },
  { selector: 'node[dir = "down"]', style: { 'background-color': T.minusTint, 'border-color': T.minus, 'border-width': 1.5 } },
  // the star sits inside the frame, before the name (right side in Hebrew), away from incoming arrows
  { selector: 'node.star', style: {
    width: 'data(ws)', 'background-image': STAR, 'background-width': 18, 'background-height': 18,
    'background-position-x': 'data(sx)', 'background-position-y': 8, 'text-margin-x': -11,
  } },
  { selector: 'node.selected', style: { 'background-color': T.ink, color: '#FFFFFF', 'border-color': T.ink } },
  { selector: 'edge', style: {
    'curve-style': 'bezier', 'control-point-step-size': 34, width: 2.5, 'line-color': T.plus, 'target-arrow-color': T.plus,
    'target-arrow-shape': 'triangle', 'arrow-scale': 1.6, label: 'data(badge)', 'font-size': 14, 'font-weight': 700,
    color: T.plus, 'text-background-color': '#FFFFFF', 'text-background-opacity': 1, 'text-background-shape': 'roundrectangle',
    'text-background-padding': '3px', 'text-border-width': 1.5, 'text-border-color': T.plus, 'text-border-opacity': 1,
  } },
  { selector: 'edge[sign = "-"]', style: {
    'line-color': T.minus, 'target-arrow-color': T.minus, color: '#FFFFFF', 'text-background-color': T.minus, 'text-border-color': T.minus,
  } },
  { selector: 'edge[?thick]', style: { width: 5, 'arrow-scale': 1.0 } },
  { selector: 'edge[status = "fog"]', style: { 'line-style': 'dashed', 'line-dash-pattern': [6, 4] } },
  // focus mode: a POI selected, or a proposal in focus
  { selector: '.faded', style: { opacity: 1 } },
  { selector: 'node.faded', style: {
    color: T.fadedText, 'border-color': T.fadedLine, 'border-width': 1, 'background-color': T.surface, 'background-image-opacity': 0.4,
  } },
  { selector: 'edge.faded', style: {
    'line-color': T.fadedLine, 'target-arrow-color': T.fadedLine, color: T.fadedText, 'text-background-color': '#FFFFFF', 'text-border-color': T.fadedLine,
  } },
  { selector: 'node.seethrough', style: { opacity: 0.35 } },
  { selector: 'edge.proposed', style: {
    'line-color': T.ink, 'target-arrow-color': T.ink, width: 5, 'arrow-scale': 1.0, 'z-index': 999, 'z-compound-depth': 'top',
    color: '#FFFFFF', 'text-background-color': T.action, 'text-border-color': T.action, 'font-size': 14,
  } },
  { selector: 'node.marked', style: { 'border-width': 3.5, 'border-color': T.action } },
  { selector: 'node.pending', style: { 'border-width': 3, 'border-style': 'dashed', 'border-color': '#57427F', 'background-color': '#F5F0FA' } },
  { selector: 'edge.focused', style: { width: 5, 'z-index': 99 } },
  { selector: '.inloop', style: { 'underlay-color': T.loop, 'underlay-opacity': 0.4, 'underlay-padding': 6 } },
  { selector: 'node.inloop', style: { 'underlay-opacity': 0.5, 'underlay-padding': 4, 'underlay-shape': 'round-rectangle' } },
];

export const MapCanvas = forwardRef<MapCanvasHandle, Props>(function MapCanvas(p, ref) {
  const box = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const props = useRef(p);
  props.current = p;
  const dragging = useRef<string | null>(null);

  useEffect(() => {
    const cy = cytoscape({
      container: box.current!, style, layout: { name: 'preset' }, minZoom: 0.25, maxZoom: 2.5, wheelSensitivity: 0.25,
      boxSelectionEnabled: false, autounselectify: true,
    });
    cyRef.current = cy;
    // the web font may arrive after the first drawing: re-measure the frames once it is ready
    // (ready can resolve before the font is even requested, so also listen for any font that finishes loading later)
    const remeasure = () => { if (cy.destroyed()) return; cy.nodes().forEach((n) => { n.data(sizes(n.data('name'))); }); cy.style().update(); cy.nodes().forEach(fitFrame); };
    document.fonts?.ready.then(remeasure);
    document.fonts?.addEventListener?.('loadingdone', remeasure);
    cy.on('tap', 'node', (e) => props.current.onSelectPoi(e.target.id()));
    cy.on('tap', 'edge', (e) => props.current.onSelectEdge(e.target.id()));
    cy.on('tap', (e) => { if (e.target === cy) props.current.onSelectPoi(null); });
    cy.on('grab', 'node', (e) => { dragging.current = e.target.id(); });
    cy.on('free', 'node', (e) => {
      const n = e.target; dragging.current = null;
      if (props.current.canDrag) props.current.onDragEnd(n.id(), Math.round(n.position('x')), Math.round(n.position('y')));
    });
    return () => { document.fonts?.removeEventListener?.('loadingdone', remeasure); cy.destroy(); };
  }, []);

  // sync elements with data
  useEffect(() => {
    const cy = cyRef.current!;
    const firstFill = cy.nodes().length === 0 && p.pois.length > 0;
    const moves: { n: cytoscape.NodeSingular; to: { x: number; y: number } }[] = [];
    cy.batch(() => {
      const ids = new Set(p.pois.map((x) => x.id));
      cy.nodes().forEach((n) => { if (!ids.has(n.id())) n.remove(); });
      for (const poi of p.pois) {
        const n = cy.getElementById(poi.id);
        if (n.empty()) cy.add({ group: 'nodes', data: { id: poi.id, name: poi.name, dir: poi.dir || '', ...sizes(poi.name) }, position: { x: poi.x, y: poi.y } });
        else {
          n.data({ name: poi.name, dir: poi.dir || '', ...sizes(poi.name) });
          if (dragging.current !== poi.id) moves.push({ n, to: { x: poi.x, y: poi.y } });
        }
      }
      const eids = new Set(p.edges.map((x) => x.id));
      cy.edges().forEach((e) => { if (!eids.has(e.id())) e.remove(); });
      for (const ed of p.edges) {
        if (!ids.has(ed.from) || !ids.has(ed.to)) continue;
        const badge = (ed.sign === '+' ? '+' : '−') + (ed.status === 'fog' ? ' ?' : '');
        const e = cy.getElementById(ed.id);
        const data = { sign: ed.sign, status: ed.status, thick: ed.thick, badge };
        if (e.empty()) cy.add({ group: 'edges', data: { id: ed.id, source: ed.from, target: ed.to, ...data } });
        else e.data(data);
      }
    });
    cy.nodes().forEach(fitFrame);
    // POIs that moved glide to their new place (about a second), so everyone can follow where each one went
    const calm = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    for (const { n, to } of moves) {
      const from = n.position();
      if (Math.hypot(from.x - to.x, from.y - to.y) < 3 || calm || firstFill) { n.stop(); n.position(to); }
      else { n.stop(); n.animate({ position: to }, { duration: 900, easing: 'ease-in-out-cubic' }); }
    }
    if (firstFill) cy.fit(undefined, 40);
  }, [p.pois, p.edges]);

  // classes: star, selection, ego network, loop, proposal
  useEffect(() => {
    const cy = cyRef.current!;
    cy.batch(() => {
      cy.elements().removeClass('star selected faded seethrough inloop proposed marked focused pending');
      cy.nodes().forEach((n) => { if (p.starred.has(n.id())) n.addClass('star'); if (p.marked?.has(n.id())) n.addClass('marked'); if (p.pending?.has(n.id())) n.addClass('pending'); });
      if (p.proposedEdge) {
        const e = cy.getElementById(p.proposedEdge);
        e.addClass('proposed');
        cy.nodes().not(e.connectedNodes()).addClass('seethrough');
        cy.edges().not(e).addClass('faded');
      } else if (p.loop) {
        cy.elements().addClass('faded');
        p.loop.nodes.forEach((id) => cy.getElementById(id).removeClass('faded').addClass('inloop'));
        p.loop.edges.forEach((id) => cy.getElementById(id).removeClass('faded').addClass('inloop'));
        if (p.selectedPoi) cy.getElementById(p.selectedPoi).addClass('selected');
      } else if (p.focus) {
        cy.elements().addClass('faded');
        p.focus.nodes.forEach((id) => cy.getElementById(id).removeClass('faded'));
        p.focus.edges.forEach((id) => cy.getElementById(id).removeClass('faded').addClass('focused'));
      } else if (p.selectedPoi) {
        const n = cy.getElementById(p.selectedPoi);
        const ego = n.closedNeighborhood();
        cy.elements().not(ego).addClass('faded');
        n.addClass('selected');
      }
      if (p.faded) cy.elements().addClass('faded');
      cy.nodes().grabify();
      if (!p.canDrag) cy.nodes().ungrabify();
    });
  }, [p.starred, p.selectedPoi, p.loop, p.proposedEdge, p.canDrag, p.faded, p.pois, p.edges, p.marked, p.pending, p.focus]);

  useImperativeHandle(ref, () => ({
    zoomIn: () => { const cy = cyRef.current!; cy.zoom({ level: cy.zoom() * 1.25, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } }); },
    zoomOut: () => { const cy = cyRef.current!; cy.zoom({ level: cy.zoom() / 1.25, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } }); },
    fit: () => { const cy = cyRef.current; if (!cy) return; cy.resize(); cy.fit(undefined, 40); },
    focusOn: (ids: string[]) => {
      const cy = cyRef.current!;
      const els = cy.collection(ids.map((id) => cy.getElementById(id)).filter((x) => x.nonempty()) as unknown as cytoscape.CollectionArgument);
      if (els.nonempty()) cy.animate({ fit: { eles: els, padding: 90 } }, { duration: 300 });
    },
  }), []);

  return <div ref={box} aria-hidden="true" style={{ position: 'absolute', inset: 0 }} />;
});
