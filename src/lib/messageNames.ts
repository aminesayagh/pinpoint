// The name of every message between the extension's parts, in one place: the message types
// (messages.ts) and every sender and listener use these, never the text itself.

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
} as const;

/** What every recorder message's name starts with: the recorder answers only those. */
export const RECORDER_PREFIX = 'pinpoint:rec-';
