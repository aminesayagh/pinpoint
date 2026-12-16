// The tests run in plain Node, without Chrome: its i18n.getMessage reads the English list here,
// so the modules under test say what the extension says in English (MAS-302).
import { generateChromeMessages, parseMessagesFile } from '@wxt-dev/i18n/build';

const messages = generateChromeMessages(await parseMessagesFile('src/locales/en.yml'));
const g = globalThis as { chrome?: object };
g.chrome = {
  ...g.chrome,
  i18n: {
    getMessage: (key: string, subs: string[] = []) =>
      messages[key]?.message.replace(/\$(\d)/g, (_, i: string) => subs[Number(i) - 1] ?? '') ?? '',
  },
};
