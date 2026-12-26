// The clients' pictures: the 13 faces, each on its own pale color (design: Client's picture).
const files = import.meta.glob<string>('../../assets/faces/*.webp', {
  eager: true,
  import: 'default',
});

/** In the order they are given and shown. */
export const FACES = Object.keys(files)
  .sort()
  .map((name) => files[name]!);

/** The face of a new client: one no other client has, or the least used once all are taken. */
export function nextFace(used: (string | undefined)[]): string {
  const times = (face: string) => used.filter((u) => u === face).length;
  return FACES.reduce((best, face) => (times(face) < times(best) ? face : best));
}
