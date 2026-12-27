import { i18n } from '#i18n';
import { Circle, Pause, Play } from 'lucide-react';
import { IconButton } from '@/components/IconButton';
import { Button, tv } from '@/components/ui';
import type { useRecording } from './useRecording';

/** The time: gray while it doesn't record. */
const timerClass = tv({
  base: 'tabular-nums',
  variants: { paused: { true: 'text-muted', false: '' } },
});

/**
 * UC-51, in the session header: one button records the tab, pauses and resumes. While it runs, it
 * shows only the time and its icon (MAS-229). Sending the session stops it.
 */
export function RecordButton({
  recording: r,
  isDisabled,
}: {
  recording: ReturnType<typeof useRecording>;
  isDisabled: boolean;
}) {
  if (!r.recording)
    return (
      <IconButton
        label={i18n.t('recording.tab')}
        isDisabled={isDisabled || r.busy}
        onPress={r.start}
      >
        <Circle size={16} fill="currentColor" />
      </IconButton>
    );
  return (
    <Button
      size="sm"
      variant="secondary"
      aria-label={`${r.held ? i18n.t('toolkit.recResume') : i18n.t('toolkit.recPause')}, ${r.time}`}
      onPress={r.held ? r.resume : r.pause}
    >
      {r.held ? <Play size={16} fill="currentColor" /> : <Pause size={16} fill="currentColor" />}
      {/* Gray while it doesn't record: paused, or on a site that isn't allowed. */}
      <span role="timer" className={timerClass({ paused: r.paused })}>
        {r.time}
      </span>
    </Button>
  );
}
