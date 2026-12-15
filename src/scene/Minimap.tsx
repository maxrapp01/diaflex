import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, type RefObject } from 'react';
import * as T from 'three';

type Props = {
  canvas: HTMLCanvasElement;
  items: { group: T.Group }[];
  surroundings: T.Group;
  orbit: RefObject<{ target: T.Vector3; object: T.Camera; update(): unknown } | null>;
};

// Clip the map to the actual camera frustum on the horizontal plane through the orbit target.
function footprint(camera: T.Camera, center: T.Vector3, width: number, height: number, y: number) {
  camera.updateMatrixWorld();
  const clip = new T.Frustum().setFromProjectionMatrix(
    new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
  let polygon = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([x, z]) => new T.Vector3(center.x + (x * width) / 2, y, center.z + (z * height) / 2));
  for (const plane of clip.planes) {
    const next: T.Vector3[] = [];
    polygon.forEach((a, i) => {
      const b = polygon[(i + 1) % polygon.length];
      const da = plane.distanceToPoint(a),
        db = plane.distanceToPoint(b);
      if (da >= 0) next.push(a);
      if (da >= 0 !== db >= 0) next.push(a.clone().lerp(b, da / (da - db)));
    });
    polygon = next;
  }
  return polygon;
}

/** Render a cached overhead image using the main WebGL context before its normal draw.
 * Camera motion only redraws the lightweight 2D viewport and direction indicator. */
export function Minimap({ canvas, items, surroundings, orbit }: Props) {
  const invalidate = useThree((s) => s.invalidate);
  const { width: w, height: h } = canvas;
  const { center, scale, preview, top } = useMemo(() => {
    const bounds = new T.Box3();
    for (const { group } of items) {
      bounds.expandByObject(group);
      group.traverse((o) => {
        if (!(o instanceof T.Sprite)) o.layers.enable(2);
      });
    }
    surroundings.traverse((o) => {
      if (o instanceof T.Light) o.layers.enable(2);
    });
    const center = bounds.getCenter(new T.Vector3()),
      size = bounds.getSize(new T.Vector3());
    const scale = 0.8 * Math.min(w / Math.max(1, size.x), h / Math.max(1, size.z));
    const top = new T.OrthographicCamera(
      -w / scale / 2,
      w / scale / 2,
      h / scale / 2,
      -h / scale / 2,
      0.01,
      size.y + 4
    );
    top.layers.set(2);
    top.position.copy(center);
    top.position.y += size.y / 2 + 2;
    top.up.set(0, 0, -1);
    top.lookAt(center);
    return { center, scale, top, preview: document.createElement('canvas') };
  }, [items, surroundings, w, h]);

  useEffect(() => {
    invalidate();
    const move = (e: PointerEvent) => {
      const controls = orbit.current;
      if (!controls || !canvas.hasPointerCapture(e.pointerId)) return;
      const r = canvas.getBoundingClientRect();
      const dx = (((e.clientX - r.left) / r.width - 0.5) * w) / scale;
      const dz = (((e.clientY - r.top) / r.height - 0.5) * h) / scale;
      const delta = new T.Vector3(center.x + dx, controls.target.y, center.z + dz).sub(controls.target);
      controls.target.add(delta);
      controls.object.position.add(delta);
      controls.update();
      invalidate();
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      move(e);
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
    };
  }, [canvas, orbit, center, w, h, scale, invalidate]);

  useFrame(({ camera, gl, scene }) => {
    const target = orbit.current?.target,
      ctx = canvas.getContext('2d');
    if (!ctx || !target) return;
    if (preview.width !== w) {
      preview.width = w;
      preview.height = h;
      const vw = gl.getViewport(new T.Vector4()),
        scissor = gl.getScissor(new T.Vector4()),
        test = gl.getScissorTest();
      const dpr = gl.getPixelRatio();
      const fit = Math.min(1, gl.domElement.width / w, gl.domElement.height / h);
      const sw = w * fit,
        sh = h * fit;
      try {
        gl.setViewport(0, 0, sw / dpr, sh / dpr);
        gl.setScissor(0, 0, sw / dpr, sh / dpr);
        gl.setScissorTest(true);
        gl.render(scene, top);
        preview.getContext('2d')!.drawImage(gl.domElement, 0, gl.domElement.height - sh, sw, sh, 0, 0, w, h);
      } finally {
        gl.setScissorTest(test);
        gl.setScissor(scissor);
        gl.setViewport(vw);
      }
    }
    const x = (p: T.Vector3) => w / 2 + (p.x - center.x) * scale;
    const z = (p: T.Vector3) => h / 2 + (p.z - center.z) * scale;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(preview, 0, 0);
    ctx.beginPath();
    for (const p of footprint(camera, center, w / scale, h / scale, target.y)) ctx.lineTo(x(p), z(p));
    ctx.closePath();
    ctx.fillStyle = '#7773ec24';
    ctx.fill();
    ctx.strokeStyle = '#7773ec';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.save();
    ctx.translate(T.MathUtils.clamp(x(target), 12, w - 12), T.MathUtils.clamp(z(target), 12, h - 12));
    ctx.rotate(Math.atan2(target.x - camera.position.x, camera.position.z - target.z));
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(11, 10);
    ctx.lineTo(0, 6);
    ctx.lineTo(-11, 10);
    ctx.closePath();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#3426b8';
    ctx.fill();
    ctx.restore();
  });
  return null;
}
