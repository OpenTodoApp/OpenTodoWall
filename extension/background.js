import { addressFor, pressed } from './add.js'
import { addressWith, boardAt, LONGEST, read } from './milanote.js'

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.create({ id: 'add', title: chrome.i18n.getMessage('add'), contexts: ['page', 'link', 'image', 'selection'] })
  if (reason === 'install') void chrome.runtime.openOptionsPage()
})

async function open(make, tab) {
  const { address } = await chrome.storage.local.get('address')
  if (!address) return chrome.runtime.openOptionsPage()
  await chrome.tabs.create({ url: await make(address), index: tab && tab.index + 1 })
}
const add = (what, tab) => open((wall) => addressFor(wall, what), tab)

/** A whole Milanote board, or a mark on the button that says why not. */
async function bring(board, tab) {
  const say = (text, title) =>
    Promise.all([chrome.action.setBadgeText({ tabId: tab.id, text }), chrome.action.setTitle({ tabId: tab.id, title })])
  await say('…', chrome.i18n.getMessage('reading'))
  try {
    const [{ result, error }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: read, args: [board] })
    if (!result) throw new Error(error?.message ?? 'nothing')
    await open(async (wall) => {
      const url = await addressWith(wall, result)
      if (url.length > LONGEST) throw new Error('too large')
      return url
    }, tab)
    await say('', chrome.i18n.getMessage('add'))
  } catch (e) {
    console.warn(e)
    await say('!', chrome.i18n.getMessage(e.message === 'too large' ? 'tooLarge' : 'notRead'))
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const board = !info.mediaType && !info.linkUrl && !info.selectionText && boardAt(tab?.url)
  void (board ? bring(board, tab) : add(pressed(info, tab), tab))
})
chrome.action.onClicked.addListener((tab) => {
  const board = boardAt(tab.url)
  void (board ? bring(board, tab) : add(pressed({}, tab), tab))
})
