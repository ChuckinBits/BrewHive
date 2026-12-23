// What a public link opens: the recipe as a plain page, for people without BrewHive and for the chats
// and AI assistants that read a link before anyone taps it. Everything in a recipe was written by
// whoever shared it, so all of it is escaped, and none of it becomes a link.

import { escapeHtml as e } from '../../src/lib/htmlCard.ts';
import { fmtVolume } from '../../src/lib/format.ts';
import { linkFor, recipeFromShared, type SharedRecipe } from '../../src/lib/recipeShare.ts';
import { recipeFacts, statsLine, type ShareFacts } from '../../src/lib/share.ts';
import { COVER_SIZE } from './covers.ts';
import { bookBody, picturePath } from './book.ts';

export const REASONS = [
  { id: 'spam', label: 'It’s spam, or not a recipe' },
  { id: 'harmful', label: 'It’s harmful, hateful or illegal' },
  { id: 'private', label: 'It has someone’s personal information' },
  { id: 'rights', label: 'It’s mine, and was shared without my permission' },
  { id: 'other', label: 'Something else' },
];

const ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath d='M16 2l12 7v14l-12 7-12-7V9z' fill='%23f0a83a' stroke='%232a1f14' stroke-width='2'/%3E%3C/svg%3E";

const STYLE = `:root{color-scheme:light dark;--bg:#f6ead6;--card:#fffcf5;--ink:#2a1f14;--muted:#6b5b48;--line:#e6d8c0;--head:#8a5000}
@media(prefers-color-scheme:dark){:root{--bg:#17110b;--card:#221a12;--ink:#f6ebda;--muted:#b8a68e;--line:#3a2d20;--head:#f2b95e}}
*{box-sizing:border-box}body{margin:0;padding:16px;background:var(--bg);color:var(--ink);font:17px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;overflow-wrap:anywhere}
main{max-width:560px;margin:0 auto;padding:20px;background:var(--card);border:1px solid var(--line);border-top:8px solid var(--band,#f0a83a);border-radius:18px}
h1{margin:0;font-size:1.7rem;line-height:1.2}h2{margin:24px 0 6px;font-size:1.05rem;color:var(--head)}h3{margin:12px 0 4px;font-size:1rem}p{margin:6px 0}
.top{display:flex;gap:14px;align-items:center}.top svg{flex:none;width:80px;height:125px}.top div{min-width:0}
ul,ol{margin:0;padding-left:24px}li{margin:4px 0}.muted,footer{color:var(--muted)}.stats{font-weight:700}.notes{white-space:pre-line}
.btn{display:block;width:100%;margin:20px 0 6px;padding:14px;border:0;border-radius:14px;background:#f0a83a;color:#2a1f14;font:inherit;font-weight:700;text-align:center;text-decoration:none;cursor:pointer}
a{color:var(--head)}:focus-visible{outline:3px solid var(--head);outline-offset:2px}footer{max-width:560px;margin:16px auto;font-size:.9rem;text-align:center}
form label{display:flex;gap:10px;align-items:flex-start;padding:8px 0}input[type=radio]{width:20px;height:20px;margin:3px 0;flex:none;accent-color:#c47f17}fieldset{margin:12px 0;padding:0;border:0}legend{padding:0;font-weight:700}
.note{display:block}textarea{display:block;width:100%;margin-top:6px;padding:10px;border:1px solid var(--muted);border-radius:12px;background:var(--card);color:inherit;font:inherit}.error{font-weight:700;color:var(--head)}`;

const SITE = '<a href="https://brewhive.app">BrewHive</a>';

