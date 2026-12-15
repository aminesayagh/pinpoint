import { Crop, Plus, SquareDashedMousePointer, Video } from 'lucide-react';
import { Show } from '@/components/Show';
import { IconButton } from '@/components/IconButton';
import { Dropdown, Label } from '@heroui/react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { CaptureMode } from '@/lib/messages';
import { contextComment } from '@/lib/store';
import { reachPage } from '@/lib/sites';
import { RECORDING_ENABLED } from '@/lib/recorder';
import { RecordButton } from './RecordButton';
import { useRecording } from './useRecording';

/**
 * The side panel's way into a comment: + next to the comments' filter (UC-11), and the tab
 * recording in the header (MAS-229). The comment itself is made by the toolkit on the page
 * (useCapture), which also works with the panel closed (MAS-289): + only asks it to start.
 */
export function Capture({
  sessionId,
  allowed,
  paused = false,
  actions,
  addSlot,
}: {
  sessionId: string;
  allowed: boolean;
  paused?: boolean;
  /** Where the header keeps the session's actions: the record button goes there. */
  actions?: HTMLElement | null;
  /** Next to the comments' filter: + goes there. */
  addSlot?: HTMLElement | null;
}) {
  const [error, setError] = useState<string>();
  const recording = useRecording(sessionId, paused);

  async function addComment(mode: CaptureMode) {
    setError(undefined);
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !(await reachPage(tab).catch(() => false)))
      return setError(
        'Pinpoint needs access to this site. Open a website and allow it when Chrome asks.',
      );
    await contextComment.setValue({ at: Date.now(), tabId: tab.id, mode });
  }

  return (
    <>
      {addSlot &&
        createPortal(
          // The three ways to start a comment, as in the toolkit.
          <Dropdown>
            <IconButton label="Add a comment" isDisabled={!allowed || paused}>
              <Plus size={16} />
            </IconButton>
            <Dropdown.Popover placement="bottom end">
              <Dropdown.Menu onAction={(k) => void addComment(k as CaptureMode)}>
                <Dropdown.Item id="area" textValue="Draw over what needs a change">
                  <Crop size={16} />
                  <Label>Draw over what needs a change</Label>
                </Dropdown.Item>
                <Dropdown.Item id="element" textValue="Select a page element">
                  <SquareDashedMousePointer size={16} />
                  <Label>Select a page element</Label>
                </Dropdown.Item>
                <Dropdown.Item id="record" textValue="Record a box of the page">
                  <Video size={16} />
                  <Label>Record a box of the page</Label>
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>,
          addSlot,
        )}
      {RECORDING_ENABLED &&
        actions &&
        createPortal(
          <RecordButton recording={recording} isDisabled={!allowed || paused} />,
          actions,
        )}
      <Show when={recording.error ?? error} as="p" role="alert" className="text-sm text-danger">
        {(message) => message}
      </Show>
    </>
  );
}
