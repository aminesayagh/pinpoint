import { Circle, Pause } from 'lucide-react';
import { Button } from '@heroui/react';
import type { useRecording } from './useRecording';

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
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        aria-label="Record this tab"
        isDisabled={isDisabled || r.busy}
        onPress={r.start}
      >
        <Circle size={16} fill="currentColor" />
      </Button>
    );
  return (
    <Button
      size="sm"
      variant="secondary"
      aria-label={r.held ? `Resume the recording, ${r.time}` : `Pause the recording, ${r.time}`}
      onPress={r.held ? r.resume : r.pause}
    >
      {r.held ? <Circle size={16} fill="currentColor" /> : <Pause size={16} />}
      {/* Gray while it doesn't record: paused, or on a site that isn't allowed. */}
      <span role="timer" className={`tabular-nums ${r.paused ? 'text-muted' : ''}`}>
        {r.time}
      </span>
    </Button>
  );
}
