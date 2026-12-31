/** The page of the person's Wall that asks which wall this goes on. The extension itself sends nothing and holds no
 * token: their Wall opens in a tab, where they are signed in. */
export function addressFor(wall, what) {
  const to = new URL('/add', wall)
  for (const [name, value] of Object.entries(what)) if (value) to.searchParams.set(name, value.slice(0, 4000))
  return to.href
}

/** What was pressed: a picture, a link, the words chosen, or else the page. */
export function pressed(info, tab) {
  const page = tab?.url ?? info.pageUrl
  if (info.mediaType === 'image' && /^https?:/.test(info.srcUrl)) return { picture: info.srcUrl, url: page }
  if (info.linkUrl) return { url: info.linkUrl, title: info.linkText ?? info.selectionText }
  if (info.selectionText) return { text: info.selectionText, url: page, title: tab?.title }
  return { url: page, title: tab?.title }
}

/** What a person types as an address: the origin, with https when they write none; empty when it is no address. */
export function originOf(typed) {
  const text = typed.trim()
  const url = /^https?:\/\//i.test(text) ? text : `https://${text}`
  return text && URL.canParse(url) ? new URL(url).origin : ''
}
