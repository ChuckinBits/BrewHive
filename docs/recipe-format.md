# The BrewHive recipe format

A shared recipe is a small piece of JSON. It travels three ways, and any app is
welcome to read or write it (a fourth, a short link, is [below](#short-links)):

- **A link:** `https://brewhive.app/app/#/r/<code>`. The recipe is in the part
  after the `#`, which browsers never send to a server.
- **A file:** the JSON as text, named `something.brewhive`.
- **A card image:** the PNG that Share makes, with the same code as a link's in
  a `tEXt` chunk under the keyword `brewhive-recipe`. Apps that remake
  pictures drop it, so it lasts only while the file itself is passed on.

The code is one character that says how it's packed, then the packed
JSON (UTF-8) in base64url with no padding:

| First character | The rest is |
| --- | --- |
| `1` | The JSON squeezed with raw DEFLATE (RFC 1951) |
| `0` | The JSON as it is |

## Format 1

```json
{
  "brewhive": "recipe",
  "format": 1,
  "id": "3f0c6a52-7a51-4c0b-9d5e-2f8f4f0f5a11",
  "version": 2,
  "versionName": "More honey",
  "by": "Chuck",
  "name": "Bramble Melomel",
  "type": "mead",
  "style": "Melomel",
  "batchSizeL": 3.7854,
  "volumeUnit": "gal",
  "targetOG": 1.115,
  "targetFG": 1.01,
  "ageFor": { "amount": 6, "unit": "months" },
  "icon": "blackberry",
  "color": "#4A2A5E",
  "ingredients": [
    { "name": "Clover honey", "quantity": "3", "unit": "lb", "category": "honey" },
    { "name": "Blackberries", "quantity": "2", "unit": "lb", "note": "frozen", "stage": "secondary" }
  ],
  "steps": ["Dissolve the honey in water.", "Pitch the yeast."],
  "notes": "Better after a year."
}
```

`brewhive`, `format`, `id`, `version`, `name`, `type`, `ingredients` and
`steps` are always there. Everything else is left out when it's empty.

| Field | What it is |
| --- | --- |
| `id` | The same for every share of a recipe, so a newer version finds the one someone already has. Random, and not used for anything else |
| `version` | A whole number from 1 that only goes up |
| `by` | The name of whoever shared it, only when they chose to say |
| `type` | One of BrewHive's drink types, such as `mead`, `cider` or `wine` |
| `batchSizeL` | Always liters; `volumeUnit` (`gal` or `L`) is how the author sees it |
| `targetFG` or `targetAbv` | What it aims for: one or the other |
| `fedPoints` | Points of gravity that step feeding adds after `targetOG`: `25` for 1.052 fed to 1.077 |
| `ageFor` | `unit` is `weeks` or `months` |
| `icon`, `extraIcons`, `color` | How BrewHive draws it. The color is `#rrggbb` |
| `ingredients[].quantity`, `unit`, `note` | The amount, as text. `amount` is there instead when it was typed freely ("a handful") |
| `ingredients[].stage` | `secondary`, `aging` or `bottling`. Missing means primary |
| `ingredients[].dose` | An amount per volume, `{ "quantity": "20", "unit": "mg/L" }` |
| `leftOut` | Only when something didn't fit: how many `ingredients` and `steps` were past the limit, and `text: true` when long text was cut short |
| `basedOn` | The recipe it was made from: `name`, `version` and `by` |

Prices, stock, ratings, photos and batches are never part of it. Notes are only
there when the author turned them on.

## Limits

Up to 200 ingredients and 200 steps, 2,000 characters a step and 10,000 for the
notes. What's past that is left out when a recipe is shared and when it's read,
and `leftOut` says so.

## Reading one

Anyone can make a link, so treat what's in it as you would any text from a
stranger. BrewHive drops fields it doesn't know or that make no sense, refuses
a `format` higher than it knows, and stops unpacking anything that grows beyond
1 MB. New optional fields may appear without the format number changing.

## Short links

`https://brewhive.app/r/#<secret>` has no recipe in it. The recipe is kept,
encrypted, by BrewHive Cloud, and the link has what's needed to find and unlock
it. The secret is 16 random bytes in base64url (22 characters), and two things
are worked out from it with HKDF (SHA-256, no salt):

| `info` | Size | What it is |
| --- | --- | --- |
| `brewhive link id 1` | 16 bytes | The id to ask the server for, in base64url |
| `brewhive link key 1` | 32 bytes | The AES-GCM key |

The server is only ever given the id, which can't be turned back into the
secret or the key. `GET https://links.brewhive.workers.dev/links/<id>` answers
`{ "data": "…" }`, in base64url:

| Bytes | What they are |
| --- | --- |
| 1 | `1`, the version of this layout |
| 12 | The AES-GCM IV |
| The rest | The locked recipe, with its 16-byte tag |

Unlocked, it's the code from a long link: its first character as one byte, then
the packed JSON as bytes rather than base64url. A link that was deleted answers
404.

### Links with a preview

`https://cloud.brewhive.app/r/<id>` isn't encrypted. The id is 8 letters and
digits, and the address is a web page with the recipe on it.
`GET https://cloud.brewhive.app/links/<id>` answers `{ "data": "…" }` with the
same code a long link has after `#/r/`. A deleted one answers 404. The page's
**Add to BrewHive** button opens a long link that ends with `?public=<id>`, so
BrewHive can say the recipe was added.

The server is in [server/](../server/README.md), and you can run your own.

The code that reads and writes it is in
[src/lib/recipeShare.ts](../src/lib/recipeShare.ts), and for short links
[src/lib/shortLink.ts](../src/lib/shortLink.ts).
