import { ALL_ART, DIM, type Art } from '../map/vehicles';

// The vehicle drawings as pictures. Two maps with hundreds of detailed vehicles are too much to
// redraw as SVG for every frame, a picture of each is quick to copy.

const PAD = 0.5; // metres round the body, for mirrors and wheels
const NATURAL = 40; // px per metre of the source; it is a vector, so it stays sharp at any size

export const spriteBox = (kind: Art['kind']) => {
  const [length, width] = DIM[kind];
  return { x: -length / 2 - PAD, y: -width / 2 - PAD, w: length + 2 * PAD, h: width + 2 * PAD };
};

const kindOf = (name: string) => name.replace(/\d+$/, '') as Art['kind'];

export type Sprites = Map<string, CanvasImageSource>;

/** Reads the drawings out of a rendered VehicleDefs. */
export async function loadDrawings(defs: SVGDefsElement, uid: string): Promise<Map<string, HTMLImageElement>> {
  const text = new XMLSerializer();
  const paints = [...defs.querySelectorAll('linearGradient')].map((g) => text.serializeToString(g)).join('');
  const images = await Promise.all(ALL_ART.map(async (name) => {
    const { x, y, w, h } = spriteBox(kindOf(name));
    const body = text.serializeToString(defs.querySelector(`#${CSS.escape(`${uid}-${name}`)}`)!);
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w * NATURAL}" height="${h * NATURAL}" viewBox="${x} ${y} ${w} ${h}"><defs>${paints}</defs>${body}</svg>`,
    )}`;
    await image.decode();
    return [name, image] as const;
  }));
  return new Map(images);
}

/** The drawings at the size they are needed, so copying them does not have to shrink them. */
export function sizeSprites(drawings: Map<string, HTMLImageElement>, pxPerMetre: number): Sprites {
  return new Map([...drawings].map(([name, image]) => {
    const { w, h } = spriteBox(kindOf(name));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(w * pxPerMetre));
    canvas.height = Math.max(1, Math.ceil(h * pxPerMetre));
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return [name, canvas];
  }));
}
