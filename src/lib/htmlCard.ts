// The share card as HTML, for a website or an email: the name and its numbers, the ingredients, the
// steps, and a button that adds the recipe to someone's BrewHive. Every style is written on its own
// element and nothing is loaded from anywhere, so it looks the same wherever it's pasted and tells no
// one who's reading it. Email apps drop drawings and most layout, so the email one keeps to what they show.

import { ratingText, stepsOf, type ShareFacts, type ShareOptions } from './share.ts';

const COLORS = {
  light: { bg: '#fffcf5', ink: '#2a1f14', muted: '#6b5b48', line: '#e6d8c0', head: '#8a5000' },
  dark: { bg: '#17110b', ink: '#f6ebda', muted: '#b8a68e', line: '#3a2d20', head: '#f2b95e' },
} as const;

export interface HtmlCardInput {
  facts: ShareFacts;
  options: ShareOptions;
  theme: keyof typeof COLORS;
  /** The recipe's color, for the band along the top. */
  color: string;
  /** The drawing as SVG, or '' for none (as in an email). */
  art: string;
}

/** Text as HTML shows it, whatever is in it. */
export const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function htmlCard({ facts, options, theme, color, art }: HtmlCardInput): string {
  const c = COLORS[theme];
  const band = /^#[0-9a-f]{6}$/i.test(color) ? color : '#f0a83a';
  const stat = (label: string) => facts.stats.find((s) => s.label === label)?.value;
  const stats = [stat('OG') && stat('FG') ? `OG ${stat('OG')} → FG ${stat('FG')}` : '', ...facts.stats.filter((s) => !(stat('OG') && stat('FG') && (s.label === 'OG' || s.label === 'FG'))).map((s) => (s.label.startsWith('ABV') ? `${s.value} ${s.label}` : `${s.label} ${s.value}`))].filter(Boolean).join(' · ');
  const heading = (text: string) => `<div style="font-weight:bold;color:${c.head}">${escapeHtml(text)}</div>`;
  const list = (tag: 'ul' | 'ol', items: string[]) => `<${tag} style="margin:4px 0 14px;padding-left:22px">${items.map((i) => `<li style="margin:0 0 2px">${escapeHtml(i)}</li>`).join('')}</${tag}>`;
  const lines = (text: string) => escapeHtml(text).replace(/\n/g, '<br>');
  const steps = stepsOf(facts, options);
  const body = [
    stats && `<div style="font-weight:bold;margin-bottom:12px">${escapeHtml(stats)}</div>`,
    facts.details.length && `<div style="color:${c.muted};margin-bottom:12px">${facts.details.map(escapeHtml).join('<br>')}</div>`,
    options.rating && facts.rating != null && `<div style="margin-bottom:12px">${escapeHtml(ratingText(facts.rating))}</div>`,
    ...(facts.ingredientStages.length
      ? facts.ingredientStages.map((s) => heading(`${s.label} ingredients`) + list('ul', s.items))
      : facts.ingredients.length
        ? [heading('Ingredients') + list('ul', facts.ingredients)]
        : []),
    steps.length && heading('Steps') + list('ol', steps),
    options.notes && facts.notes && heading('Notes') + `<div style="margin:4px 0 14px">${lines(facts.notes)}</div>`,
    options.link && `<a href="${escapeHtml(options.link)}" style="display:inline-block;margin:2px 0 12px;background:#f0a83a;color:#2a1f14;font-weight:bold;text-decoration:none;padding:10px 18px;border-radius:10px">Add to BrewHive</a>`,
    `<div style="font-size:12px;color:${c.muted}">${options.by ? `Shared by ${escapeHtml(options.by)} · ` : ''}Made with <a href="https://brewhive.app" style="color:${c.muted}">BrewHive</a></div>`,
  ].filter(Boolean);
  return [
    `<div style="max-width:480px;border:1px solid ${c.line};border-top:8px solid ${band};border-radius:16px;background:${c.bg};color:${c.ink};font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.45;text-align:left;overflow:hidden">`,
    `<div style="border-bottom:1px solid ${c.line};padding:14px 20px"><table role="presentation" style="border-collapse:collapse;border:0;margin:0;width:auto"><tr>${art ? `<td style="border:0;padding:0 14px 0 0;width:52px">${art}</td>` : ''}<td style="border:0;padding:0;color:${c.ink}"><div style="font-size:21px;font-weight:bold;line-height:1.25">${escapeHtml(facts.name)}</div><div style="font-size:14px;margin-top:2px">${escapeHtml(facts.subtitle)}</div></td></tr></table></div>`,
    `<div style="padding:14px 20px 18px">`,
    ...body,
    '</div></div>',
  ].join('\n');
}

/** The card as a page of its own, to save as a file. */
export function htmlPage(name: string, card: string): string {
  return `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(name)}</title>\n</head>\n<body>\n${card}\n</body>\n</html>\n`;
}
