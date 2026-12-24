import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createAI, BudgetError, verdict } from '../src/ai.js';

const reply = (choice, usage = { prompt_tokens: 1000, completion_tokens: 10 }) => async () => new Response(JSON.stringify({ choices: [choice], usage }));

test('decide adds up yes and no spellings', async () => {
  const lp = (token, p) => ({ token, logprob: Math.log(p) });
  const ai = createAI({ key: 'k', db: openDb(':memory:'), fetch: reply({ logprobs: { content: [{ top_logprobs: [lp('Yes', 0.5), lp(' yes', 0.4), lp('No', 0.1)] }] } }) });
  const p = await ai.decide('research', 'q?', 't');
  assert.ok(Math.abs(p - 0.9) < 1e-9);
  assert.equal(verdict(p), 'yes'); assert.equal(verdict(0.5), 'unsure');
});

test('the budget stops a call before it is sent', async () => {
  const db = openDb(':memory:'); let sent = 0;
  const ai = createAI({ key: 'k', db, fetch: () => { sent++; return reply({ message: { content: '{}' } })(); } });
  await ai.json('visitors', 's', 'u', {});
  assert.ok(db.spent('visitors') > 0);
  db.addSpend('visitors', 0.1);
  await assert.rejects(ai.json('visitors', 's', 'u', {}), BudgetError);
  db.addSpend('other', 24);
  await assert.rejects(ai.json('research', 's', 'u', {}), BudgetError);
  assert.equal(sent, 1);
});

test('a lost reply counts as the worst case', async () => {
  const db = openDb(':memory:');
  const ai = createAI({ key: 'k', db, fetch: async () => { throw new Error('cut'); } });
  await assert.rejects(ai.json('research', 's', 'u', {}));
  assert.ok(db.spent('research') > 0.0008);
});

test('research leaves the reserve for visitors', async () => {
  const db = openDb(':memory:'), fetch = async () => Response.json({ choices: [{ message: { content: '{}' } }], usage: {} });
  const ai = createAI({ key: 'k', db, fetch }); db.addSpend('research', 19, '2026-01-01');
  await assert.rejects(ai.json('research', 's', 't', {}), BudgetError);
  assert.deepEqual(await ai.json('visitors', 's', 't', {}), {});
});
