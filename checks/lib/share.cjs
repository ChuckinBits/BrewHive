// Getting around in Share, for the checks that use it: its two tabs, the list of places, and the
// choices behind What's included.
const LABELS = { Messages: 'Messages, WhatsApp, Signal, Telegram' };

module.exports = (p) => {
  const tab = (name) => p.getByRole('group', { name: 'Share as' }).getByRole('button', { name, exact: true });
  const place = p.getByLabel('Format for');
  const sheet = p.getByRole('dialog', { name: 'What’s included' });
  const row = p.getByRole('button', { name: /^What’s included/ });
  /** Opens What's included, does something there, and closes it. */
  const included = async (what) => {
    await row.click();
    const answer = await what(sheet);
    await sheet.getByRole('button', { name: 'Done' }).click();
    return answer;
  };
  const toggle = (name) => sheet.getByRole('switch', { name });
  return {
    tab,
    place,
    sheet,
    row,
    included,
    /** Goes to Post, for a place by its name. */
    to: async (name) => {
      await tab('Post').click();
      await place.selectOption({ label: LABELS[name] || name });
    },
    /** The place it's on. */
    at: () => place.evaluate((el) => el.selectedOptions[0].label),
    flip: (name) => included(() => toggle(name).click()),
    isOn: (name) => included(async () => (await toggle(name).getAttribute('aria-checked')) === 'true'),
    /** Whether What's included has the switch. */
    offers: (name) => included(async () => (await toggle(name).count()) === 1),
    /** A choice by its button, such as On the card. */
    choose: (name) => included(() => sheet.getByRole('button', { name, exact: true }).click()),
  };
};
