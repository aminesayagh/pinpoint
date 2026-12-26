/** 0:07, 12:48, 1:02:05. */
export function clock(seconds: number) {
  const s = Math.floor(seconds);
  const two = (n: number) => String(n).padStart(2, '0');
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  return `${h ? `${h}:${two(m)}` : m}:${two(s % 60)}`;
}
