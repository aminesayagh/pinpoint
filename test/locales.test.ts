// MAS-302: every English text has its French one, and no French text is left over.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateChromeMessages, parseMessagesFile } from '@wxt-dev/i18n/build';

const keys = async (lang: string) =>
  Object.keys(generateChromeMessages(await parseMessagesFile(`src/locales/${lang}.yml`))).sort();

test('the French list has exactly the keys of the English one', async () => {
  assert.deepEqual(await keys('fr'), await keys('en'));
});
