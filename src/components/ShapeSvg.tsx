import { actorLayout, actorPath } from '../grammar/actor';
import React from 'react';
import type { NodeShape } from '../types/model';

export type PortName = 'n' | 's' | 'e' | 'w';

/**
 * Local attachment point on the shape outline. The slide is a fraction of the
 * half-side, positive right/down. Stay in the middle 60% to clear the corners
 * of slanted polygons and the curved ends of a cylinder.
 */
export function getShapePortOffset(
  shape: NodeShape,
  w: number,
  h: number,
  port: PortName,
  slide = 0
): { x: number; y: number } {
  const horizontal = port === 'n' || port === 's';
  const t = (1 + slide) / 2;
  const along = (horizontal ? w : h) * t;
  const arc = (u: number) => 1 - Math.sqrt(1 - u * u);
  let inset = 0;

  switch (shape) {
    case 'diamond':
      inset = Math.abs(slide) * (horizontal ? h : w) / 2;
      break;
    case 'circle':
    case 'double-circle':
      inset = arc(slide) * (horizontal ? h : w) / 2;
      break;
    case 'cylinder':
      if (horizontal) inset = Math.min(10, h * 0.18) * arc(slide);
      break;
    case 'hexagon':
      if (!horizontal) inset = Math.min(16, w * 0.18) * Math.abs(slide);
      break;
    case 'parallelogram':
    case 'parallelogram-alt': {
      const leansRight = shape === 'parallelogram';
      if (!horizontal) inset = Math.min(18, w * 0.16) * ((port === 'w') === leansRight ? 1 - t : t);
      break;
    }
    case 'trapezoid':
    case 'trapezoid-alt':
      if (!horizontal) inset = Math.min(16, w * 0.15) * (shape === 'trapezoid' ? 1 - t : t);
      break;
    case 'asymmetric':
      if (port === 'w') inset = Math.min(14, w * 0.14) * (1 - Math.abs(slide));
      break;
    default: {
      const radius = shape === 'stadium' ? Math.min(w, h) / 2 : shape === 'rounded' ? 12 : shape === 'actor' ? 8 : 3;
      const halfSide = (horizontal ? w : h) / 2;
      const corner = Math.min(radius, halfSide);
      const distance = halfSide * (1 - Math.abs(slide));
      if (distance < corner) {
        inset = Math.min(radius, (horizontal ? h : w) / 2) * arc(1 - distance / corner);
      }
    }
  }

  return horizontal
    ? { x: along, y: port === 'n' ? inset : h - inset }
    : { x: port === 'w' ? inset : w - inset, y: along };
}

interface ShapeSvgProps {
  shape: NodeShape;
  width: number;
  height: number;
  fill: string;
  stroke: string;
  strokeWidth?: number;
}

/**
 * Renders exact crisp vector SVG geometry for all supported flowchart shapes
 * inside a local (0, 0, width, height) coordinate box.
 */
export const ShapeSvg: React.FC<ShapeSvgProps> = ({
  shape,
  width: w,
  height: h,
  fill,
  stroke,
  strokeWidth = 1.6,
}) => {
  const common = { fill, stroke, strokeWidth };

  switch (shape) {
    case 'actor':
      return (
        <g>
          <rect width={w} height={h} rx={8} {...common} />
          <path d={actorPath} transform={actorLayout(w, h).transform} fill="none" stroke={stroke} strokeWidth={1.9} strokeLinecap="round" />
        </g>
      );

    case 'rect':
      return <rect x={0} y={0} width={w} height={h} rx={3} {...common} />;

    case 'rounded':
      return <rect x={0} y={0} width={w} height={h} rx={12} {...common} />;

    case 'stadium': {
      const r = Math.min(h / 2, w / 2);
      return <rect x={0} y={0} width={w} height={h} rx={r} ry={r} {...common} />;
    }

    case 'subroutine': {
      const inset = Math.min(11, w * 0.12);
      return (
        <g>
          <rect x={0} y={0} width={w} height={h} rx={3} {...common} />
          <line x1={inset} y1={0} x2={inset} y2={h} stroke={stroke} strokeWidth={strokeWidth} />
          <line x1={w - inset} y1={0} x2={w - inset} y2={h} stroke={stroke} strokeWidth={strokeWidth} />
        </g>
      );
    }

    case 'cylinder': {
      const ry = Math.min(10, h * 0.18);
      const bodyPath = `M 0 ${ry} L 0 ${h - ry} A ${w / 2} ${ry} 0 0 0 ${w} ${h - ry} L ${w} ${ry} Z`;
      return (
        <g>
          <path d={bodyPath} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
          <ellipse cx={w / 2} cy={ry} rx={w / 2} ry={ry} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
        </g>
      );
    }

    case 'diamond': {
      const pts = `${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`;
      return <polygon points={pts} strokeLinejoin="round" {...common} />;
    }

    case 'hexagon': {
      const dx = Math.min(16, w * 0.18);
      const pts = `${dx},0 ${w - dx},0 ${w},${h / 2} ${w - dx},${h} ${dx},${h} 0,${h / 2}`;
      return <polygon points={pts} strokeLinejoin="round" {...common} />;
    }

    case 'circle': {
      const rx = w / 2;
      const ry = h / 2;
      return <ellipse cx={rx} cy={ry} rx={rx} ry={ry} {...common} />;
    }

    case 'double-circle': {
      const rx = w / 2;
      const ry = h / 2;
      const gap = Math.max(4.5, Math.min(rx, ry) * 0.13);
      return (
        <g>
          <ellipse cx={rx} cy={ry} rx={rx} ry={ry} {...common} />
          <ellipse
            cx={rx}
            cy={ry}
            rx={Math.max(2, rx - gap)}
            ry={Math.max(2, ry - gap)}
            fill="none"
            stroke={stroke}
            strokeWidth={strokeWidth}
          />
        </g>
      );
    }

    case 'parallelogram': {
      const slant = Math.min(18, w * 0.16);
      const pts = `${slant},0 ${w},0 ${w - slant},${h} 0,${h}`;
      return <polygon points={pts} strokeLinejoin="round" {...common} />;
    }

    case 'parallelogram-alt': {
      const slant = Math.min(18, w * 0.16);
      const pts = `0,0 ${w - slant},0 ${w},${h} ${slant},${h}`;
      return <polygon points={pts} strokeLinejoin="round" {...common} />;
    }

    case 'trapezoid': {
      const inset = Math.min(16, w * 0.15);
      const pts = `${inset},0 ${w - inset},0 ${w},${h} 0,${h}`;
      return <polygon points={pts} strokeLinejoin="round" {...common} />;
    }

    case 'trapezoid-alt': {
      const inset = Math.min(16, w * 0.15);
      const pts = `0,0 ${w},0 ${w - inset},${h} ${inset},${h}`;
      return <polygon points={pts} strokeLinejoin="round" {...common} />;
    }

    case 'asymmetric': {
      const notch = Math.min(14, w * 0.14);
      const pts = `0,0 ${w},0 ${w},${h} 0,${h} ${notch},${h / 2}`;
      return <polygon points={pts} strokeLinejoin="round" {...common} />;
    }
  }
};

export const ShapeMiniIcon: React.FC<{ shape: NodeShape }> = ({ shape }) => (
  shape === 'actor' ? (
    <svg width={18} height={14} viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
      <path d={actorPath} fill="none" stroke="currentColor" strokeWidth={2} />
    </svg>
  ) : <svg width={18} height={14} viewBox="-1 -1 20 16" style={{ flexShrink: 0 }}>
    <ShapeSvg
      shape={shape}
      width={18}
      height={14}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
    />
  </svg>
);
