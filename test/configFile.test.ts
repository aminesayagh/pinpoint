import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromFile, toFile } from '../src/features/linear/configFile.ts';
import { SETTING } from '../src/lib/db.ts';

const rows = [
  { id: 'a', configuration_id: 'c', type: SETTING.issue_value, field: 'team', value: 't1' },
  { id: 'b', configuration_id: 'c', type: SETTING.issue_value, field: 'priority', value: 2 },
  { id: 'd', configuration_id: 'c', type: SETTING.issue_filter, field: 'label', value: 'l1' },
  { id: 'e', configuration_id: 'c', type: SETTING.title_template, value: '[first line]' },
];

test('a configuration goes to a file and back, without ids or the connection', () => {
  const file = toFile(rows);
  assert.doesNotMatch(file, /configuration_id|token|"id"/);
  assert.deepEqual(fromFile(file), [
    { type: SETTING.issue_value, field: 'team', value: 't1' },
    { type: SETTING.issue_value, field: 'priority', value: 2 },
    { type: SETTING.issue_filter, field: 'label', value: 'l1' },
    { type: SETTING.title_template, value: '[first line]' },
  ]);
});

test('another file is refused, and settings Pinpoint does not know are left out', () => {
  assert.throws(() => fromFile('{"settings": []}'), /isn't a Pinpoint configuration/);
  assert.throws(() => fromFile('not json'), /isn't a Pinpoint configuration/);
  const file = JSON.stringify({
    kind: 'pinpoint-configuration',
    version: 1,
    settings: [
      { type: 1, field: 'subscriber', value: 'u' },
      { type: 1, field: 'priority', value: 9 },
      { type: 7, value: 'x' },
      { type: 1, field: 'project', value: 'p' },
    ],
  });
  assert.deepEqual(fromFile(file), [{ type: 1, field: 'project', value: 'p' }]);
});

test('MAS-243: the other issue fields come in too, each checked', () => {
  const file = JSON.stringify({
    kind: 'pinpoint-configuration',
    version: 1,
    settings: [
      { type: 1, field: 'assignee', value: 'u1' },
      { type: 1, field: 'estimate', value: 3 },
      { type: 1, field: 'estimate', value: -1 },
      { type: 1, field: 'dueDate', value: '2027-01-15' },
      { type: 1, field: 'dueDate', value: 'soon' },
      { type: 1, field: 'milestone', value: 'm1' },
    ],
  });
  assert.deepEqual(fromFile(file), [
    { type: 1, field: 'assignee', value: 'u1' },
    { type: 1, field: 'estimate', value: 3 },
    { type: 1, field: 'dueDate', value: '2027-01-15' },
    { type: 1, field: 'milestone', value: 'm1' },
  ]);
});
