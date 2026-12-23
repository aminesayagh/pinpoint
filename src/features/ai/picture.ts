// The picture an agent gets, and the part of it kept with each comment (background).

/** px kept around the part a comment is about, and the least that tells where it is on the page. */
const AROUND = 32;
const LEAST = { width: 480, height: 200 };

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The box with what is around it, moved to stay on the screen. */
export function withAround(box: Box, screen: { width: number; height: number }): Box {
  const widen = (start: number, size: number, least: number, most: number) => {
    const from = Math.max(start - AROUND, 0);
    const to = Math.min(start + size + AROUND, most);
    const length = Math.min(Math.max(to - from, least), most);
    return [Math.min(Math.max((from + to - length) / 2, 0), most - length), length] as const;
  };
  const [x, width] = widen(box.x, box.width, LEAST.width, screen.width);
  const [y, height] = widen(box.y, box.height, LEAST.height, screen.height);
  return { x, y, width, height };
}

/**
 * The page in the tab's screenshot. A tab shown at another screen size: Chrome draws the page at
 * the window's top left, at that size. Only that part is the page.
 */
export async function pagePicture(
  dataUrl: string,
  screen: { width: number; height: number },
  /** The tab's own width, when a size is emulated. */
  tabWidth?: number,
) {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  try {
    const scale = bitmap.width / (tabWidth || screen.width);
    const width = Math.min(bitmap.width, Math.round(screen.width * scale));
    const height = Math.min(bitmap.height, Math.round(screen.height * scale));
    const draw = (w: number, h: number, options: ImageEncodeOptions) => {
      const canvas = new OffscreenCanvas(w, h);
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height, 0, 0, w, h);
      return canvas.convertToBlob(options);
    };
    return {
      /** As sharp as the screen, for the comments. */
      page: await draw(width, height, { type: 'image/png' }),
      /** At the size the places of the parts are given in, for the agent. */
      sent: await draw(screen.width, screen.height, { type: 'image/webp', quality: 0.9 }),
    };
  } finally {
    bitmap.close();
  }
}

export async function toBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
