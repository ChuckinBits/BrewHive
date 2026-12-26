import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { teller } from './tell.ts';

/** Stands in for the internet, and keeps what was sent. */
const listen = (t: TestContext, status = 200) => {
  const sent: { to: string; body: unknown }[] = [];
  t.mock.method(globalThis, 'fetch', async (to: URL, init: RequestInit) => {
    sent.push({ to: String(to), body: JSON.parse(String(init.body)) });
    return new Response(null, { status });
  });
  return sent;
};

test('tells a Discord channel, pinging nobody', async (t) => {
  const sent = listen(t);
  await teller('https://discord.com/api/webhooks/1/abc?thread_id=5')('Reported');
  assert.deepEqual(sent, [{ to: 'https://discord.com/api/webhooks/1/abc?thread_id=5', body: { content: 'Reported', allowed_mentions: { parse: [] } } }]);
});

test('tells a Telegram chat, with no preview of the link', async (t) => {
  const sent = listen(t);
  // text=hello is left over from trying the address in a browser.
  await teller('https://api.telegram.org/bot1:abc/sendMessage?chat_id=-100200&text=hello')('Reported');
  assert.deepEqual(sent, [{ to: 'https://api.telegram.org/bot1:abc/sendMessage', body: { chat_id: '-100200', text: 'Reported', link_preview_options: { is_disabled: true } } }]);
});

test('says when a message didn’t arrive, without giving the address away', async (t) => {
  listen(t, 401);
  await assert.rejects(teller('https://api.telegram.org/bot1:abc/sendMessage?chat_id=1')('Reported'), (e: Error) => /401/.test(e.message) && !e.message.includes('abc'));
});

test('a mistyped address only matters once there’s something to say', async () => {
  const tell = teller('not an address');
  await assert.rejects(tell('Reported'));
});

test('gives an address to open: a button on Telegram, a link with no preview on Discord', async (t) => {
  const sent = listen(t);
  await teller('https://api.telegram.org/bot1:abc/sendMessage?chat_id=1')('Reported', 'https://links.example.com/look/x');
  await teller('https://discord.com/api/webhooks/1/abc')('Reported', 'https://links.example.com/look/x');
  assert.deepEqual((sent[0].body as { reply_markup: unknown }).reply_markup, { inline_keyboard: [[{ text: 'Look at the reports', url: 'https://links.example.com/look/x' }]] });
  assert.equal((sent[1].body as { content: string }).content, 'Reported\nLook at the reports: <https://links.example.com/look/x>');
  await teller('https://api.telegram.org/bot1:abc/sendMessage?chat_id=1')('30 likes', 'https://links.example.com/look/x', 'Look at the likes');
  assert.match(JSON.stringify(sent[2].body), /"text":"Look at the likes"/);
});
