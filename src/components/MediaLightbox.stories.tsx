// The full-screen viewer (design: Media viewer, M1 to M5), over a reviewed page with real content:
// the page must stay visible behind it, in light and in dark.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import type { Slide } from 'yet-another-react-lightbox';
import { expect, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { picture } from '../../.storybook/fakes';
import MediaLightbox from './MediaLightbox';

/** A shop's checkout, as a reviewer sees it behind the viewer. */
function Page() {
  return (
    <div className="min-h-screen bg-white p-8 font-sans text-zinc-900">
      <header className="mb-8 flex items-baseline justify-between border-b border-zinc-200 pb-4">
        <span className="text-xl font-bold">Shop</span>
        <nav className="flex gap-6 text-sm">
          <span>Women</span>
          <span>Men</span>
          <span>Sale</span>
          <span>Basket (3)</span>
        </nav>
      </header>
      <h1 className="mb-2 text-3xl font-semibold">Checkout</h1>
      <p className="mb-8 max-w-xl text-zinc-600">
        Choose a delivery, check your basket, and pay. Orders placed before 2 pm leave the same day.
      </p>
      <div className="grid grid-cols-3 gap-6">
        {['Linen shirt', 'Wool scarf', 'Leather belt'].map((name, i) => (
          <div key={name} className="rounded-xl border border-zinc-200 p-4">
            <div className="mb-3 h-40 rounded-lg bg-[oklch(0.8903_0.0262_67.48)]" />
            <div className="font-medium">{name}</div>
            <div className="text-sm text-zinc-500">Size M · €{(39 + i * 10).toFixed(2)}</div>
          </div>
        ))}
      </div>
      <div className="mt-8 flex max-w-md flex-col gap-2 text-sm">
        <div className="flex justify-between">
          <span>Delivery</span>
          <span>€9.90</span>
        </div>
        <div className="flex justify-between font-semibold">
          <span>Total</span>
          <span>€146.90</span>
        </div>
      </div>
    </div>
  );
}

type Kind = 'images' | 'one' | 'video' | 'series';

/** The viewer open on `index`, over the page; its slides drawn when the story starts. */
function Viewer({ kind, index }: { kind: Kind; index: number }) {
  const [slides, setSlides] = useState<Slide[]>();
  useEffect(() => {
    void (async () => {
      const url = async (color: string, w: number, h: number) =>
        URL.createObjectURL(await picture(color, w, h));
      if (kind === 'one')
        return setSlides([{ src: await url('oklch(0.5461 0.2152 262.88)', 336, 56) }]);
      if (kind === 'video')
        return setSlides([
          {
            type: 'video',
            sources: [{ src: URL.createObjectURL(new Blob()), type: 'video/webm' }],
            poster: await url('oklch(0.5109 0.0861 186.39)', 820, 560),
            controls: true,
          },
        ]);
      const video: Slide = {
        type: 'video',
        sources: [{ src: URL.createObjectURL(new Blob()), type: 'video/webm' }],
        poster: await url('oklch(0.5109 0.0861 186.39)', 820, 560),
        autoPlay: true,
        controls: true,
      };
      if (kind === 'series')
        return setSlides([
          { src: await url('oklch(0.5461 0.2152 262.88)', 820, 560) },
          { src: await url('oklch(0.5413 0.2466 293.01)', 360, 592) },
          video,
        ]);
      setSlides([
        { src: await url('oklch(0.5461 0.2152 262.88)', 820, 560) },
        { src: await url('oklch(0.5413 0.2466 293.01)', 360, 592) },
        { src: await url('oklch(0.5109 0.0861 186.39)', 820, 560) },
      ]);
    })();
  }, [kind]);
  return (
    <>
      <Page />
      {slides && <MediaLightbox slides={slides} index={index} onClose={() => {}} />}
    </>
  );
}

const meta = {
  title: 'Media viewer',
  component: Viewer,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Viewer>;
export default meta;
type Story = StoryObj<typeof meta>;

// The viewer is put on the page's root, not its body (MediaLightbox.tsx).
const screen = within(document.documentElement);
const prev = () => screen.queryByRole('button', { name: i18n.t('media.previous') });
const next = () => screen.queryByRole('button', { name: i18n.t('media.next') });
const count = (n: number, of: number) => `${n} ${i18n.t('media.of')} ${of}`;

/** M1: the first image: nothing on the left. */
export const First: Story = {
  args: { kind: 'images', index: 0 },
  play: async () => {
    await screen.findByText(count(1, 3), undefined, { timeout: 5000 });
    await waitFor(() => expect(next()).toBeVisible());
    await expect(prev()).toBeNull();
  },
};

/** M2: in the middle: both arrows. */
export const Middle: Story = {
  args: { kind: 'images', index: 1 },
  play: async () => {
    await screen.findByText(count(2, 3), undefined, { timeout: 5000 });
    await waitFor(() => expect(prev()).toBeVisible());
    await expect(next()).toBeVisible();
  },
};

/** M3: the last image: nothing on the right. */
export const Last: Story = {
  args: { kind: 'images', index: 2 },
  play: async () => {
    await screen.findByText(count(3, 3), undefined, { timeout: 5000 });
    await waitFor(() => expect(prev()).toBeVisible());
    await expect(next()).toBeNull();
  },
};

/** M4: a recorded comment's video. */
export const Video: Story = {
  args: { kind: 'video', index: 0 },
  play: async () => {
    await waitFor(() => expect(document.querySelector('.yarl__root video')).not.toBeNull());
  },
};

/** M5: only one, small: its real size, no arrow, no count. */
export const OnlyOne: Story = {
  args: { kind: 'one', index: 0 },
  play: async () => {
    await screen.findByRole('button', { name: i18n.t('card.close') }, { timeout: 5000 });
    await expect(prev()).toBeNull();
    await expect(next()).toBeNull();
    await expect(document.querySelector('.yarl__counter')).toBeNull();
  },
};

/** One series: the images, then the video, last ("3 of 3"), reached with the arrow. */
export const SeriesWithVideo: Story = {
  args: { kind: 'series', index: 1 },
  play: async ({ userEvent }) => {
    await screen.findByText(count(2, 3), undefined, { timeout: 5000 });
    await userEvent.click(next()!);
    await screen.findByText(count(3, 3));
    await waitFor(() =>
      expect(document.querySelector('.yarl__slide_current video')).not.toBeNull(),
    );
    await waitFor(() => expect(next()).toBeNull());
  },
};
