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
}

export const api = {
  status: () => json<Status>(call('GET', '/status')),
  setup: (code: string, name: string, email: string, password: string) =>
    json<{ me: Person }>(call('POST', '/setup', { code, name, email, password })),
  signIn: (email: string, password: string) => json<{ me: Person }>(call('POST', '/signin', { email, password })),
  demo: () => json<{ me: Person }>(call('POST', '/demo')),
  signOut: () => call('POST', '/signout'),
  password: (old: string, next: string) => call('POST', '/password', { old, new: next }),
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
  fetchPicture: (url: string) => call('POST', '/fetch-picture', { url }),
  changes: (after: number) => json<Page>(call('GET', `/changes?after=${after}`)),
  send: (changes: Change[]) => call('POST', '/changes', { changes }),
  history: (wall: string, after: number) => json<Page>(call('GET', `/walls/${wall}/history?after=${after}`)),
  sendPicture: (hash: string, file: Blob) => call('PUT', `/pictures/${hash}`, file),
  sendSmall: (hash: string, small: Blob) => call('PUT', `/pictures/${hash}/small`, small),
}

export type API = typeof api
