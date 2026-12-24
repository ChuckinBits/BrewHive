# How sync works

BrewHive can keep one brew log on several devices, with a server between them that can't read it. This
page is for anyone checking that claim, running the server, or changing the code.

**The app doesn't use any of this yet.** The engine and the server are here and tested. Turning sync on
comes in a later version, and photos after that.

## What the server can see

Everything from a brew log is encrypted on the device before it's sent. The server has:

- records it can't read, under names that say nothing about them
- how many there are, how big each is, and when a device sends or asks for them
- each device's name, encrypted, and the last day it was here
- the last day the account can send changes, if its code had an end
- hashes of the tokens and codes devices show it, never those themselves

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

These stay on the device: photos (for now), sample batches and what's logged on them, starter ingredients
you haven't changed, and settings about how that device looks.

## Syncing

Every change in an account gets the next number. A device remembers the last number it read, and each
record as it last synced. To sync, it:

1. asks for everything after that number
2. merges it with what changed on the device since
3. sends what's different, each with the number it last saw on that record

The server takes a change only if that number is still the record's. If another device got there first, the
device starts again from step 1, so nothing is overwritten unseen. Stopping halfway, or losing an answer, is
fine: the next sync carries on.

## When two devices changed the same record

Each record is compared with how it was when they last agreed:

- **Different things changed:** both are kept. Ingredients are merged one by one, and an amount always
  keeps its own unit.
- **The same thing changed:** the newer record's is used, and the other is reported to the app.
- **Deleted on one, changed on the other:** the change wins, and it's back. A batch deleted on one device
  while something was logged on it on another also stays.
- **A new recipe version on both:** both are kept. The one that synced second gets the next number, and
  batches started from it follow.

"Newer" goes by each device's own clock.

## Requests

All answers are JSON, and errors are `{ error }`. After the first three, each needs
`Authorization: Bearer <device token>`.

| Request | What it does |
| --- | --- |
| `POST /sync/accounts` with `{ code, recovery, wrapped, device }` | Turns sync on, with a code |
| `POST /sync/recover` with `{ device }` and the recovery token as Bearer | Links a device with the recovery key: `{ wrapped }` |
| `POST /sync/join` with `{ device }` and the link token as Bearer | Links a device with a link code: `{ wrapped }` |
| `GET /sync/records?since=<number>` | What changed after that: `{ records: [{ id, seq, data }], more }` |
| `POST /sync/records` with `{ changes: [{ id, base, data }] }` | Sends changes: `{ saved, refused }` |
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
| `server/src/sync.ts`, `syncStore.ts` | The server, and its tables |
