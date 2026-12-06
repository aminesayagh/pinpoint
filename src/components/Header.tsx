import { ChevronLeft } from 'lucide-react';
import { Button } from '@heroui/react';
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
      {onBack && (
        <Button isIconOnly size="sm" variant="ghost" aria-label="Back" onPress={onBack}>
          <ChevronLeft size={16} />
        </Button>
      )}
      <div className="mr-auto flex min-w-0 flex-col">
        <h1 className="flex items-center gap-2 truncate text-base font-semibold">{title}</h1>
        {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}
