// The pages in the chat (design: Pages and filter, D01 to D08): a gray line with the page's name
// before its messages, and from the second page, a filter on the tabs' line to show one page only.
import { i18n } from '#i18n';
import { Check, ListFilter } from 'lucide-react';
import { IconButton } from '@/components/IconButton';
import {
  Autocomplete,
  Dropdown,
  Header,
  Label,
  SearchField,
  Separator,
  useFilter,
} from '@/components/ui';
import { TextLink } from './Message';

/** "Checkout", or "Checkout · Phone": what follows was said on this page. */
export const PageDivider = ({ name }: { name: string }) => (
  <div className="flex items-center gap-medium text-xs text-muted">
    <Separator className="w-auto min-w-0 flex-1" />
    <h3 className="max-w-65 truncate">{name}</h3>
    <Separator className="w-auto min-w-0 flex-1" />
  </div>
);

// The caret and the gray row show where the keyboard is: no ring in so small a list.
const searchClass =
  'border-0 bg-default shadow-none data-focus-within:bg-default data-focus-within:ring-0 data-focus-within:ring-offset-0 data-hovered:not-data-focus-within:bg-default';

/** All the pages: a key no page has. */
const ALL = '';

/** The filter's icon and its list, searched by name. Not shown with a single page. */
export function PageFilter({
  pages,
  only,
  onOnly,
}: {
  pages: { id: string; name: string }[];
  /** The page shown alone. */
  only?: string;
  onOnly: (id?: string) => void;
}) {
  const { contains } = useFilter({ sensitivity: 'base' });
  if (pages.length < 2) return null;
  // "All pages" has no text to search: letters typed find pages only.
  const item = (id: string, name: string, text = name) => (
    <Dropdown.Item
      key={id}
      id={id}
      textValue={text}
      aria-label={name}
      className="data-focus-visible:shadow-none data-focus-visible:ring-0 data-focus-visible:ring-offset-0"
    >
      <Label className="truncate">{name}</Label>
      {id === (only ?? ALL) && <Check size={12} className="ml-auto" />}
    </Dropdown.Item>
  );
  return (
    <Dropdown>
      <IconButton label={i18n.t('chat.filter')}>
        <ListFilter size={16} />
      </IconButton>
      <Dropdown.Popover placement="bottom end" className="w-55 rounded-(--pp-radius-card) p-tiny">
        <Header>{i18n.t('chat.showFrom')}</Header>
        <Autocomplete filter={contains}>
          <SearchField
            autoFocus
            fullWidth
            aria-label={i18n.t('chat.searchPage')}
            className="pb-tiny"
          >
            <SearchField.Group className={searchClass}>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder={i18n.t('chat.searchPage')} className="px-small" />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <div className="scroll-box -mx-tiny -mb-tiny">
            <Dropdown.Menu
              aria-label={i18n.t('chat.showFrom')}
              className="scroller max-h-55 overflow-y-auto px-tiny pt-0 pb-tiny"
              onAction={(id) => onOnly(id === ALL ? undefined : String(id))}
              renderEmptyState={() => (
                <p className="px-small pt-1.5 pb-2.5 text-muted">{i18n.t('chat.noPage')}</p>
              )}
            >
              {[item(ALL, i18n.t('chat.allPages'), ' '), ...pages.map((p) => item(p.id, p.name))]}
            </Dropdown.Menu>
          </div>
        </Autocomplete>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** Above the messages while one page is shown alone. */
export const OnlyPage = ({ name, onAll }: { name: string; onAll: () => void }) => (
  <div className="flex items-baseline gap-medium text-sm">
    <span className="min-w-0 flex-1 truncate text-muted">{i18n.t('chat.only', [name])}</span>
    <TextLink className="flex-none" onPress={onAll}>
      {i18n.t('chat.showAll')}
    </TextLink>
  </div>
);
