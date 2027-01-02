// Talking to the sync server, BrewHive Cloud's or your own (server/src/sync.ts).

/** `why` is the server's word for it, or 'offline' when there was no answer. */
export class SyncError extends Error {
  readonly why: string;
  /** The account's number, when the server gave it for writing to whoever runs it. */
  readonly account: string;
  constructor(why: string, account = '') {
    super(`Sync stopped: ${why}`);
    this.why = why;
    this.account = account;
  }
}

export interface SyncRow {
  id: string;
  seq: number;
  data: string;
}
export interface SyncChange {
  id: string;
  /** The number the record had when this device last saw it, or 0. */
  base: number;
  data: string;
}
/** A record as it was before it changed, in the quarter hour that started `at` (milliseconds). */
export interface EarlierRow {
  id: string;
  at: number;
  data: string;
}
export interface SyncDevice {
  id: string;
  /** Locked. */
  name: string;
  /** The last day it synced. */
  seen: string;
  me: boolean;
}

/** What the server keeps for this account. `photoMost` is null for no limit, and 0 when it keeps no photos. */
export interface SyncSpace {
  records: number;
  bytes: number;
  photos: number;
  photoBytes: number;
  photoMost: number | null;
  /** The account's number, and whether it's paused. An older server doesn't say. */
  account?: string;
  paused?: boolean;
}

const WAIT_MS = 30_000;
/** A photo gets longer: this slow a connection still works. */
const SLOWEST_BYTES_PER_MS = 20;
type Fetch = (url: string, options: RequestInit) => Promise<Response>;

export function syncApi(address: string, ask: Fetch = (url, options) => fetch(url, options)) {
  /** `size` is a photo's, sent or asked for, which isn't JSON. */
  const send = async <T>(method: string, path: string, token?: string, body?: object, size = 0): Promise<T> => {
    const raw = body instanceof ArrayBuffer;
    let response: Response;
    let answer: unknown;
    try {
      response = await ask(`${address}/sync${path}`, {
        method,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' } : {}) },
        ...(body ? { body: raw ? body : JSON.stringify(body) } : {}),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(WAIT_MS + Math.ceil(size / SLOWEST_BYTES_PER_MS)),
      });
      answer = response.status === 204 ? null : size && !body && response.ok ? await response.arrayBuffer() : await response.json();
    } catch {
      throw new SyncError('offline');
    }
    if (!response.ok) {
      const { error = 'busy', account } = (answer ?? {}) as { error?: string; account?: string };
      throw new SyncError(error, account);
    }
    return answer as T;
  };
  return {
    turnOn: (about: { code: string; recovery: string; wrapped: string; device: string }) => send<{ until: string }>('POST', '/accounts', undefined, about),
    /** `opener` is the token from a recovery key or a link code, and `device` the hash of the new device's token. */
    recover: (opener: string, device: string) => send<{ wrapped: string }>('POST', '/recover', opener, { device }),
    join: (opener: string, device: string) => send<{ wrapped: string }>('POST', '/join', opener, { device }),
    /** The rest are for a linked device, by its token. */
    as: (token: string) => ({
      read: (since: number) => send<{ records: SyncRow[]; more: boolean }>('GET', `/records?since=${since}`, token),
      /** `refused` are those another device changed first, with the number they have now. */
      write: (changes: SyncChange[]) => send<{ saved: { id: string; seq: number }[]; refused: { id: string; seq: number }[] }>('POST', '/records', token, { changes }),
      /** What records were before they changed, after one of them. `cut` is the last quarter hour some are missing from. `photos` are deleted ones that can come back, on the first page. */
      earlier: (after?: EarlierRow) => send<{ changes: EarlierRow[]; more: boolean; cut: number; photos: string[] }>('GET', `/earlier${after ? `?at=${after.at}&id=${after.id}` : ''}`, token),
      addLink: (code: string, wrapped: string) => send<{ expires: number }>('POST', '/links', token, { code, wrapped }),
      setRecovery: (recovery: string, wrapped: string) => send<null>('PUT', '/recovery', token, { recovery, wrapped }),
      devices: () => send<{ devices: SyncDevice[]; until: string }>('GET', '/devices', token),
      /** Adds a code's days (0: no end). `again` is when it was added before, which changes nothing. */
      addCode: (code: string) => send<{ days: number; until: string; again: boolean }>('POST', '/time', token, { code }),
      nameMe: (name: string) => send<null>('PUT', '/devices/me', token, { name }),
      /** 'me' for this one. */
      removeDevice: (id: string) => send<null>('DELETE', `/devices/${id}`, token),
      space: () => send<SyncSpace>('GET', '/space', token),
      /** Sending one that's there already is fine. */
      addPhoto: (name: string, locked: ArrayBuffer) => send<null>('PUT', `/photos/${name}`, token, locked, locked.byteLength),
      /** `size` is about how big it is, for how long to wait. */
      photo: (name: string, size: number) => send<ArrayBuffer>('GET', `/photos/${name}`, token, undefined, Math.max(1, size)),
      /** One that was deleted, while the server still has it. */
      bringBackPhoto: (name: string) => send<null>('POST', `/photos/${name}`, token),
      removePhoto: (name: string) => send<null>('DELETE', `/photos/${name}`, token),
      removeAccount: () => send<null>('DELETE', '/account', token),
    }),
  };
}

export type SyncApi = ReturnType<typeof syncApi>;
export type DeviceApi = ReturnType<SyncApi['as']>;
