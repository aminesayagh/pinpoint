import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  matching,
  memberSerializer,
  withMentions,
  type Member,
} from '../src/features/linear/mentions.ts';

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
  assert.deepEqual(
    matching(team, 'sa').map((m) => m.id),
    ['3', '1', '2'],
    'Omar Sabri too',
  );
});

test('the comment field keeps "@username" as plain text; only members are mentions', () => {
  const s = memberSerializer(team);
  assert.equal(s.insert({ id: 'samir.h' }), '@samir.h', 'picking writes the plain username');
  assert.deepEqual(
    s.findAll('Ask @sara, @nobody and @samir.h. Not me@sara.').map((m) => [m.index, m.markup]),
    [
      [4, '@sara'],
      [23, '@samir.h'],
    ],
    'members only, punctuation left out, no mention inside a word',
  );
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
});
