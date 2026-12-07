import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSecret } from '../src/features/selection/trail.ts';

test('password and card fields keep their value out of the trail', () => {
  const field = (f: Partial<Parameters<typeof isSecret>[0]>) =>
    isSecret({ type: 'text', autocomplete: '', name: '', id: '', ...f });
  assert.equal(field({ type: 'password' }), true);
  assert.equal(field({ autocomplete: 'cc-number' }), true);
  assert.equal(field({ name: 'card_cvc' }), true);
  assert.equal(field({ name: 'email', autocomplete: 'email' }), false);
});
