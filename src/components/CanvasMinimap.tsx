import React, { useLayoutEffect, useRef, useState } from 'react';

type View = { x: number; y: number; zoom: number };

export function CanvasMinimap({ bounds, view, move, fit, children }: {
  bounds: { minX: number; minY: number; w: number; h: number };
  view: View;
  move: (view: View) => void;
  fit: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const host = ref.current!.parentElement!;
    const observer = new ResizeObserver(() => setSize({ width: host.clientWidth, height: host.clientHeight }));
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const { minX, minY, w, h } = bounds;
  const { width, height } = size;
  const { zoom } = view;
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
  const pad = Math.max(w / 136, h / 86) * 3;
  const left = clamp(-view.x / zoom, minX, minX + w - pad);
  const top = clamp(-view.y / zoom, minY, minY + h - pad);
  const right = clamp((width - view.x) / zoom, left + pad, minX + w);
  const bottom = clamp((height - view.y) / zoom, top + pad, minY + h);

  function pan(e: React.PointerEvent<SVGSVGElement>) {
    const transform = e.currentTarget.getScreenCTM();
    if (!transform) return;
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(transform.inverse());
    move({
      x: width / 2 - clamp(point.x, minX, minX + w) * zoom,
      y: height / 2 - clamp(point.y, minY, minY + h) * zoom,
      zoom,
    });
  }

  return (
    <svg ref={ref} className="canvas-minimap" viewBox={[minX-pad, minY-pad, w+2*pad, h+2*pad].join(' ')}
      tabIndex={0} role="group" aria-label="Minimap. Arrow keys pan, Enter fits the canvas."
      onKeyDown={e => {
        if (e.key === 'Enter') fit();
        else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          move({ x: view.x + (e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0) * width / 4,
            y: view.y + (e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0) * height / 4, zoom });
        } else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDown={e => {
        e.stopPropagation();
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        pan(e);
      }}
      onPointerMove={e => {
        e.stopPropagation();
        if (e.currentTarget.hasPointerCapture(e.pointerId)) pan(e);
      }}
      onPointerUp={e => e.stopPropagation()}
      onDoubleClick={e => { e.stopPropagation(); fit(); }}>
      <title>Click or drag to pan · Double-click to fit</title>
      {children}
      <rect x={left} y={top} width={right-left} height={bottom-top} fill="var(--accent)" fillOpacity={0.1}
        stroke="var(--accent)" strokeWidth={1.6} vectorEffect="non-scaling-stroke" pointerEvents="none" />
    </svg>
  );
}
