/**
 * Tells whoever runs the server something, at the address they gave: a Discord webhook, or a Telegram
 * bot's sendMessage with the chat to write to (https://api.telegram.org/bot<token>/sendMessage?chat_id=<id>).
 * The address is read only when there's something to say, so a mistake in it can't stop the links working.
 * `look` is an address to open from it: a button on Telegram, a link with no preview on Discord. `button` is what it says.
 */
export const teller = (address: string) => async (message: string, look?: string, button = 'Look at the reports'): Promise<void> => {
  const to = new URL(address);
  let body: Record<string, unknown> = { content: look ? `${message}\n${button}: <${look}>` : message, allowed_mentions: { parse: [] } };
  if (to.hostname === 'api.telegram.org') {
    // What follows the ? goes in the message instead, where Telegram reads everything from one place.
    body = { ...Object.fromEntries(to.searchParams), text: message, link_preview_options: { is_disabled: true }, ...(look ? { reply_markup: { inline_keyboard: [[{ text: button, url: look }]] } } : {}) };
    to.search = '';
  }
  const answer = await fetch(to, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!answer.ok) throw new Error(`Telling failed: ${answer.status}`);
};
