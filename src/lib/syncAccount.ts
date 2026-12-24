// Turning sync on, linking another device, and getting back in with the recovery key. Each gives what
// the device keeps from then on. Whoever has that can read the brew log, so it never goes in a backup.

import { fromBase64Url, sha256, toBase64Url } from './shortLink.ts';
import { SyncError, type DeviceApi, type SyncApi, type SyncDevice } from './syncApi.ts';
import { linkOpener, lockDataKey, newDataKey, newDeviceToken, newLinkCode, newRecoveryKey, openDataKey, recordKeys, recoveryOpener, type Opener } from './syncKeys.ts';

export interface SyncAccount {
  /** Says which device this is. */
  token: string;
  /** The data key, in base64url. */
  dataKey: string;
}

/**
 * Everything for a new account, made before anything is sent, so the recovery key can be saved
 * first. Turning on with it again after no answer came is fine.
 */
export interface NewAccount extends SyncAccount {
  recoveryKey: string;
}
export const newAccount = async (): Promise<NewAccount> => ({ token: newDeviceToken(), dataKey: toBase64Url(newDataKey()), recoveryKey: await newRecoveryKey() });

/** `until` is the last day the code pays for, or '' for no end. */
export async function turnOn(api: SyncApi, code: string, made: NewAccount): Promise<{ account: SyncAccount; until: string }> {
  const opener = (await recoveryOpener(made.recoveryKey))!;
  const wrapped = await lockDataKey(fromBase64Url(made.dataKey), opener);
  const { until } = await api.turnOn({ code, recovery: opener.hash, wrapped, device: await sha256(made.token) });
  return { account: { token: made.token, dataKey: made.dataKey }, until };
}

async function comeIn(opener: Opener | null, mistyped: string, get: (opener: string, device: string) => Promise<{ wrapped: string }>): Promise<SyncAccount> {
  if (!opener) throw new SyncError(mistyped);
  const token = newDeviceToken();
  const { wrapped } = await get(opener.token, await sha256(token));
  return { token, dataKey: toBase64Url(await openDataKey(wrapped, opener)) };
}

/** Why it can fail: 'mistyped', or 'recovery' when no account has this key. */
export const recover = async (api: SyncApi, recoveryKey: string): Promise<SyncAccount> => comeIn(await recoveryOpener(recoveryKey), 'mistyped', api.recover);

/** Why it can fail: 'mistyped', or 'link' when the code was used, ran out or never was. */
export const join = async (api: SyncApi, code: string): Promise<SyncAccount> => comeIn(await linkOpener(code), 'mistyped', api.join);

/** A code to type on the other device, and when it runs out. A new one replaces the last. */
export async function makeLinkCode(api: DeviceApi, account: SyncAccount): Promise<{ code: string; expires: number }> {
  const code = newLinkCode();
  const opener = (await linkOpener(code))!;
  const { expires } = await api.addLink(opener.hash, await lockDataKey(fromBase64Url(account.dataKey), opener));
  return { code, expires };
}

/** Locks the data key with a new recovery key, made with newRecoveryKey and saved first. The old one stops working. */
export async function changeRecoveryKey(api: DeviceApi, account: SyncAccount, recoveryKey: string): Promise<void> {
  const opener = await recoveryOpener(recoveryKey);
  if (!opener) throw new SyncError('mistyped');
  await api.setRecovery(opener.hash, await lockDataKey(fromBase64Url(account.dataKey), opener));
}

const NAME_USE = 'device name';
export async function nameThisDevice(api: DeviceApi, account: SyncAccount, name: string): Promise<void> {
  const keys = await recordKeys(fromBase64Url(account.dataKey));
  await api.nameMe(await keys.lock(NAME_USE, name.trim().slice(0, 40)));
}

/** The linked devices. One that never got its name has ''. */
export async function linkedDevices(api: DeviceApi, account: SyncAccount): Promise<{ devices: SyncDevice[]; until: string }> {
  const keys = await recordKeys(fromBase64Url(account.dataKey));
  const { devices, until } = await api.devices();
  const named = devices.map(async (d) => ({ ...d, name: d.name ? String(await keys.open(NAME_USE, d.name).catch(() => '')) : '' }));
  return { devices: await Promise.all(named), until };
}
