// What a public link opens: the recipe as a plain page, for people without BrewHive and for the chats
// and AI assistants that read a link before anyone taps it. Everything in a recipe was written by
// whoever shared it, so all of it is escaped, and none of it becomes a link.

import { escapeHtml as e } from '../../src/lib/htmlCard.ts';
import { BEVERAGE_TYPES, OFFERED_TYPES } from '../../src/db/types.ts';
import { fmtPercent, fmtVolume } from '../../src/lib/format.ts';
import { linkFor, recipeFromShared, type SharedRecipe } from '../../src/lib/recipeShare.ts';
import { recipeFacts, statsLine, type ShareFacts } from '../../src/lib/share.ts';
import { COVER_SIZE } from './covers.ts';
import { bookBody, picturePath } from './book.ts';
import type { LikeReport, Listed, Listing, Search } from './store.ts';

export const REASONS = [
  { id: 'spam', label: 'It’s spam, or not a recipe' },
  { id: 'harmful', label: 'It’s harmful, hateful or illegal' },
  { id: 'private', label: 'It has someone’s personal information' },
  { id: 'rights', label: 'It’s mine, and was shared without my permission' },
  { id: 'other', label: 'Something else' },
];

const ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath d='M16 2l12 7v14l-12 7-12-7V9z' fill='%23f0a83a' stroke='%232a1f14' stroke-width='2'/%3E%3C/svg%3E";

const STYLE = `:root{color-scheme:light dark;--bg:#f6ead6;--card:#fffcf5;--ink:#2a1f14;--muted:#6b5b48;--line:#e6d8c0;--head:#8a5000;--heart:#c0402b}
@media(prefers-color-scheme:dark){:root{--bg:#17110b;--card:#221a12;--ink:#f6ebda;--muted:#b8a68e;--line:#3a2d20;--head:#f2b95e;--heart:#f0806c}}
*{box-sizing:border-box}body{margin:0;padding:16px;background:var(--bg);color:var(--ink);font:17px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;overflow-wrap:anywhere}
main{max-width:560px;margin:0 auto;padding:20px;background:var(--card);border:1px solid var(--line);border-top:8px solid var(--band,#f0a83a);border-radius:18px}
h1{margin:0;font-size:1.7rem;line-height:1.2}h2{margin:24px 0 6px;font-size:1.05rem;color:var(--head)}h3{margin:12px 0 4px;font-size:1rem}p{margin:6px 0}
.top{display:flex;gap:14px;align-items:center}.top svg{flex:none;width:80px;height:125px}.top div{min-width:0}
ul,ol{margin:0;padding-left:24px}li{margin:4px 0}.muted,footer{color:var(--muted)}.stats{font-weight:700}.notes{white-space:pre-line}
.btn{display:block;width:100%;margin:20px 0 6px;padding:14px;border:0;border-radius:14px;background:#f0a83a;color:#2a1f14;font:inherit;font-weight:700;text-align:center;text-decoration:none;cursor:pointer}
a{color:var(--head)}:focus-visible{outline:3px solid var(--head);outline-offset:2px}footer{max-width:560px;margin:16px auto;font-size:.9rem;text-align:center}
form label{display:flex;gap:10px;align-items:flex-start;padding:8px 0}input[type=radio]{width:20px;height:20px;margin:3px 0;flex:none;accent-color:#c47f17}fieldset{margin:12px 0;padding:0;border:0}legend{padding:0;font-weight:700}
.note{display:block}textarea{display:block;width:100%;margin-top:6px;padding:10px;border:1px solid var(--muted);border-radius:12px;background:var(--card);color:inherit;font:inherit}.error{font-weight:700;color:var(--head)}
.plain{background:none;border:2px solid var(--line);color:inherit}.danger{background:#a13a1c;color:#fff}
.likes{white-space:nowrap;font-weight:700}main .likes svg{width:18px;height:18px;margin-right:4px;vertical-align:-3px;fill:var(--heart)}.row{display:flex;gap:12px;align-items:center;justify-content:space-between}.row form{flex:none}.row .btn{width:auto;margin:4px 0;padding:8px 14px}`;

