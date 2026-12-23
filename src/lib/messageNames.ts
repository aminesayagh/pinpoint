// Every 'pinpoint:…' name, in one place: the message types (messages.ts), every sender and listener,
// and the session name list's option use these, never the text itself.

export const MSG = {
  // Extension → page script (ToPage)
  selectStart: 'pinpoint:select-start',
  selectStop: 'pinpoint:select-stop',
  compose: 'pinpoint:compose',
  composeClose: 'pinpoint:compose-close',
  recBox: 'pinpoint:rec-box',
  recBoxEnd: 'pinpoint:rec-box-end',
  ping: 'pinpoint:ping',
  pins: 'pinpoint:pins',
  reveal: 'pinpoint:reveal',
  siteRemoved: 'pinpoint:site-removed',
  readScreen: 'pinpoint:read-screen',
  pictureTaken: 'pinpoint:picture-taken',
  describeParts: 'pinpoint:describe-parts',
  // Page script and frames → extension (FromPage)
  recBoxCmd: 'pinpoint:rec-box-cmd',
  here: 'pinpoint:here',
  selected: 'pinpoint:selected',
  selectCancelled: 'pinpoint:select-cancelled',
  composeArea: 'pinpoint:compose-area',
  area: 'pinpoint:area',
  composeSave: 'pinpoint:compose-save',
  composeCancel: 'pinpoint:compose-cancel',
  shortcut: 'pinpoint:shortcut',
  composeWritten: 'pinpoint:compose-written',
  panelClose: 'pinpoint:panel-close',
  step: 'pinpoint:step',
  log: 'pinpoint:log',
  // Side panel and background → recorder (ToRecorder)
  recStart: 'pinpoint:rec-start',
  recPause: 'pinpoint:rec-pause',
  recResume: 'pinpoint:rec-resume',
  recStop: 'pinpoint:rec-stop',
  recState: 'pinpoint:rec-state',
  // Recorder and background → side panel (FromRecorder)
  recordingEnded: 'pinpoint:recording-ended',
  recordingStarted: 'pinpoint:recording-started',
  // Side panel → background (FromPanel)
  runAgent: 'pinpoint:run-agent',
} as const;

/** What every recorder message's name starts with: the recorder answers only those. */
export const RECORDER_PREFIX = 'pinpoint:rec-';

/** The "Name it …" option's id in the session name list: never an issue's id. */
export const NAME_OPTION = 'pinpoint:name';
