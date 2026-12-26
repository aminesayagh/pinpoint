import type { ReactNode } from 'react';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';
import { i18n } from '#i18n';
import { PanelScroll } from '@/components/PanelScroll';
import type { PanelTab } from '@/lib/store';

// The chosen tab is underlined, the other muted. As much border above as below: the words stay
// in the middle of the line, level with its buttons.
const tab =
  'flex cursor-default items-center border-y-2 border-transparent text-sm text-muted outline-none data-[focus-visible]:ring-2 data-[selected]:border-b-foreground data-[selected]:text-foreground';

/**
 * A session's tabs, Comments and Chat (the design's Tab bar). On the right of their line, the
 * Comments tab's own buttons, which place themselves there: its filter, then +. The tabs stay in
 * place: what is in them scrolls.
 */
export function SessionTabs({
  selected,
  onSelect,
  onFilterSlot,
  onAddSlot,
  chatActions,
  comments,
  commentsFooter,
  chat,
}: {
  selected: PanelTab;
  onSelect: (tab: PanelTab) => void;
  onFilterSlot: (el: HTMLElement | null) => void;
  onAddSlot?: (el: HTMLElement | null) => void;
  /** The Chat tab's own button, in the same place: its filter by page. */
  chatActions?: ReactNode;
  comments: ReactNode;
  /** Under the comments, always in view. */
  commentsFooter?: ReactNode;
  chat: ReactNode;
}) {
  return (
    <Tabs
      selectedKey={selected}
      onSelectionChange={(k) => onSelect(k as PanelTab)}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex h-10 flex-none items-center justify-between border-b border-border">
        {/* 1 px over the line's border, which the chosen tab's underline covers. */}
        <TabList aria-label={i18n.t('panel.tabs')} className="flex h-10 gap-large self-start">
          <Tab id="comments" className={tab}>
            {i18n.t('panel.comments')}
          </Tab>
          <Tab id="chat" className={tab}>
            {i18n.t('panel.chat')}
          </Tab>
        </TabList>
        {selected === 'comments' && (
          <div className="flex items-center">
            <div ref={onFilterSlot} className="flex" />
            <div ref={onAddSlot} className="flex" />
          </div>
        )}
        {selected === 'chat' && chatActions}
      </div>
      <TabPanel id="chat" className="flex min-h-0 flex-1 flex-col outline-none">
        <PanelScroll>{chat}</PanelScroll>
      </TabPanel>
      <TabPanel id="comments" className="flex min-h-0 flex-1 flex-col outline-none">
        <PanelScroll>{comments}</PanelScroll>
        {commentsFooter}
      </TabPanel>
    </Tabs>
  );
}
