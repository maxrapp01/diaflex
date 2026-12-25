import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronRight, Maximize, Minus, Plus, Search, Share2, X } from 'lucide-react';
import { useWorkspace } from '../store/workspaceStore';
import { connections, firstSentence, layoutGraph, mappingGraph, type Graph, type Point, type Relation, type Source } from './graph';
import './overview.css';

export const ShowOverview = createContext<() => void>(() => {});
export const isMappings = (title: string) => title.trim().toLowerCase() === 'mappings';

export function OverviewButton() {
  const open = useContext(ShowOverview);
  return <button type="button" className="overview-trigger" onClick={open} title="Explore all Mappings diagrams">
    <Share2 size={14} /> Overview
  </button>;
}

// Retain only the last layout, so returning from a source diagram is immediate.
let lastLayout: Graph | undefined;

export function MappingOverview({ close }: { close: () => void }) {
  const { state, workspaceReady } = useWorkspace();

  const root = Object.values(state.pages).find(p => !p.parentId && isMappings(p.title));
  const graph = useMemo(() => workspaceReady && root ? layoutGraph(mappingGraph(state.pages, root.id), lastLayout) : undefined,
    [workspaceReady, root, state.pages]);
  useLayoutEffect(() => { lastLayout = graph; }, [graph]);
  if (!workspaceReady) return null;
  return <Explorer graph={graph} close={close} />;
}

const colors = ['#2386df', '#0aab89', '#df7c34', '#ae5ddf', '#de5677', '#809e32', '#13a3b8', '#b8912a', '#7a72e8', '#c2559f'];
const ink = (n: Point) => n.branch < 0 ? 'var(--accent)' : colors[n.branch % colors.length];
const flat = (label: string) => label.replace(/\s+/g, ' ').trim();
const empty: Graph = { nodes: [], links: [], diagrams: 0, pages: 0, parents: new Map(), start: undefined };