/** Public Recipes is wider than a recipe, and has no card around it. */
const LIST_STYLE = `main{max-width:920px;padding:4px 0;background:none;border:0;border-radius:0}h1{font-size:2rem}
form{margin:14px 0}input[type=search]{width:100%;padding:13px 16px;border:1px solid var(--muted);border-radius:14px;background:var(--card);color:inherit;font:inherit}
nav{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.push{margin-left:auto}nav a{padding:7px 14px;border:1px solid var(--line);border-radius:99px;background:var(--card);color:inherit;font-size:.95rem;text-decoration:none}nav a[aria-current]{background:var(--ink);border-color:var(--ink);color:var(--card)}
.books{display:grid;gap:12px;margin:16px 0;padding:0;list-style:none}.books li{margin:0}.books a{display:flex;height:100%;padding:16px 12px;border:1px solid var(--line);border-radius:16px;background:var(--card);color:inherit;text-decoration:none}
.books strong,.books span span{display:block}.books span span{font-size:.92rem}.books svg{flex:none}
.grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}.grid a{flex-direction:column;align-items:center;gap:10px;text-align:center}.grid svg{width:78px;height:122px}
.list{gap:8px}.list a{align-items:center;gap:14px;padding:10px 14px}.list svg{width:34px;height:53px}.pages{justify-content:center}
.list .likes{margin-left:auto}@media(max-width:480px){.order{gap:5px}.order a{padding:7px 9px}}`;

const SITE = '<a href="https://brewhive.app">BrewHive</a>';

