import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronRight, Maximize, Minus, Plus, Search, Share2, X } from 'lucide-react';
import { useWorkspace } from '../store/workspaceStore';
import { layoutGraph, mappingGraph, type Graph, type Point, type Source } from './graph';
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

const colors = ['#2386df', '#0aab89', '#df7c34', '#ae5ddf', '#de5677', '#809e32'];
const ink = (n: Point) => n.branch < 0 ? 'var(--accent)' : colors[n.branch % colors.length];
const flat = (label: string) => label.replace(/\s+/g, ' ').trim();
const empty: Graph = { nodes: [], links: [], diagrams: 0, pages: 0 };

function Explorer({ graph = empty, close }: { graph?: Graph; close: () => void }) {
  const { state, openPage, setActiveSketchTab } = useWorkspace();
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<SVGSVGElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [size, resize] = useState({ w: 1, h: 1 });
  const [view, move] = useState({ x: 0, y: 0, zoom: 1 });
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState('');
  const [selected, setSelected] = useState('');
  const { nodes, links } = graph;
  const active = nodes.find(n => n.id === selected);
  const hot = nodes.find(n => n.id === hover) ?? active;
  const neighbors = (p: Point) => links.filter(l => l.source === p || l.target === p);
  const neighborhood = (p?: Point) => new Set(p ? [p, ...neighbors(p).flatMap(l => [l.source, l.target])] : []);
  const related = neighborhood(hot);
  const needle = query.trim().toLowerCase();
  const results = needle ? nodes.filter(n =>
    [n.label, ...n.sources.map(s => s.label), state.pages[n.pageId ?? '']?.title ?? '']
      .some(v => flat(v).toLowerCase().includes(needle))
  ).sort((a,b) => Number(flat(b.label).toLowerCase().startsWith(needle)) -
    Number(flat(a.label).toLowerCase().startsWith(needle))).slice(0, 8) : [];
  const { w, h } = size;
  const bounds = useMemo(() => {
    const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
    const minX = Math.min(0, ...xs), maxX = Math.max(0, ...xs);
    const minY = Math.min(0, ...ys), maxY = Math.max(0, ...ys);
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, width: maxX - minX, height: maxY - minY };
  }, [nodes]);
  const fit = Math.max(.01, Math.min(1.4, (w - Math.min(180, w / 3)) / (bounds.width || 1),
    (h - Math.min(145, h / 3)) / (bounds.height || 1)));
  const scale = view.zoom * fit;
  const x = (p: Point) => w / 2 + (p.x - bounds.x - view.x) * scale;
  const y = (p: Point) => h / 2 + (p.y - bounds.y - view.y) * scale - 10;
  const density = Math.min(1.55, Math.max(.34, Math.sqrt(scale / .48)));
  const radius = (p: Point) => p.major ? 10 * Math.max(.78, density) : (p.pageId ? 7.5 : 5) * density;
  const zoom = (factor: number, dx = 0, dy = 0) => {
    setHover('');
    move(prev => {
      const next = Math.max(.45, Math.min(Math.max(10, 3 / fit), prev.zoom * factor));
      const offset = (1 / prev.zoom - 1 / next) / fit;
      return { zoom: next, x: prev.x + dx * offset, y: prev.y + dy * offset };
    });
  };
  const reset = () => {
    move({ x: 0, y: 0, zoom: 1 });
    setHover(''); setSelected(''); setQuery('');
  };
  function focus(p: Point) {
    const next = Math.max(1.6, .94 / fit);
    move({ x: p.x - bounds.x + (w > 700 ? 150 : 0) / (fit * next),
      y: p.y - bounds.y + (w > 700 ? 0 : 100) / (fit * next), zoom: next });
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
  }, [fit, w, h]);

  const drag = useRef<{ x: number; y: number; id: number; moved: boolean; point?: Point } | null>(null);
  const layout = useMemo(() => {
    const degree = new Map<Point, number>();
    for (const l of links) for (const p of [l.source,l.target]) degree.set(p, (degree.get(p) || 0) + 1);
    const rank = (n: Point) => (n.major ? 100 : n.pageId ? 40 : n.group ? -10 : 0) + (degree.get(n) || 0);
    return nodes.slice().sort((a,b) => rank(b) - rank(a));
  }, [graph]);

  // Reserve node footprints first. Labels compete for room in priority order
  // and reappear automatically when the reader zooms closer.
  const visible = layout.filter(p => x(p) > -150 && x(p) < w + 150 && y(p) > -50 && y(p) < h + 50);
  const boxes = visible.filter(p => scale > .25 || p.major).map(p => ({ x: x(p), y: y(p), w: radius(p) + 2, h: radius(p) + 2 }));
  const pinned = neighborhood(active);
  const labels = visible.slice().sort((a,b) => Number(pinned.has(b)) - Number(pinned.has(a)) ||
    Number(b === active) - Number(a === active)).map(p => {
    if (!p.major && !pinned.has(p) && scale < (p.pageId ? .17 : p.group ? .85 : .29)) return;
    const label = flat(p.label);
    const [first, next] = p.label.split('\n');
    const short = next && !first.endsWith(' and') && next.includes(' ') ? first : label;
    const font = p.major ? 15 : p.pageId ? 13 : 12;
    const max = scale > .85 || pinned.has(p) ? 54 : 36;
    const title = scale > .85 || pinned.has(p) ? label : short;
    const display = title.length > max ? title.slice(0, max - 1).trim() + '…' : title;
    const width = display.length * font * .28 + 5, height = font / 2 + 4;
    const offset = radius(p) + height + 3;
    const options = [[0, -offset], [0, offset], [width + radius(p) + 4, 0], [-width - radius(p) - 4, 0]];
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
  const opacity = (p: Point) => hot && !related.has(p) ? .23 : 1;
  const nodeAt = (e: React.PointerEvent<SVGSVGElement>) => {
    const id = (e.target as Element).closest('[data-point]')?.getAttribute('data-point');
    if (id) return nodes.find(n => n.id === id);
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    let best: Point | undefined, distance = Infinity;
    for (const p of visible) {
      const d = (x(p) - px) ** 2 + (y(p) - py) ** 2;
      if (d < distance && d <= Math.max(10, radius(p)) ** 2) {
        best = p;
        distance = d;
      }
    }
    return best;
  };
  // Pack equal styles into paths in map coordinates. Moving the viewport
  // updates a single transform and leaves thousands of segments untouched.
  const paths = useMemo(() => {
    const groups = new Map<string, { d: string; stroke: string; weight: number; alpha: number; dash?: string }>();
    for (const {source: a, target: b, kind} of links) {
      const lit = hot === a || hot === b;
      const stroke = lit ? ink(hot!) : ink(b);
      const weight = lit ? 2.4 : a.major ? 2 : 1.35;
      const alpha = lit ? 1 : hot ? .09 : kind === 'group' ? .32 : .54;
      const dash = kind === 'group' ? '2 4' : kind === 'nested' ? '6 4' : undefined;
      const key = [stroke, weight, alpha, dash].join('/');
      if (!groups.has(key)) groups.set(key, { d: '', stroke, weight, alpha, dash });
      groups.get(key)!.d += `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    }
    return [...groups.values()];
  }, [links, hot]);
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
      <svg ref={canvas} tabIndex={0} className="map-plane" style={{cursor: hover ? 'pointer' : undefined}} aria-label="Concept graph"
        onKeyDown={e => {
          if (e.key === '+' || e.key === '=') zoom(1.3);
          if (e.key === '-') zoom(1 / 1.3);
          if (e.key === '0') reset();
          const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
          const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
          if (dx || dy) move(v => ({ ...v, x: v.x + dx * 65 / scale, y: v.y + dy * 65 / scale }));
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
          move(v => ({ ...v, x: v.x - dx / scale, y: v.y - dy / scale }));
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
        <g transform={`translate(${w / 2 - (bounds.x + view.x) * scale} ${h / 2 - (bounds.y + view.y) * scale - 10}) scale(${scale})`}
          fill="none" pointerEvents="none">
          {paths.map((l, i) => <path key={i} d={l.d} stroke={l.stroke} opacity={l.alpha}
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
        <small><i style={{ background: ink(active) }} />{active.group ? 'Group' : state.pages[active.sources[0]?.pageId]?.title ?? 'Page'}</small>
        <h2>{active.label}</h2>
        {active.pageId && <button className="map-open" onClick={() => visit(active.pageId!)}>
          <ArrowUpRight size={15} />Open {state.pages[active.pageId].title}</button>}
        {neighbors(active).length > 0 && <h3>Connections</h3>}
        {neighbors(active).map((l,i) => {
          const target = l.source === active ? l.target : l.source;
          const arrow = l.direction === 'both' ? '↔' : l.direction === 'none' && l.kind === 'edge' ? '·' : target === l.target ? '→' : '←';
          return <button className="map-link" key={i} onClick={() => focus(target)}>
            <span style={{ color: ink(target) }}>{arrow}</span>
            <div>{l.label && <small>{l.label}</small>}{flat(target.label)}</div>
          </button>;
        })}
        {active.sources.length > 0 && <h3>Source diagrams</h3>}
        {active.sources.map((s,i) => <button className="map-link" key={i} onClick={() => visit(s.pageId, s)}>
          <ArrowUpRight size={15} /><div><small>{state.pages[s.pageId].title}</small>{s.title}{s.label !== active.label && <small>{flat(s.label)}</small>}</div>
        </button>)}
      </aside>}
      <div className="map-zoom">
        <button aria-label="Zoom out" onClick={() => zoom(1/1.35)}><Minus size={16} /></button>
        <span>{Math.round(view.zoom * 100)}%</span>
        <button aria-label="Zoom in" onClick={() => zoom(1.35)}><Plus size={16} /></button>
        <button title="Fit all (0)" aria-label="Fit all" onClick={reset}><Maximize size={15} /></button>
      </div>
      <div className="map-hint">Drag to pan · Scroll to zoom · Click to trace · Double-click to focus</div>
    </div>
  </dialog>;
}
