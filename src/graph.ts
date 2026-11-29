// Pure map logic (spec 8.3, 8.4). Also used by the Release 2 report.
export interface GNode { id: string; name: string }
export interface GEdge { id: string; from: string; to: string; sign: '+' | '-'; status: string }
export interface Loop { ids: string[]; edgeIds: string[]; type: 'reinforcing' | 'balancing' }

export const MAX_LOOP = 8;

/** Elementary cycles over accepted causeways, up to MAX_LOOP POIs, rotations deduplicated. */
export function findLoops(nodes: GNode[], edges: GEdge[]): Loop[] {
  const accepted = edges.filter((e) => e.status === 'accepted');
  const out = new Map<string, GEdge[]>();
  for (const e of accepted) out.set(e.from, [...(out.get(e.from) || []), e]);
  const order = [...nodes].map((n) => n.id).sort();
  const rank = new Map(order.map((id, i) => [id, i]));
  const loops: Loop[] = [];
  const seen = new Set<string>();

  // Johnson-style: start from each node s, only visit nodes with rank > rank(s)
  for (const s of order) {
    const sr = rank.get(s)!;
    const pathN: string[] = [s];
    const pathE: GEdge[] = [];
    const onPath = new Set([s]);
    const dfs = (v: string) => {
      for (const e of out.get(v) || []) {
        const w = e.to;
        if (w === s && pathN.length >= 2) {
          const es = [...pathE, e];
          const key = es.map((x) => x.id).sort().join('|');
          if (!seen.has(key)) {
            seen.add(key);
            const minus = es.filter((x) => x.sign === '-').length;
            loops.push({ ids: [...pathN], edgeIds: es.map((x) => x.id), type: minus % 2 === 0 ? 'reinforcing' : 'balancing' });
          }
        } else if (!onPath.has(w) && (rank.get(w) ?? -1) > sr && pathN.length < MAX_LOOP) {
          onPath.add(w); pathN.push(w); pathE.push(e);
          dfs(w);
          onPath.delete(w); pathN.pop(); pathE.pop();
        }
      }
    };
    dfs(s);
  }
  const name = new Map(nodes.map((n) => [n.id, n.name]));
  loops.sort((a, b) => a.ids.length - b.ids.length || (name.get(a.ids[0]) || '').localeCompare(name.get(b.ids[0]) || '', 'he'));
  return loops;
}

/** Would adding from→to (sign) close a loop? Returns the shortest one. */
export function loopClosedBy(nodes: GNode[], edges: GEdge[], from: string, to: string, sign: '+' | '-'): Loop | null {
  const probe: GEdge = { id: '__probe__', from, to, sign, status: 'accepted' };
  const loops = findLoops(nodes, [...edges, probe]).filter((l) => l.edgeIds.includes('__probe__'));
  return loops[0] || null;
}

/** Gold star: two or more accepted causeways coming in (FOG doesn't count). */
export function starred(edges: GEdge[]): Set<string> {
  const count = new Map<string, number>();
  for (const e of edges) if (e.status === 'accepted') count.set(e.to, (count.get(e.to) || 0) + 1);
  return new Set([...count].filter(([, n]) => n >= 2).map(([id]) => id));
}

export const loopTypeHe = (t: Loop['type']) => (t === 'reinforcing' ? 'מעצימה' : 'מאזנת');
