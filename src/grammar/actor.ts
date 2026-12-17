// Head and shoulders in a 24 x 24 viewBox shared by canvas, export and shape keys.
export const actorPath = 'M17 7a5 5 0 1 1-10 0a5 5 0 1 1 10 0 M3 22v-1a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v1';

export function actorLayout(width: number, height: number) {
  const size = Math.min(26, height * 0.72, width * 0.28);
  const inset = size * 0.42;
  return {
    offset: inset + size,
    transform: `translate(${inset} ${(height - size) / 2}) scale(${size / 24})`,
  };
}
