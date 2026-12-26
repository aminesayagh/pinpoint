import type { ReactNode } from 'react';

/**
 * The part of a side panel's screen that scrolls: what is above and under it stays in place. As
 * wide as the panel, its bar in the right margin, so the content keeps its width with or without.
 */
export const PanelScroll = ({ children }: { children: ReactNode }) => (
  <div className="scroll-box -mx-medium flex min-h-0 flex-1 flex-col">
    {/* On the right, 4 px and the bar's 8: the same 12 as on the left. */}
    <div className="scroller min-h-0 flex-1 overflow-y-auto py-large pr-tiny pl-medium [scrollbar-gutter:stable]">
      {children}
    </div>
  </div>
);
