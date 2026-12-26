import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  asksAi,
  withoutAi,
  insertMention,
  matching,
  mentionAt,
  withMentions,
  type Member,
} from '../src/features/board/mentions.ts';

const sara: Member = {
  id: '1',
  name: 'Sara Benali',
  displayName: 'sara',
  url: 'https://linear.app/w/profiles/sara',
};
const samir: Member = {
  id: '2',
  name: 'Samir Haddad',
  displayName: 'samir.h',
  url: 'https://linear.app/w/profiles/samir.h',
};
const omar: Member = {
  id: '3',
  name: 'Omar Sabri',
  displayName: 'omar',
  url: 'https://linear.app/w/profiles/omar',
};
const team = [omar, sara, samir];

test('"@sa" lists the members whose username or a name starts with it', () => {
  const text = 'Ask @sa';
  const at = mentionAt(text, text.length);
  assert.deepEqual(at, { start: 4, query: 'sa' });
  assert.deepEqual(
    matching(team, at!.query).map((m) => m.id),
    ['3', '1', '2'],
    'Omar Sabri too',
  );
  assert.equal(mentionAt('mail me@sa', 10), undefined, 'an @ inside a word is no mention');
  assert.equal(mentionAt('@sa done', 8), undefined, 'a space ends it');
});

test('picking inserts "@username " and puts the caret after it', () => {
  const r = insertMention('Ask @sa about it', { start: 4 }, 7, sara);
  assert.deepEqual(r, { text: 'Ask @sara about it', caret: 10 });
});

test('at sending, a member\'s "@username" becomes their profile link; others stay', () => {
  assert.equal(
    withMentions('@sara and @samir.h. Not @nobody, not me@sara.', team),
    'https://linear.app/w/profiles/sara and https://linear.app/w/profiles/samir.h. Not @nobody, not me@sara.',
  );
});

test('a name followed by an apostrophe or a slash stays text; picking replaces the whole word', () => {
  assert.equal(withMentions('@sara’s team, @sara/@omar', team), '@sara’s team, @sara/@omar');
  assert.equal(withMentions("@sara's team", team), "@sara's team");
  assert.deepEqual(insertMention('Ask @sara about', { start: 4 }, 7, samir), {
    text: 'Ask @samir.h about',
    caret: 13,
  });
});

test('"@AI" asks the AI, whatever its case, and leaves her own words', () => {
  assert.ok(asksAi('Is it clear? @AI') && asksAi('@ai is it clear?') && asksAi('Clear, @AI?'));
  assert.ok(!asksAi('@Aicha is it clear?') && !asksAi('me@ai'));
  assert.equal(withoutAi('Is it @AI clear?'), 'Is it clear?');
  assert.equal(withoutAi('@AI ').trim(), '');
  assert.equal(withoutAi('@Aicha'), '@Aicha');
});
