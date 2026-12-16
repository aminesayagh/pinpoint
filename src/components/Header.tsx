import { i18n } from '#i18n';
import { ChevronLeft } from 'lucide-react';
import { Show } from './Show';
import { IconButton } from './IconButton';
import type { ReactNode } from 'react';

/**
 * The shared header of the side panel (board: "Header box · shared").
 * header.page: back and a title; .subtitle: a second line; header.session: the session and
 * its status, with one action on the right.
 */
export function Header({
  title,
  subtitle,
  onBack,
  action,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onBack?: () => void;
  action?: ReactNode;
}) {
  return (
    <header className="flex min-h-12 items-center gap-2 border-b border-default pb-3">
      <Show when={onBack} as="span" className="flex">
        {(back) => (
          <IconButton label={i18n.t('common.back')} onPress={back}>
            <ChevronLeft size={16} />
          </IconButton>
        )}
      </Show>
      <div className="mr-auto flex min-w-0 flex-col">
        <h1 className="flex items-center gap-2 truncate text-base font-semibold">{title}</h1>
        <Show when={subtitle} as="p" className="truncate text-xs text-muted">
          {subtitle}
        </Show>
      </div>
      {action}
    </header>
  );
}
