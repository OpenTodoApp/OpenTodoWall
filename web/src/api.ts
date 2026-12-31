import type { Change } from './data/model'

export interface Person {
  id: string
  email: string
  name: string
}
export interface Status {
  version: string
  setup: boolean
  now: number
  demo: boolean
  me?: Person
}

/** The server said no, with a short code. "offline" when it did not answer, or something in front of it did. */
export class Refusal extends Error {
  constructor(
    readonly code: string,
    message = code,
  ) {
    super(message)
  }
}

async function call(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let r: Response
  try {
    r = await fetch(`/api/v1${path}`, {
      method,
      signal,
      body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
    })
  } catch {
    throw new Refusal('offline')
  }
  if (r.ok) return r
  const said = (await r.json().catch(() => null)) as { error?: { code: string; message: string } } | null
  if (!said?.error) throw new Refusal('offline')
  throw new Refusal(said.error.code, said.error.message)
}

const json = async <T>(r: Promise<Response>) => (await (await r).json()) as T

export interface Page {
  changes: Change[]
  more: boolean
}

export const api = {
  status: () => json<Status>(call('GET', '/status')),
  setup: (code: string, name: string, email: string, password: string) =>
    json<{ me: Person }>(call('POST', '/setup', { code, name, email, password })),
  signIn: (email: string, password: string) => json<{ me: Person }>(call('POST', '/signin', { email, password })),
  demo: () => json<{ me: Person }>(call('POST', '/demo')),
  signOut: () => call('POST', '/signout'),
  password: (old: string, next: string) => call('POST', '/password', { old, new: next }),
  changes: (after: number) => json<Page>(call('GET', `/changes?after=${after}`)),
  send: (changes: Change[]) => call('POST', '/changes', { changes }),
  history: (wall: string, after: number) => json<Page>(call('GET', `/walls/${wall}/history?after=${after}`)),
  sendPicture: (hash: string, file: Blob) => call('PUT', `/pictures/${hash}`, file),
  sendSmall: (hash: string, small: Blob) => call('PUT', `/pictures/${hash}/small`, small),
}

export type API = typeof api
