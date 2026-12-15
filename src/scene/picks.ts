type Pick = { rect: { x: number; y: number; width: number; height: number }; pickedId: string; text: string };
export const scenePicks = new WeakMap<HTMLCanvasElement, (x: number, y: number) => Pick | undefined>();