function Explorer({ graph = empty, close }: { graph?: Graph; close: () => void }) {
  const { state, openPage, setActiveSketchTab } = useWorkspace();
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<SVGSVGElement>(null);
  const backdrop = useRef<HTMLCanvasElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [size, resize] = useState({ w: 1, h: 1 });
  // Null fits the whole map. After that the view stays put while the map changes.
  const [view, move] = useState<{ x: number; y: number; scale: number } | null>(null);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState('');
  const [selected, setSelected] = useState('');
  const { nodes, links } = graph;
  const byId = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes]);
  const near = useMemo(() => connections(graph), [graph]);
  const active = byId.get(selected);
  const hot = byId.get(hover) ?? active;
  const neighbors = (p: Point) => near.get(p) ?? [];
  const neighborhood = (p?: Point) => new Set(p ? [p, ...neighbors(p).flatMap(l => [l.source, l.target])] : []);
  const related = useMemo(() => neighborhood(hot), [hot, near]);
  const pinned = useMemo(() => neighborhood(active), [active, near]);
  const needle = query.trim().toLowerCase();
  const searching = Boolean(needle);
  const index = useMemo(() => searching ? nodes.map(p => ({
    p, label: flat(p.label).toLowerCase(),
    text: [...p.sources.map(s => s.label), state.pages[p.pageId ?? '']?.title ?? ''].map(flat).join('\n').toLowerCase(),
  })) : [], [searching, nodes, state.pages]);
  const results = useMemo(() => {
    // Best matches first: names that start with the words, then concepts before examples.
    const ranked: Point[][] = [[], [], [], []];
    if (needle) for (const { p, label, text } of index) {
      if (!label.includes(needle) && !text.includes(needle)) continue;
      ranked[(label.startsWith(needle) ? 0 : 2) + Number(p.detail)].push(p);
    }
    return ranked.flat().slice(0, 8);
  }, [index, needle]);
  const { w, h } = size;
  const bounds = useMemo(() => {
    let minX = 0, maxX = 0, minY = 0, maxY = 0;
    for (const { x, y } of nodes) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, width: maxX - minX, height: maxY - minY };
  }, [nodes]);
  const fit = Math.max(.001, Math.min(1.4, (w - Math.min(180, w / 3)) / (bounds.width || 1),
    (h - Math.min(145, h / 3)) / (bounds.height || 1)));
  const at = view ?? { x: bounds.x, y: bounds.y, scale: fit };
  const { scale } = at;
  const x = (p: Point) => w / 2 + (p.x - at.x) * scale;
  const y = (p: Point) => h / 2 + (p.y - at.y) * scale - 10;
  const density = Math.min(1.55, Math.max(.34, Math.sqrt(scale / .48)));
  // Examples come forward once there is room, or when the reader selects something beside them.
  const zoomedIn = scale >= .85;
  const faint = (p: Point) => p.detail && !zoomedIn && !related.has(p) && !pinned.has(p);
  const heft = (p: Point) => Math.min(6, Math.log2(1 + p.weight) * .8);
  const radius = (p: Point) => faint(p) ? 3 * density : p.major ? 10 * Math.max(.78, density) + heft(p) / 2 :
    ((p.pageId ? 6.5 : 4.5) + heft(p) / 2) * density;
  /** The size of a point without a name */
  const speck = (p: Point) => Math.max(.9, (2.6 + heft(p) / 2) * density);
  const zoom = (factor: number, dx = 0, dy = 0) => {
    setHover('');
    move(prev => {
      const from = prev ?? at;
      const next = Math.max(.45 * fit, Math.min(Math.max(10 * fit, 3), from.scale * factor));
      const offset = 1 / from.scale - 1 / next;
      return { scale: next, x: from.x + dx * offset, y: from.y + dy * offset };
    });
  };
  const reset = () => {
    move(null);
    setHover(''); setSelected(''); setQuery('');
  };
  function focus(p: Point) {
    const next = Math.max(1.6 * fit, .94);
    move({ x: p.x + (w > 700 ? 150 : 0) / next, y: p.y + (w > 700 ? 0 : 100) / next, scale: next });
    setQuery(''); setSelected(p.id); setHover('');
    canvas.current?.focus();
  }
  function visit(pageId: string, source?: Source) {
    if (source) setActiveSketchTab(source.blockId, source.tabId);
    openPage(pageId, { focusedBlockId: source?.blockId });
    close();
  }

  useLayoutEffect(() => {
    const el = dialog.current!, area = canvas.current!;
    el.showModal();
    const observer = new ResizeObserver(([entry]) => {
      resize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    observer.observe(area);
    return () => { observer.disconnect(); el.close(); };
  }, []);
  useEffect(() => {
    const area = canvas.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = area.getBoundingClientRect();
      const speed = event.ctrlKey ? .012 : event.deltaMode === 1 ? .08 : .0024;
      zoom(Math.exp(-event.deltaY * speed), event.clientX - rect.left - w / 2,
        event.clientY - rect.top - h / 2 + 10);
    };
    area.addEventListener('wheel', wheel, { passive: false });
    return () => area.removeEventListener('wheel', wheel);
  }, [fit, w, h, bounds]);

  const drag = useRef<{ x: number; y: number; id: number; moved: boolean; point?: Point } | null>(null);
  const layout = useMemo(() => {
    const rank = (n: Point) => (n.major ? 1000 : n.detail ? -1000 : n.pageId ? 400 : 0) + (near.get(n)?.length ?? 0);
    return nodes.slice().sort((a,b) => rank(b) - rank(a));
  }, [nodes, near]);

  // Every point is on the map at any zoom. Those with room for a name are drawn in full
  // here, and the rest are small dots on the canvas behind them.
  // On a big map, links between subjects step back so each subject keeps its shape.
  const crosses = (l: Pick<Relation, 'source' | 'target'>) => nodes.length > 240 &&
    l.source.branch >= 0 && l.target.branch >= 0 && l.source.branch !== l.target.branch;
  const stage = Math.floor(Math.log(Math.min(scale, .5)) / Math.log(1.08));
  const reveal = useMemo(() => {
    const open = (p: Point) => p.from <= scale || pinned.has(p);
    const small = new Map<string, Point[]>(), thin = new Map<string, Relation[]>();
    const add = <T,>(map: Map<string, T[]>, color: string, item: T) =>
      map.has(color) ? map.get(color)!.push(item) : map.set(color, [item]);
    const shown: Point[] = [], lines: Relation[] = [];
    for (const p of layout) if (open(p)) shown.push(p); else add(small, ink(p), p);
    for (const l of links) if (open(l.source) && open(l.target)) lines.push(l); else add(thin, (crosses(l) ? 'x' : '') + ink(l.target), l);
    const trace = (draw: (path: Path2D) => void) => { const path = new Path2D(); draw(path); return path; };
    return {
      shown, lines, small,
      thin: [...thin].map(([key, list]) => ({ color: key.replace(/^x/, ''), crossing: key[0] === 'x', path: trace(path => {
        for (const { source: a, target: b } of list) { path.moveTo(a.x, a.y); path.lineTo(b.x, b.y); }
      }) })),
    };
  }, [stage, layout, links, pinned]);
  useLayoutEffect(() => {
    const el = backdrop.current!, paint = el.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
    }
    paint.setTransform(1, 0, 0, 1, 0, 0);
    paint.clearRect(0, 0, el.width, el.height);
    // The accent is a theme color, which a canvas cannot look up by name.
    const accent = getComputedStyle(el).color;
    const solid = (color: string) => color.startsWith('var') ? accent : color;
    paint.setTransform(scale * dpr, 0, 0, scale * dpr, (w / 2 - at.x * scale) * dpr, (h / 2 - at.y * scale - 10) * dpr);
    paint.lineWidth = .8 / scale;
    for (const { color, crossing, path } of reveal.thin) {
      paint.globalAlpha = hot ? .05 : crossing ? .09 : .34;
      paint.strokeStyle = solid(color);
      paint.stroke(path);
    }
    paint.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint.globalAlpha = hot ? .2 : .75;
    for (const [color, list] of reveal.small) {
      paint.fillStyle = solid(color);
      paint.beginPath();
      for (const p of list) {
        const cx = x(p), cy = y(p), r = speck(p);
        if (cx < -9 || cx > w + 9 || cy < -9 || cy > h + 9) continue;
        if (r < 1.6) paint.rect(cx - r, cy - r, 2 * r, 2 * r);
        else { paint.moveTo(cx + r, cy); paint.arc(cx, cy, r, 0, 7); }
      }
      paint.fill();
    }
  });

  // Reserve node footprints first. Labels compete for room in priority order
  // and reappear automatically when the reader zooms closer.
  const named = new Set(reveal.shown);
  const visible = [...reveal.shown, ...[...related].filter(p => !named.has(p))].filter(p => x(p) > -150 && x(p) < w + 150 && y(p) > -50 && y(p) < h + 50);
  const boxes = visible.filter(p => !faint(p)).map(p => ({ x: x(p), y: y(p), w: radius(p) + 2, h: radius(p) + 2 }));
  const labels = visible.slice().sort((a,b) => Number(pinned.has(b)) - Number(pinned.has(a)) ||
    Number(b === active) - Number(a === active)).map(p => {
    if (faint(p) || (p.group && scale < .85 && !pinned.has(p))) return;
    const label = flat(p.label);
    const [first, next] = p.label.split('\n');
    const short = next && !first.endsWith(' and') && next.includes(' ') ? first : label;
    const font = p.major ? 15 : p.pageId ? 13 : 12;
    const max = scale > .85 || pinned.has(p) ? 54 : 36;
    const title = scale > .85 || pinned.has(p) ? label : short;
    const display = title.length > max ? title.slice(0, max - 1).trim() + '…' : title;
    const width = display.length * font * .28 + 5, height = font / 2 + 4;
    const offset = radius(p) + height + 3;
    const side = width + radius(p) + 4;
    const options = [[0, -offset], [0, offset], [side, 0], [-side, 0],
      [side - 6, -offset], [side - 6, offset], [6 - side, -offset], [6 - side, offset]];
    for (const [dx, dy] of options) {
      const cx = x(p) + dx, cy = y(p) + dy;
      if (cx < width || cx + width > w || cy < height || cy + height > h ||
        boxes.some(b => Math.abs(cx - b.x) < width + b.w && Math.abs(cy - b.y) < height + b.h)) continue;
      boxes.push({ x: cx, y: cy, w: width, h: height });
      return { p, display, font, cx, cy };
    }
  });
  if (hot && !labels.some(l => l?.p === hot)) {
    const display = flat(hot.label);
    const pad = Math.min(w / 2, display.length * 3.7 + 6);
    labels.push({ p: hot, display, font: 13, cx: Math.max(pad, Math.min(w - pad, x(hot))),
      cy: y(hot) + (y(hot) < 35 ? 24 : -24) });
  }
  const captions = hot ? neighbors(hot).flatMap(l => {
    if (l.kind !== 'edge' || !l.label) return [];
    const width = l.label.length * 3.2 + 6;
    for (const t of [.5, .37, .63]) {
      const cx = x(l.source) * (1-t) + x(l.target) * t;
      const cy = y(l.source) * (1-t) + y(l.target) * t;
      if (boxes.some(b => Math.abs(cx - b.x) < width + b.w && Math.abs(cy - b.y) < 11 + b.h)) continue;
      boxes.push({ x: cx, y: cy, w: width, h: 11 });
      return [{ cx, cy, label: l.label }];
    }
    return [];
  }) : [];
  const opacity = (p: Point) => hot && !related.has(p) ? .23 : faint(p) ? .45 : 1;
  const nodeAt = (e: React.PointerEvent<SVGSVGElement>) => {
    const id = (e.target as Element).closest('[data-point]')?.getAttribute('data-point');
    if (id) return byId.get(id);
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    let best: Point | undefined, distance = Infinity;
    for (const p of nodes) {
      const d = (x(p) - px) ** 2 + (y(p) - py) ** 2;
      if (d < distance && d <= Math.max(10, radius(p)) ** 2) {
        best = p;
        distance = d;
      }
    }
    return best;
  };
  // Pack equal styles into paths in map coordinates, leaving out lines off screen.
  const paths = new Map<string, { d: string; stroke: string; weight: number; alpha: number; dash?: string }>();
  const reachX = (w / 2 + 40) / scale, reachY = (h / 2 + 50) / scale;
  function line(a: Point, b: Point, kind: string) {
    if (Math.min(a.x, b.x) > at.x + reachX || Math.max(a.x, b.x) < at.x - reachX ||
      Math.min(a.y, b.y) > at.y + reachY || Math.max(a.y, b.y) < at.y - reachY) return;
    const lit = hot === a || hot === b;
    const stroke = lit ? ink(hot!) : ink(b);
    const weight = lit ? 2.4 : a.major ? 2 : 1.35;
    const alpha = lit ? 1 : hot ? .09 : faint(a) || faint(b) ? .2 : kind === 'group' ? .32 : crosses({ source: a, target: b }) ? .13 : .54;
    const dash = kind === 'group' ? '2 4' : kind === 'nested' ? '6 4' : undefined;
    const key = [stroke, weight, alpha, dash].join('/');
    if (!paths.has(key)) paths.set(key, { d: '', stroke, weight, alpha, dash });
    paths.get(key)!.d += `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  }
  for (const l of reveal.lines) line(l.source, l.target, l.kind);
  if (hot) for (const l of neighbors(hot)) if (!named.has(l.source) || !named.has(l.target)) line(l.source, l.target, l.kind);
  const dots = new Map<string, { d: string; color: string; alpha: number; width: number }>();
  function dot(p: Point, color: string, width: number, alpha = opacity(p)) {
    const key = [color, width, alpha].join('/');
    if (!dots.has(key)) dots.set(key, { d: '', color, width, alpha });
    dots.get(key)!.d += `M${p.x.toFixed(1)} ${p.y.toFixed(1)}h0`;
  }
  for (const p of visible) {
    if (p.major || p === hot || p === active) dot(p, ink(p), 2 * radius(p) + 14, (p === hot ? .32 : .13) * opacity(p));
    if (!p.group) dot(p, 'var(--bg-canvas)', radius(p) * 2 + 2 * density);
  }
  for (const p of visible) dot(p, ink(p), radius(p) * 2);
  for (const p of visible) {
    if (p.pageId || p.group) dot(p, 'var(--bg-canvas)', radius(p) * (p.group ? 1.45 : .72));
  }
  const linked = active?.pageId ? state.pages[active.pageId] : undefined;
  const sentence = linked && firstSentence(linked, state.pages);
  const name = active ? flat(active.label.split('\n')[0]).toLowerCase() : '';
  const title = linked ? flat(linked.title).toLowerCase() : '';
  // A point can open a page about something wider. Then say whose words these are.
  const meaning = sentence && (name.includes(title) || title.includes(name) ? sentence : `${linked.title}: ${sentence}`);
  return <dialog ref={dialog} className="mapping-overview" aria-label="Mappings overview"
    onCancel={e => { e.preventDefault(); close(); }}
    onKeyDown={e => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        if (query) setQuery('');
        else if (active) setSelected('');
        else close();
      }
      if (e.key === '/' && e.target !== search.current) { e.preventDefault(); search.current?.focus(); }
    }}>
    <header>
      <Share2 size={18} color="var(--accent)" />
      <strong>Mappings</strong><ChevronRight size={14} />Overview
      <span>{nodes.length} points · {graph.diagrams} diagrams</span>
      <div className="map-search">
        <Search size={15} />
        <input ref={search} placeholder="Find a concept" aria-label="Find a concept"
          value={query} onChange={e => { setQuery(e.target.value); setCursor(0); }}
          onKeyDown={e => {
            if (e.key === 'Enter' && results[cursor]) focus(results[cursor]);
            if (results.length && ['ArrowDown','ArrowUp'].includes(e.key)) {
              e.preventDefault();
              setCursor((cursor + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
            }
          }} />
        {query ? <button aria-label="Clear search" onClick={() => setQuery('')}><X size={13} /></button> : <kbd>/</kbd>}
        {needle && <div className="map-results">
          {!results.length && <p>No matching concepts</p>}
          {results.map((p, i) => <button key={p.id} className={i === cursor ? 'current' : ''}
            onClick={() => focus(p)}><i style={{ background: ink(p) }} />{flat(p.label)}
            <small>{state.pages[p.sources[0]?.pageId]?.title}</small></button>)}
        </div>}
      </div>
      <button aria-label="Close overview" title="Close overview (Esc)" onClick={close}><X size={18} /></button>
    </header>
    <div className="map-stage">
      <canvas ref={backdrop} className="map-backdrop" aria-hidden="true" />
      <svg ref={canvas} tabIndex={0} className="map-plane" style={{cursor: hover ? 'pointer' : undefined}} aria-label="Concept graph"
        onKeyDown={e => {
          if (e.key === '+' || e.key === '=') zoom(1.3);
          if (e.key === '-') zoom(1 / 1.3);
          if (e.key === '0') reset();
          const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
          const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
          if (dx || dy) move(v => ({ scale, ...v, x: (v ?? at).x + dx * 65 / scale, y: (v ?? at).y + dy * 65 / scale }));
        }}
        onDoubleClick={e => {
          if (active) focus(active);
        }}
        onPointerDown={e => {
          if (e.button !== 0 || drag.current) return;
          drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, point: nodeAt(e) };
          e.currentTarget.setPointerCapture(e.pointerId);
          setQuery('');
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d) return setHover(nodeAt(e)?.id ?? '');
          if (e.pointerId !== d.id) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (!d.moved && Math.hypot(dx, dy) < 4) return;
          d.moved = true; d.x = e.clientX; d.y = e.clientY;
          setHover('');
          move(v => ({ scale, ...v, x: (v ?? at).x - dx / scale, y: (v ?? at).y - dy / scale }));
        }}
        onPointerLeave={() => setHover('')}
        onLostPointerCapture={e => { if (drag.current?.id === e.pointerId) drag.current = null; }}
        onPointerUp={e => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          drag.current = null;
          if (d.moved) return;
          if (!d.point) setSelected('');
          else if (w <= 700 || x(d.point) > w - 320) focus(d.point);
          else setSelected(d.point.id);
        }}>
        <g transform={`translate(${w / 2 - at.x * scale} ${h / 2 - at.y * scale - 10}) scale(${scale})`}
          fill="none" pointerEvents="none">
          {[...paths.values()].map((l, i) => <path key={i} d={l.d} stroke={l.stroke} opacity={l.alpha}
            vectorEffect="non-scaling-stroke" strokeDasharray={l.dash} strokeWidth={l.weight * Math.min(1, density + .16)} />)}
          {[...dots.values()].map((d,i) => <path key={i} d={d.d} stroke={d.color} strokeWidth={d.width}
            vectorEffect="non-scaling-stroke" opacity={d.alpha} strokeLinecap="round" />)}
        </g>
        {captions.map((c, i) => <text key={i} x={c.cx} y={c.cy} fill="var(--text-secondary)" fontSize={11}
          fontStyle="italic" pointerEvents="none">{c.label}</text>)}
        {labels.map(l => l && <text key={l.p.id} x={l.cx} y={l.cy} data-point={l.p.id}
          fontSize={l.font} fontWeight={l.p.major || l.p === hot ? 700 : l.p.pageId ? 600 : 450}
          fill={l.p.major || l.p === hot ? 'var(--text-primary)' : 'var(--text-secondary)'}
          opacity={opacity(l.p)}>{l.display}</text>)}
      </svg>
      {!nodes.length && <p className="map-empty">No diagrams in Mappings yet.</p>}
      {active && <aside key={active.id} className="scroller">
        <button className="map-dismiss" aria-label="Clear selection" onClick={() => { setSelected(''); setHover(''); }}><X size={16} /></button>
        <small><i style={{ background: ink(active) }} />{active.group ? 'Group' :
          (active.detail && active.sources.length ? 'Example in ' : '') + (state.pages[active.sources[0]?.pageId]?.title ?? 'Page')}</small>
        <h2>{active.label}</h2>
        {meaning && <p>{meaning}</p>}
        {active.pageId && <button className="map-open" onClick={() => visit(active.pageId!)}>
          <ArrowUpRight size={15} />Open {state.pages[active.pageId].title}</button>}
        {neighbors(active).length > 0 && <h3>Connections</h3>}
        {neighbors(active).slice(0, 60).map((l,i) => {
          const target = l.source === active ? l.target : l.source;
          const arrow = l.direction === 'both' ? '↔' : l.direction === 'none' && l.kind === 'edge' ? '·' : target === l.target ? '→' : '←';
          return <button className="map-link" key={i} onClick={() => focus(target)}>
            <span style={{ color: ink(target) }}>{arrow}</span>
            <div>{l.label && <small>{l.label}</small>}{flat(target.label)}</div>
          </button>;
        })}
        {neighbors(active).length > 60 && <small>{neighbors(active).length - 60} more on the map</small>}
        {active.sources.length > 0 && <h3>Source diagrams</h3>}
        {active.sources.map((s,i) => <button className="map-link" key={i} onClick={() => visit(s.pageId, s)}>
          <ArrowUpRight size={15} /><div><small>{state.pages[s.pageId].title}</small>{s.title}{s.label !== active.label && <small>{flat(s.label)}</small>}</div>
        </button>)}
      </aside>}
      <div className="map-zoom">
        <button aria-label="Zoom out" onClick={() => zoom(1/1.35)}><Minus size={16} /></button>
        <span>{Math.round(scale / fit * 100)}%</span>
        <button aria-label="Zoom in" onClick={() => zoom(1.35)}><Plus size={16} /></button>
        <button title="Fit all (0)" aria-label="Fit all" onClick={reset}><Maximize size={15} /></button>
      </div>
      <div className="map-hint">Drag to pan · Scroll to zoom · Click to trace · Double-click to focus</div>
    </div>
  </dialog>;
}
