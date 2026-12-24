// Talking to the sync server, BrewHive Cloud's or your own (server/src/sync.ts).

/** `why` is the server's word for it, or 'offline' when there was no answer. */
export class SyncError extends Error {
  readonly why: string;
  constructor(why: string) {
    super(`Sync stopped: ${why}`);
    this.why = why;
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
export interface SyncDevice {
  id: string;
  /** Locked. */
  name: string;
  /** The last day it synced. */
  seen: string;
  me: boolean;
}

const WAIT_MS = 30_000;
type Fetch = (url: string, options: RequestInit) => Promise<Response>;

export function syncApi(address: string, ask: Fetch = (url, options) => fetch(url, options)) {
  const send = async <T>(method: string, path: string, token?: string, body?: object): Promise<T> => {
    let response: Response;
    let answer: unknown;
    try {
      response = await ask(`${address}/sync${path}`, {
        method,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(WAIT_MS),
      });
      answer = response.status === 204 ? null : await response.json();
    } catch {
      throw new SyncError('offline');
    }
    if (!response.ok) throw new SyncError((answer as { error?: string } | null)?.error ?? 'busy');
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
      addLink: (code: string, wrapped: string) => send<{ expires: number }>('POST', '/links', token, { code, wrapped }),
      setRecovery: (recovery: string, wrapped: string) => send<null>('PUT', '/recovery', token, { recovery, wrapped }),
      devices: () => send<{ devices: SyncDevice[]; until: string }>('GET', '/devices', token),
      nameMe: (name: string) => send<null>('PUT', '/devices/me', token, { name }),
      /** 'me' for this one. */
      removeDevice: (id: string) => send<null>('DELETE', `/devices/${id}`, token),
      removeAccount: () => send<null>('DELETE', '/account', token),
    }),
  };
}

export type SyncApi = ReturnType<typeof syncApi>;
export type DeviceApi = ReturnType<SyncApi['as']>;
