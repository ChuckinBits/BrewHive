# How sync works

BrewHive can keep one brew log on several devices, with a server between them that can't read it. This
page is for anyone checking that claim, running the server, or changing the code.

It's under **More**, **Sync and backup**. On brewhive.app it's being tested, and turning it on takes a code.

## What the server can see

Everything from a brew log is encrypted on the device before it's sent. The server has:

- records it can't read, under names that say nothing about them
- how many there are, how big each is, and when a device sends or asks for them
- photos it can't look at, the same way
- each device's name, encrypted, and the last day it was here
- the last day the account can send changes, if its code had an end, and the day each later code was added
- hashes of the tokens and codes devices show it, never those themselves
- the same about what records were before they changed, and photos you deleted, for about a month
- on BrewHive Cloud, how many devices were linked each day and how much was downloaded, for about a month
- whether the account is paused, or held (see [Pausing an account](#pausing-an-account))

There's no email address, password or name. The server stores no IP addresses and logs no requests,
though whoever hosts it (Cloudflare, for BrewHive Cloud) handles the connections.

## The keys

| Key | What it is | Who has it |
| --- | --- | --- |
| Data key | 32 random bytes. Everything is encrypted with keys made from it | Each linked device |
| Recovery key | 16 random bytes and a 12-bit check, shown as 28 letters and digits | You, written down |
| Link code | 12 random letters and digits. Works once, for ten minutes | You, for a moment |
| Device token | 32 random bytes that say which device is asking | That device |

Letters and digits are Crockford's base32: no I, L, O or U, and an O typed for a 0 still works.

The server keeps copies of the data key, each locked with something it doesn't have. HKDF-SHA-256 makes
two things from the recovery key: a token, which the server knows by its SHA-256, and the AES-256-GCM key
that locks the data key. To recover, a device sends the token, gets the locked copy, and opens it
itself. A link code works the same way, after 600,000 rounds of PBKDF2 to make guessing slow.

**Lose the recovery key and every linked device, and nobody can get the brew log back.** A linked device
can set a new recovery key at any time, and the old one then stops working.

Removing a device stops it from syncing. It doesn't erase what's already on it, or change the data key.

## Records

A record is encrypted as `{ v: 1, s: <store>, r: <record> }`, with AES-256-GCM. What's kept is base64url of
a version byte, 12 random bytes and the result. Its name on the server is the first 16 bytes of an
HMAC-SHA-256 of `<store>/<id>`. The name is part of what's authenticated, so the server can't pass one record
off as another. It could still hold back changes, or give an old copy to a device that's just been linked.

A device that meets a higher `v` than it knows stops and asks to be updated, rather than misreading it.

These stay on the device: sample batches and what's logged on them, starter ingredients
you haven't changed, and settings about how that device looks.

## Photos

A photo is two things: a record with its caption, date and where it belongs, which syncs like any other, and
its JPEG, which is a file of its own. The file is a version byte, 12 random bytes and the JPEG encrypted
with AES-256-GCM, under a key made from the data key just for photos. That's 29 bytes more than the photo. Its name is
made the same way as a record's, from `photoFiles/<id>`, and is part of what's authenticated.

A file is sent before its record, and deleted before its record says so. So a device never hears of a photo it can't
get. Photos have their turn after the records, one at a time, and records keep syncing meanwhile. Each device makes
its own small copy for lists. What's left to do is found by comparing, so stopping halfway is fine here too.

A photo that arrives is saved by itself, and only while BrewHive is in front, for the same reason as below. Until
then it shows as an empty frame, and a backup file made on that device says how many aren't in it. When the space for
photos is full, new ones stay on their device and everything else keeps syncing.

A deleted photo stays deleted, even if its caption was changed on another device meanwhile. Only going back to an
earlier day brings it back.

A BrewHive from before photos synced skips their records. Once it's updated, it reads everything once more to get them.

## Syncing

Every change in an account gets the next number. A device remembers the last number it read, and each
record as it last synced. To sync, it:

1. asks for everything after that number
2. merges it with what changed on the device since
3. sends what's different, each with the number it last saw on that record

The server takes a change only if that number is still the record's. If another device got there first, the
device starts again from step 1, so nothing is overwritten unseen. Stopping halfway, or losing an answer, is
fine: the next sync carries on.

This happens a couple of seconds after a change, when BrewHive is opened or comes back online, and once a
minute while it's open. During a device's first sync, the count is the records that have synced, out of those in the
synced brew log and those the device had to send. It waits while a form is open, so it can't change what you're editing.

What comes in is saved 25 records at a time, and only while BrewHive is in front. A phone can pause a page in
the background at any moment, and one that's paused halfway through a save keeps the database locked for
every other BrewHive page. Changes made here are still sent from the background. If another window has been
syncing for 30 seconds, sync says so and tries again later.

The data key, the device token, the last number and each record as it last synced are kept in the
device's own database, apart from the brew log. They're never in a backup file. Erasing everything on a device
unlinks it first, so the others aren't emptied.

## When two devices changed the same record

Each record is compared with how it was when they last agreed:

- **Different things changed:** both are kept. Ingredients are merged one by one, and an amount always
  keeps its own unit.
- **The same thing changed:** the newer record's is used. The card in More then lists it, to use the other one instead.
- **Deleted on one, changed on the other:** the change wins, and it's back. A batch deleted on one device
  while something was logged on it, or a photo added, on another also stays.
- **A new recipe version on both:** both are kept. The one that synced second gets the next number, and
  batches started from it follow.

"Newer" goes by each device's own clock.

## Earlier days

Before a change replaces a record, the server keeps the old copy, encrypted as it was, with the time to the quarter
hour. That's one copy for each quarter hour, however often it changed in it, so a day can start at midnight wherever
you are. A new record replaces nothing, so nothing is kept for it. Copies go after 32 days, and past 20 MB for one account
the oldest go sooner. The device then only offers days it has all of.

The device gets all of these, opens them, and works out what each day changed. Days go by when a change got to the server,
so something changed offline counts for the day it synced. Going back to before a day:

- brings back what was deleted since
- puts back what was changed since
- keeps what was added since, including new recipe versions, short links and ingredient categories

Nothing is deleted by it. It's saved on the device as changes made now, and syncs like any others.

A deleted photo's file stays for 32 days too. It doesn't count as space used, and when there's no room for a new photo, the
ones deleted first go for good. Going back asks the server for the photo before its record says it's there again.

Deleting the synced copy deletes all of this with it.

## Limits

An account can have 50,000 records and 50 MB. Your own server also stops at 20 devices and 25 MB a photo, and counts
nothing else. BrewHive Cloud has tighter ones, so that an account isn't much use to a crowd:

- 6 devices, and 10 newly linked or recovered in 30 days, removed ones included. The next gets `links`
- 1 GB of photos, and 12 MB for one
- 3 GB downloaded in a day. Then photos answer `later`, and the rest come once the next day (UTC) starts. Everything
  but photos keeps syncing

## Pausing an account

Whoever runs the server can't open an account, but can pause it. Devices then get `423 { error: "paused", account }` for
everything except how the account stands, its list of devices, removing or naming one, and setting a new recovery key. They
keep their brew logs, the app says what's going on, and syncing carries on by itself once the pause ends. A paused
account's copy can't be changed or deleted.

An account can also be held, when the law requires it to be kept. Nothing in it is then deleted for good, even if its owner
deletes it. The app doesn't show this, so BrewHive Cloud's privacy page says that it can happen.

`account` is the account number in the app, the first 8 characters of a random id. It's for finding an account when its
owner writes in, and it can't open anything. [server/README.md](../server/README.md#pausing-an-account) has the commands.

## Requests

All answers are JSON except a photo, and errors are `{ error }`. After the first three, each needs
`Authorization: Bearer <device token>`.

| Request | What it does |
| --- | --- |
| `POST /sync/accounts` with `{ code, recovery, wrapped, device }` | Turns sync on, with a code |
| `POST /sync/recover` with `{ device }` and the recovery token as Bearer | Links a device with the recovery key: `{ wrapped }` |
| `POST /sync/join` with `{ device }` and the link token as Bearer | Links a device with a link code: `{ wrapped }` |
| `GET /sync/records?since=<number>` | What changed after that: `{ records: [{ id, seq, data }], more }` |
| `POST /sync/records` with `{ changes: [{ id, base, data }] }` | Sends changes: `{ saved, refused }` |
| `GET /sync/earlier?at=<ms>&id=<name>` | What records were before they changed, after that one: `{ changes: [{ id, at, data }], more, cut, photos }`. Some are missing up to `cut`, and `photos` are the deleted ones that can come back |
| `PUT`, `GET` and `DELETE /sync/photos/<name>` | Keeps, gives back and deletes a photo's file, as it is |
| `POST /sync/photos/<name>` | Brings a deleted one back |
| `GET /sync/space` | What's kept: `{ records, bytes, photos, photoBytes, photoMost, account, paused }` |
| `POST /sync/time` with `{ code }` | Adds a code's days after the ones there are, or from today if those are over: `{ days, until, again }` |
| `POST /sync/links` with `{ code, wrapped }` | Makes a link code |
| `PUT /sync/recovery` with `{ recovery, wrapped }` | Sets a new recovery key |
| `GET /sync/devices`, `PUT /sync/devices/me`, `DELETE /sync/devices/:id` | Lists, names and removes devices |
| `DELETE /sync/account` | Deletes the account and everything in it from the server |

`recovery`, `device` and a link's `code` are SHA-256 hashes, and `wrapped` is the locked data key.

## Where the code is

| File | What's in it |
| --- | --- |
| `src/lib/syncKeys.ts` | The keys and the encryption |
| `src/lib/syncAccount.ts`, `syncApi.ts` | Turning on, linking and recovering, and the requests |
| `src/lib/syncScope.ts` | What syncs and what stays |
| `src/lib/syncMerge.ts` | Merging a record changed on two devices |
| `src/lib/syncEngine.ts` | One round of syncing |
| `src/lib/syncPhotos.ts` | The photos themselves |
| `src/lib/syncTime.ts` | How much time is left |
| `src/lib/syncEarlier.ts` | Going back to an earlier day |
| `src/lib/sync.ts` | When it runs, and what's said when it can't |
| `src/lib/syncJoin.ts`, `syncClash.ts` | What linking would do, and picking between two changes |
| `src/db/syncDevice.ts` | What's kept on the device |
| `src/screens/Sync.tsx`, and `SyncRow.tsx`, `SyncSheets.tsx` and `SyncEarlier.tsx` in `src/components` | The screens |
| `src/lib/syncDemo.ts` | The stand-in for hosted previews. The app is built without it |
| `server/src/accounts.ts` | Looking up, pausing and holding an account |
| `server/src/sync.ts`, `syncStore.ts`, `photoFiles.ts` | The server, its tables, and photos in a folder |
