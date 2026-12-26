// "Scroll" (#184): the variations of the design, the Scroll board. The bar and the shadows are
// CSS (ui/theme/scrollbar.css); the mouse over the bar (SB6) is to try by hand.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef } from 'react';
import { expect, waitFor } from 'storybook/test';
import { useImageInput } from '@/features/feedback/PastedImages';
import { Message } from '@/features/chat/Message';
import { MessageField } from '@/features/chat/MessageField';
import { StoryCard } from '@/features/chat/StoryCard';
import { Board } from '../../../.storybook/Board';
import { clients, meriam, now, withProblems } from '../../../.storybook/chatFakes';
import { SessionTabs } from './SessionTabs';

/** The chat as the panel shows it, scrolled `at` a part of the way (1: the end). */
function Panel({ at, few }: { at: number; few?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const images = useImageInput();
  useEffect(() => {
    const el = box.current!.querySelector('.scroller')!;
    el.scrollTop = at * (el.scrollHeight - el.clientHeight);
  }, [at]);
  return (
    <div ref={box} className="-m-medium flex h-130 flex-col px-medium pt-medium">
      <SessionTabs
        selected="chat"
        onSelect={() => {}}
        onFilterSlot={() => {}}
        comments={null}
        chat={
          <div className="flex flex-col gap-large">
            <Message from={{ user: meriam }} at={now()} text="Is the delivery fee right?" />
            <Message from="ai" at={now()} text="3 wrong prices on this page." />
            {!few && (
              <>
                <Message from={{ user: meriam }} at={now()} text="Buy running shoes in size 42" />
                <Message
                  from={{ client: clients[0]! }}
                  at={now()}
                  text="5 things got in my way."
                  wide={
                    <StoryCard
                      steps={withProblems((c) => c)}
                      onOpen={() => {}}
                      onSee={() => {}}
                      onValidate={() => {}}
                    />
                  }
                />
              </>
            )}
          </div>
        }
      />
      <div className="-mx-medium bg-surface p-medium">
        <MessageField
          text=""
          setText={() => {}}
          images={images}
          clients={clients}
          onTag={() => {}}
          onNewClient={() => {}}
          stories={[]}
          onStory={() => {}}
          onNewStory={() => {}}
          onDetach={() => {}}
          onSend={() => {}}
        />
      </div>
    </div>
  );
}

const meta = {
  title: 'Side panel/Scroll',
  component: Board,
  parameters: { layout: 'fullscreen' },
  args: {
    sections: [
      {
        title: 'The chat',
        rows: [
          [
            { code: 'SB1', label: 'at the top: more below', view: <Panel at={0} /> },
            { code: 'SB2', label: 'in the middle: more on both sides', view: <Panel at={0.5} /> },
            { code: 'SB3', label: 'at the end: more above', view: <Panel at={1} /> },
            { code: 'SB4', label: 'all is visible: nothing', view: <Panel at={0} few /> },
          ],
        ],
      },
    ],
  },
} satisfies Meta<typeof Board>;
export default meta;

/** A shadow only on a side where something is hidden. */
export const AllVariations: StoryObj<typeof meta> = {
  play: async () => {
    const shadows = (code: string) =>
      ['::before', '::after'].map((side) =>
        Number(
          getComputedStyle(document.querySelector(`[data-testid="${code}"] .scroll-box`)!, side)
            .opacity,
        ),
      );
    await waitFor(async () => {
      await expect(shadows('SB1')).toEqual([0, 1]);
      await expect(shadows('SB2')).toEqual([1, 1]);
      await expect(shadows('SB3')).toEqual([1, 0]);
      await expect(shadows('SB4')).toEqual([0, 0]);
    });
  },
};