function html({ title, head = '', color = '', main, foot }: { title: string; head?: string; color?: string; main: string; foot: string }): string {
  return `<!doctype html>
<html lang="en"${color ? ` style="--band:${color}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${e(title)}</title>
${head}<link rel="icon" href="${ICON}">
<style>${STYLE}</style>
</head>
<body>
<main>
${main}
</main>
<footer>${foot}</footer>
</body>
</html>
`;
}

/** The recipe worded as Share words it. */
function factsOf(shared: SharedRecipe): ShareFacts {
  const at = new Date(0).toISOString();
  let n = 0;
  const recipe = recipeFromShared(shared, [], { id: '', createdAt: at, updatedAt: at, deletedAt: null }, { icon: '', color: '' }, () => String(n++));
  return recipeFacts(recipe, shared.batchSizeL === undefined ? '' : fmtVolume(shared.batchSizeL, shared.volumeUnit ?? 'gal'));
}

export function recipePage(shared: SharedRecipe, { address, code, addStart }: { address: string; code: string; addStart?: string }): string {
  const facts = factsOf(shared);
  const stats = statsLine(facts.stats.filter((s) => s.label !== 'ABV'));
  const abv = facts.stats.find((s) => s.label === 'ABV')?.value;
  const color = shared.color ?? '#f0a83a';
  // What a chat shows: the name, then the ABV and what it is.
  const summary = [abv && `${abv} ABV`, facts.subtitle, shared.by && `Shared by ${shared.by}`].filter(Boolean).join(' · ');
  const meta = (name: string, value: string) => `<meta property="${name}" content="${e(value)}">\n`;
  const head = [
    `<meta name="description" content="${e(summary)}">\n`,
    `<meta name="theme-color" content="${color}">\n`,
    '<meta name="twitter:card" content="summary">\n',
    meta('og:type', 'article'),
    meta('og:site_name', 'BrewHive'),
    meta('og:title', facts.name),
    meta('og:description', summary),
    meta('og:url', address),
    meta('og:image', new URL(picturePath(shared.icon, color), address).href),
    meta('og:image:width', String(COVER_SIZE)),
    meta('og:image:height', String(COVER_SIZE)),
    meta('og:image:alt', 'The recipe’s book, with its icon and color'),
  ].join('');
  const list = (tag: 'ul' | 'ol', items: string[]) => `<${tag}>${items.map((i) => `<li>${e(i)}</li>`).join('')}</${tag}>`;
  const main = [
    // Cropped to the book: the app's canvas leaves room around it for a shelf.
    `<div class="top"><svg viewBox="13 17 70 108" aria-hidden="true">${bookBody([shared.icon ?? '', ...(shared.extraIcons ?? [])], color)}</svg><div><h1>${e(facts.name)}</h1>${facts.subtitle ? `<p class="muted">${e(facts.subtitle)}</p>` : ''}${abv ? `<p class="stats">${e(abv)} ABV</p>` : ''}</div></div>`,
    stats && `<p class="stats">${e(stats)}</p>`,
    shared.by && `<p class="muted">Shared by ${e(shared.by)}</p>`,
    shared.basedOn && `<p class="muted">Based on ${e(shared.basedOn.name)}${shared.basedOn.by ? ` by ${e(shared.basedOn.by)}` : ''}</p>`,
    `<a class="btn" href="${e(addStart ? addStart + code : linkFor(code))}">Add to BrewHive</a>`,
    '<p class="muted">BrewHive is a free brew log for mead, cider and wine. It opens in your browser, with no account.</p>',
    facts.ingredients.length && `<h2>Ingredients</h2>${facts.ingredientStages.length ? facts.ingredientStages.map((s) => `<h3>${e(s.label)}</h3>${list('ul', s.items)}`).join('') : list('ul', facts.ingredients)}`,
    facts.steps.length && `<h2>Steps</h2>${list('ol', facts.steps)}`,
    facts.notes && `<h2>Notes</h2><p class="notes">${e(facts.notes)}</p>`,
    shared.leftOut && '<p class="muted">Some of this recipe was too long to share, and was left out.</p>',
  ]
    .filter(Boolean)
    .join('\n');
  return html({ title: `${facts.name} · BrewHive`, head, color, main, foot: `Made with ${SITE} · <a href="${e(new URL(address).pathname)}/report" rel="nofollow">Report this recipe</a>` });
}

export function reportPage(name: string, id: string, missed = false): string {
  const main = `<h1>Report this recipe</h1>
<p class="muted">${e(name)}</p>
<form method="post" action="/r/${id}/report">
<fieldset><legend>What’s wrong with it?</legend>
${missed ? '<p class="error" role="alert">Pick one of these first.</p>\n' : ''}${REASONS.map((r) => `<label><input type="radio" name="reason" value="${r.id}" required><span>${r.label}</span></label>`).join('\n')}
</fieldset>
<label class="note">Anything that helps (optional)<textarea name="note" rows="4" maxlength="1000"></textarea></label>
<p class="muted">We don’t store who you are. If you’d like an answer, leave a way to reach you.</p>
<button class="btn">Send report</button>
</form>
<p><a href="/r/${id}">Back to the recipe</a></p>`;
  return html({ title: 'Report a recipe · BrewHive', main, foot: `Made with ${SITE}` });
}

export function messagePage(title: string, text: string): string {
  return html({ title: `${title} · BrewHive`, main: `<h1>${e(title)}</h1>\n<p>${e(text)}</p>`, foot: SITE });
}