function html({ title, head = '', style = '', color = '', main, foot }: { title: string; head?: string; style?: string; color?: string; main: string; foot: string }): string {
  return `<!doctype html>
<html lang="en"${color ? ` style="--band:${color}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${e(title)}</title>
${head}<link rel="icon" href="${ICON}">
<style>${STYLE}${style}</style>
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

/** The book, cropped: the app's canvas leaves room around it for a shelf. */
const book = (icons: string[], color: string) => `<svg viewBox="13 17 70 108" aria-hidden="true">${bookBody(icons, color)}</svg>`;

const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3l-1.3-1.2C6 14.9 3 12.1 3 8.7 3 6 5.1 4 7.7 4c1.5 0 3 .7 4.3 2.1C13.3 4.7 14.8 4 16.3 4 18.9 4 21 6 21 8.7c0 3.4-3 6.2-7.7 10.4z"/></svg>';
const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

/** The recipe worded as Share words it. */
function factsOf(shared: SharedRecipe): ShareFacts {
  const at = new Date(0).toISOString();
  let n = 0;
  const recipe = recipeFromShared(shared, [], { id: '', createdAt: at, updatedAt: at, deletedAt: null }, { icon: '', color: '' }, () => String(n++));
  return recipeFacts(recipe, shared.batchSizeL === undefined ? '' : fmtVolume(shared.batchSizeL, shared.volumeUnit ?? 'gal'));
}

export function recipePage(shared: SharedRecipe, { address, id, code, addStart, likes = null }: { address: string; id: string; code: string; addStart?: string; likes?: number | null }): string {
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
  const add = e(`${addStart ? addStart + code : linkFor(code)}?public=${id}`);
  const list = (tag: 'ul' | 'ol', items: string[]) => `<${tag}>${items.map((i) => `<li>${e(i)}</li>`).join('')}</${tag}>`;
  const main = [
    `<div class="top">${book([shared.icon ?? '', ...(shared.extraIcons ?? [])], color)}<div><h1>${e(facts.name)}</h1>${facts.subtitle ? `<p class="muted">${e(facts.subtitle)}</p>` : ''}${abv ? `<p class="stats">${e(abv)} ABV</p>` : ''}</div></div>`,
    stats && `<p class="stats">${e(stats)}</p>`,
    shared.by && `<p class="muted">Shared by ${e(shared.by)}</p>`,
    shared.basedOn && `<p class="muted">Based on ${e(shared.basedOn.name)}${shared.basedOn.by ? ` by ${e(shared.basedOn.by)}` : ''}</p>`,
    // Liking is in the app: without cookies or scripts, this page can't know who already did.
    likes !== null && `<p>${likes ? `<span class="likes">${HEART}${plural(likes, 'like')}</span> · ` : ''}<a href="${add}">Like it in BrewHive</a></p>`,
    `<a class="btn" href="${add}">Add to BrewHive</a>`,
    '<p class="muted">BrewHive is a free brew log for mead, cider and wine. It opens in your browser, with no account.</p>',
    facts.ingredients.length && `<h2>Ingredients</h2>${facts.ingredientStages.length ? facts.ingredientStages.map((s) => `<h3>${e(s.label)}</h3>${list('ul', s.items)}`).join('') : list('ul', facts.ingredients)}`,
    facts.steps.length && `<h2>Steps</h2>${list('ol', facts.steps)}`,
    facts.notes && `<h2>Notes</h2><p class="notes">${e(facts.notes)}</p>`,
    shared.leftOut && '<p class="muted">Some of this recipe was too long to share, and was left out.</p>',
  ]
    .filter(Boolean)
    .join('\n');
  return html({ title: `${facts.name} · BrewHive`, head, color, main, foot: `Made with ${SITE} · <a href="/recipes">Public recipes</a> · <a href="${e(new URL(address).pathname)}/report" rel="nofollow">Report this recipe</a>` });
}

export function reportPage(name: string, id: string, { counted, missed = false }: { counted: boolean; missed?: boolean }): string {
  const main = `<h1>Report this recipe</h1>
<p class="muted">${e(name)}</p>
<form method="post" action="/r/${id}/report">
<fieldset><legend>What’s wrong with it?</legend>
${missed ? '<p class="error" role="alert">Pick one of these first.</p>\n' : ''}${REASONS.map((r) => `<label><input type="radio" name="reason" value="${r.id}" required><span>${r.label}</span></label>`).join('\n')}
</fieldset>
<label class="note">Anything that helps (optional)<textarea name="note" rows="4" maxlength="1000"></textarea></label>
<p class="muted">We don’t store who you are.${counted ? ' So that one connection counts once, we keep a scrambled code made from your IP address for up to 30 days, never the address itself.' : ''} If you’d like an answer, leave a way to reach you.</p>
<button class="btn">Send report</button>
</form>
<p><a href="/r/${id}">Back to the recipe</a></p>`;
  return html({ title: 'Report a recipe · BrewHive', main, foot: `Made with ${SITE}` });
}

export function messagePage(title: string, text: string): string {
  return html({ title: `${title} · BrewHive`, main: `<h1>${e(title)}</h1>\n<p>${e(text)}</p>`, foot: SITE });
}

export type ListView = 'grid' | 'list';

/** Public Recipes. Its choices are all in the address, so it needs no scripts and remembers nothing. */
export function listPage({ recipes, more }: { recipes: Listed[]; more: boolean }, now: Search & { q: string; view: ListView }): string {
  const link = (change: Partial<{ type: string; sort: string; view: string; page: number }>, label: string, current?: boolean, cls = '') => {
    const all = { q: now.q, type: now.type ?? '', sort: now.sort, view: now.view, ...change };
    const query = new URLSearchParams();
    if (all.q) query.set('q', all.q);
    if (all.type) query.set('type', all.type);
    if (all.sort !== 'newest') query.set('sort', all.sort);
    if (all.view !== 'list') query.set('view', all.view);
    if (all.page && all.page > 1) query.set('page', String(all.page));
    const text = query.toString();
    return `<a href="/recipes${text && `?${e(text)}`}"${current ? ' aria-current="true"' : ''}${cls && ` class="${cls}"`}>${label}</a>`;
  };
  const hidden = (name: string, value: string, usual = '') => (value && value !== usual ? `<input type="hidden" name="${name}" value="${e(value)}">` : '');
  const items = recipes.map((r) => {
    const kind = BEVERAGE_TYPES.find((t) => t.id === r.type)?.label;
    const about = [r.abv !== null && `${fmtPercent(r.abv)} ABV`, kind, now.view === 'list' && r.style !== kind && r.style].filter(Boolean).join(' · ');
    return `<li><a href="/r/${r.id}">${book(r.icons, r.color)}<span><strong>${e(r.name)}</strong><span>${e(about)}</span>${r.by && `<span class="muted">by ${e(r.by)}</span>`}</span>${r.likes ? `<span class="likes" role="img" aria-label="${plural(r.likes, 'like')}">${HEART}${r.likes.toLocaleString('en-US')}</span>` : ''}</a></li>`;
  });
  const none = now.q || now.type || now.page ? '<p>No recipes match. Try fewer words, or another kind.</p>' : '<p>Nothing is listed yet. In BrewHive, share a recipe and pick <strong>Public recipe</strong>.</p>';
  const main = [
    '<h1>Public recipes</h1>',
    `<form action="/recipes" role="search"><input type="search" name="q" value="${e(now.q)}" maxlength="60" placeholder="Search a name or ingredient" aria-label="Search a name or ingredient">${hidden('type', now.type ?? '')}${hidden('sort', now.sort, 'newest')}${hidden('view', now.view, 'list')}</form>`,
    `<nav aria-label="Kind">${link({ type: '' }, 'All', !now.type)}${OFFERED_TYPES.map((t) => link({ type: t.id }, t.label, now.type === t.id)).join('')}</nav>`,
    `<nav class="order" aria-label="Order and view">${link({ sort: 'newest' }, 'Newest', now.sort === 'newest')}${link({ sort: 'liked' }, 'Most liked', now.sort === 'liked')}${link({ sort: 'name' }, 'Name', now.sort === 'name')}${link({ view: 'grid', page: now.page + 1 }, 'Grid', now.view === 'grid', 'push')}${link({ view: 'list', page: now.page + 1 }, 'List', now.view === 'list')}</nav>`,
    items.length ? `<ul class="books ${now.view}">${items.join('\n')}</ul>` : none,
    (now.page > 0 || more) && `<nav class="pages" aria-label="Pages">${now.page > 0 ? link({ page: now.page }, 'Previous') : ''}${more ? link({ page: now.page + 2 }, 'Next') : ''}</nav>`,
  ];
  return html({ title: 'Public recipes · BrewHive', style: LIST_STYLE, main: main.filter(Boolean).join('\n'), foot: `Made with ${SITE}. To take one down, open it and choose Report this recipe.` });
}

const REASON_WORDS: Record<string, string> = { spam: 'Spam', harmful: 'Harmful', private: 'Personal information', rights: 'Shared without permission', other: 'Something else' };

/** Only for whoever runs the server: it's the one place that shows what people wrote in their reports, and where likes came from. */
export function lookPage({ id, name, icons, color, listing, reports, likes }: { id: string; name: string; icons: string[]; color: string; listing: Listing | null; reports: { reason: string; note: string; day: string }[]; likes: LikeReport }): string {
  const state = listing?.state ?? 'ok';
  const status = {
    hidden: 'Hidden from Public Recipes by reports',
    off: 'Kept off Public Recipes',
    cleared: `${listing?.wanted ? 'In Public Recipes' : 'Its owner took it off Public Recipes'}. You put it back, so reports can’t hide it again`,
    ok: listing?.wanted ? 'In Public Recipes' : 'Not in Public Recipes. Only people with the link find it',
  }[state];
  const button = (act: string, label: string, cls = '', more = '') => `<form method="post"><input type="hidden" name="do" value="${act}">${more}<button class="btn ${cls}">${label}</button></form>`;
  const { days, busy, removed, stopped } = likes;
  const day = (d: LikeReport['days'][number]) =>
    `<div class="row"><p><strong>${e(d.day)}</strong><br>${plural(d.likes, 'like')}${d.connections ? `, from ${plural(d.connections, 'connection')}` : ''}</p>${button('dropday', 'Remove', 'plain', `<input type="hidden" name="day" value="${e(d.day)}">`).replace('<button ', `<button aria-label="Remove the likes from ${e(d.day)}" `)}</div>`;
  const aboutLikes = [
    '<h2>Likes</h2>',
    days.length ? days.map(day).join('') : '<p>No likes.</p>',
    days.some((d) => d.connections) && '<p class="muted">Many likes from few connections can be one person. Which connection a like came from is forgotten after 30 days.</p>',
    busy.likes > 0 && button('dropbusy', `Remove ${plural(busy.likes, 'like')} from ${plural(busy.connections, 'connection')} that gave ${busy.at} or more`, 'plain'),
    removed > 0 && button('likesback', `Put ${plural(removed, 'removed like')} back`, 'plain'),
    stopped ? `<p>This recipe takes no new likes.</p>${button('likes', 'Take new likes again', 'plain')}` : button('nolikes', 'Stop new likes', 'plain'),
  ];
  const main = [
    `<div class="top">${book(icons, color)}<div><h1>${e(name)}</h1><p class="muted">${status}</p></div></div>`,
    `<p><a href="/r/${id}">See the recipe</a></p>`,
    `<h2>What people said</h2>${reports.map((r) => `<p class="notes"><strong>${REASON_WORDS[r.reason] ?? 'Something else'}:</strong> ${r.note ? `“${e(r.note)}”` : 'no comment'} <span class="muted">${e(r.day)}</span></p>`).join('') || '<p>No reports.</p>'}`,
    (state === 'hidden' || state === 'off') && button('back', 'Put it back'),
    listing && state !== 'off' && button('off', 'Keep it off the list', 'plain'),
    ...(listing ? aboutLikes : []),
    button('delete', 'Delete the link', 'danger'),
    '<p class="muted">Keep this page’s address to yourself: anyone who has it can use these buttons.</p>',
  ];
  return html({ title: `Reports: ${name}`, main: main.filter(Boolean).join('\n'), foot: SITE });
}

export function deletePage(name: string, back: string): string {
  const main = `<h1>Delete this link?</h1>
<p><strong>${e(name)}</strong> stops working for everyone, printed QR codes included. This can’t be undone.</p>
<form method="post"><input type="hidden" name="do" value="delete"><input type="hidden" name="sure" value="1"><button class="btn danger">Delete the link</button></form>
<p><a href="${e(back)}">Go back</a></p>`;
  return html({ title: 'Delete this link? · BrewHive', main, foot: SITE });
}
