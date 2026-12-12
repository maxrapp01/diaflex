import test from 'node:test';
import assert from 'node:assert/strict';
import { recipientFor } from '../src/notes/recipient.ts';

const chat = (sessionId, name) => ({ sessionId, name, alive: true });
const first = chat('abc-123456', 'Drawings');
const second = chat('xyz-987654', 'Answers');

test('only active listeners are offered and one active chat is named automatically', () => {
  const inactive = { ...second, alive: false };
  assert.equal(recipientFor([inactive]).label, 'Next listener');
  assert.equal(recipientFor([first, inactive]).label, 'Drawings');
  assert.equal(recipientFor([first, inactive]).target.id, first.sessionId);
});

test('multiple listeners require a choice and losing that choice does not select a different chat', () => {
  assert.equal(recipientFor([first, second]).needsChoice, true);
  assert.equal(recipientFor([first, second], second.sessionId).target.id, second.sessionId);
  assert.equal(recipientFor([first], second.sessionId).needsChoice, true);
  const duplicate = recipientFor([first, { ...second, name: first.name }]);
  assert.notEqual(duplicate.choices[0].label, duplicate.choices[1].label);
});
