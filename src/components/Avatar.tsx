import { useState } from 'react';

/** A person's picture, or their initials when there is none (or it can't load). */
export function Avatar({ name, url, size = 28 }: { name?: string; url?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const initials = (name ?? '')
    .split(/\s+/)
    .map((w) => w[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const style = { width: size, height: size };
  return url && !failed ? (
    <img
      src={url}
      alt=""
      style={style}
      className="flex-none rounded-full object-cover"
      onError={() => setFailed(true)}
    />
  ) : (
    <span
      aria-hidden
      style={style}
      className="grid flex-none place-items-center rounded-full bg-default text-initials font-semibold text-default-foreground"
    >
      {initials || '?'}
    </span>
  );
}
