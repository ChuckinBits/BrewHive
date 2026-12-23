/** Posts to a Discord channel through its webhook. The link is all it says: what the reporter wrote stays in the database. */
export const discord = (webhook: string) => async (message: string): Promise<void> => {
  const answer = await fetch(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: message, allowed_mentions: { parse: [] } }),
    signal: AbortSignal.timeout(5000),
  });
  if (!answer.ok) throw new Error(`The webhook answered ${answer.status}`);
};
