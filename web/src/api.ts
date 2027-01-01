import type { Change } from './data/model'

export interface Person {
  id: string
  email: string
  name: string
  /** The welcome was not closed yet, on any device. */
  welcome?: boolean
  /** How much the server takes; missing when an older one said who this is. */
  limits?: Limits
}
/** A picture or a file that is only on deleted cards. */
export interface UnusedFile {
  hash: string
  size: number
  /** What its card was called, if it had a name. */
  name: string
  picture: boolean
}
/** How much the server takes, in bytes (internal/server/room.go). */
export interface Limits {
  /** Pictures are kept as they were too, beside the light ones. */
  originals: boolean
  /** The largest picture, and the largest other file or original. */
  picture: number
  file: number
  /** All of them together; 0 for no limit. */
  space: number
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

type Call = (
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  keepalive?: boolean,
) => Promise<Response>

/** Asks the part of the API at `base`: the owner's, or that of a guest's link. */
const at =
  (base: string): Call =>
  async (method, path, body, signal, keepalive) => {
    let r: Response
    try {
      r = await fetch(`${base}${path}`, {
        method,
        // A connection that died without a word would hold up everything after it.
        signal: signal ?? AbortSignal.timeout(body instanceof Blob ? 60_000 + body.size / 10 : 30_000),
        keepalive, // goes on when the page is left
        body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
      })
    } catch {
      throw new Refusal('offline')
    }
    if (r.ok) return r
    const said = (await r.json().catch(() => null)) as { error?: { code: string; message: string } } | null
    // What is in front of the server takes less than the server does.
    if (r.status === 413) throw new Refusal('too_large')
    if (!said?.error) throw new Refusal('offline')
    throw new Refusal(said.error.code, said.error.message)
  }

const json = async <T>(r: Promise<Response>) => (await (await r).json()) as T

export interface Page {
  changes: Change[]
  more: boolean
  /** The server does not have what this device saw last, so these are all there are, from the first. */
  again?: boolean
  /** For a guest: where to go on from, and everything there is to see when some of it went away. */
  seq?: number
  things?: string[]
}

/** Someone who looks at a wall right now. */
export interface Onlooker {
  id: string
  name: string
  wall: string
  /** What they see, as x, y, w, h, and where they point, on the wall. */
  view?: [number, number, number, number]
  at?: [number, number]
  presenting?: boolean
}
export interface Here {
  me: string
  wall: string
  view?: Onlooker['view']
  at?: Onlooker['at']
  presenting?: boolean
}

export type Role = 'view' | 'comment' | 'edit'
/** A link to a wall for people without an account. */
export interface Share {
  id: string
  secret: string
  role: Role
  used: number
}
/** What a guest's link opens. */
export interface Guest {
  id: string
  role: Role
  wall: string
  title: string
  owner: string
  version: string
  now: number
  limits?: Limits
}

/** An app of the family the server is connected to. */
export interface Link {
  url: string
  account: string
  /** Where new tasks go in OpenTodo; none is the Inbox. */
  project?: string
  /** What was wrong at the last look: the code of a refusal. */
  problem?: string
}
export type App = 'opentodo' | 'read'
export type OtherApp = { app: string; url: string }
export type Links = Partial<Record<App, Link>>
export interface ShelfTask {
  id: string
  title: string
  due: string
}
export interface Article {
  id: number
  url: string
  title: string
  source: string
  quote?: string
}

export interface Token {
  id: string
  name: string
  /** When it was last used, in seconds; 0 for never. */
  used: number
  /** The key of a phone app, which can only add. */
  phone?: boolean
}

/** What the owner and a guest both do. */
const shared = (base: string, call: Call) => ({
  base,
  changes: (after: number, last: string) =>
    json<Page>(call('GET', `/changes?after=${after}${last ? `&last=${last}` : ''}`)),
  send: (changes: Change[]) => call('POST', '/changes', { changes }),
  here: (here: Here) => call('POST', '/here', here),
  sendPicture: (hash: string, file: Blob) => call('PUT', `/pictures/${hash}`, file),
  sendFile: (hash: string, file: Blob) => call('PUT', `/files/${hash}`, file),
  sendSmall: (hash: string, small: Blob) => call('PUT', `/pictures/${hash}/small`, small),
})
export type API = ReturnType<typeof shared> & { status: () => Promise<{ now: number }> }

export function guestAPI(id: string) {
  const base = `/api/v1/g/${id}`
  const call = at(base)
  return {
    ...shared(base, call),
    open: (secret: string) => json<Guest>(call('POST', '', { secret })),
    status: () => json<Guest>(call('GET', '')),
  }
}

const call = at('/api/v1')
export const api = {
  ...shared('/api/v1', call),
  shares: (wall: string) => json<{ shares: Share[] }>(call('GET', `/walls/${wall}/shares`)),
  share: (wall: string, role: Role) => json<Share>(call('POST', `/walls/${wall}/shares`, { role })),
  unshare: (id: string) => call('DELETE', `/shares/${id}`),
  status: () => json<Status>(call('GET', '/status')),
  setup: (code: string, name: string, email: string, password: string) =>
    json<{ me: Person }>(call('POST', '/setup', { code, name, email, password })),
  signIn: (email: string, password: string) => json<{ me: Person }>(call('POST', '/signin', { email, password })),
  demo: () => json<{ me: Person }>(call('POST', '/demo')),
  welcomed: () => call('POST', '/welcomed', undefined, undefined, true),
  signOut: () => call('POST', '/signout'),
  password: (old: string, next: string) => call('POST', '/password', { old, new: next }),
  /** Changes the owner's name, or their email address, which takes the password. */
  me: (to: { name?: string; email?: string; password?: string }) => json<{ me: Person }>(call('POST', '/me', to)),
  room: () => json<{ used: number; limits: Limits }>(call('GET', '/room')),
  setRoom: (limits: Limits) => json<{ limits: Limits }>(call('PUT', '/room', limits)),
  unused: () => json<{ files: UnusedFile[] }>(call('GET', '/room/unused')),
  /** Deletes these for good, but for those that are used again. */
  clearUnused: (hashes: string[]) => json<{ freed: number }>(call('POST', '/room/clear', { hashes })),
  /** The owner's other apps, to go to. */
  apps: () => json<{ apps: OtherApp[] }>(call('GET', '/apps')),
  links: () => json<Links>(call('GET', '/links')),
  link: (app: App, url: string, token: string, project = '') =>
    json<Link>(call('PUT', `/links/${app}`, { url, token, project })),
  unlink: (app: App) => call('DELETE', `/links/${app}`),
  projects: () => json<{ projects: { id: string; name: string }[] }>(call('GET', '/links/opentodo/projects')),
  shelfTasks: (q: string, signal: AbortSignal) =>
    json<{ tasks: ShelfTask[] }>(call('GET', `/shelf/tasks?q=${encodeURIComponent(q)}`, undefined, signal)),
  articles: (q: string, signal: AbortSignal) =>
    json<{ articles: Article[] }>(call('GET', `/shelf/articles?q=${encodeURIComponent(q)}`, undefined, signal)),
  tokens: () => json<{ tokens: Token[] }>(call('GET', '/tokens')),
  addToken: (name: string) => json<{ secret: string }>(call('POST', '/tokens', { name })),
  endToken: (id: string) => call('DELETE', `/tokens/${id}`),
  fetchFile: (url: string) => call('POST', '/fetch-file', { url }),
  fetchPicture: (url: string) => call('POST', '/fetch-picture', { url }),
  fetchPage: (url: string) => json<{ title: string; picture: string }>(call('POST', '/fetch-page', { url })),
  history: (wall: string, after: number) => json<Page>(call('GET', `/walls/${wall}/history?after=${after}`)),
}
