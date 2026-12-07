// Typed emoticons become emoji in the comment field, as in chat apps. ":)" and the like change as
// soon as they are typed; those ending with a letter (":D", ":P") wait for the next space, so a
// word that starts that way isn't changed. Only on their own: "http:/" or "a:)" stay as typed.
const NOW: Record<string, string> = {
  ':)': '🙂',
  ':-)': '🙂',
  ':(': '🙁',
  ':-(': '🙁',
  ';)': '😉',
  ';-)': '😉',
  ":'(": '😢',
};
const ON_SPACE: Record<string, string> = {
  ':D': '😄',
  ':-D': '😄',
  ':P': '😛',
  ':p': '😛',
  ':-P': '😛',
  ':o': '😮',
  ':O': '😮',
  ':|': '😐',
  ':/': '😕',
  '<3': '❤️', // "<3s" stays as typed
};

/** The text with the emoticon just typed before the caret turned into its emoji, if there is one. */
export function emoticonAt(text: string, caret: number) {
  const before = text.slice(0, caret);
  const spaced = /\s$/.test(before);
  const end = spaced ? caret - 1 : caret;
  const word = /(?:^|\s)(\S+)$/.exec(text.slice(0, end))?.[1];
  // A space only completes those waiting for it: a ":)" kept as typed stays.
  const emoji = word && (spaced ? ON_SPACE[word] : NOW[word]);
  if (!word || !emoji) return;
  const start = end - word.length;
  return {
    text: text.slice(0, start) + emoji + text.slice(end),
    caret: caret - word.length + emoji.length,
  };
}
