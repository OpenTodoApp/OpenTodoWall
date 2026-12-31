import { addressFor, pressed } from './add.js'

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.create({ id: 'add', title: chrome.i18n.getMessage('add'), contexts: ['page', 'link', 'image', 'selection'] })
  if (reason === 'install') void chrome.runtime.openOptionsPage()
})

async function add(what, tab) {
  const { address } = await chrome.storage.local.get('address')
  if (!address) return chrome.runtime.openOptionsPage()
  await chrome.tabs.create({ url: addressFor(address, what), index: tab && tab.index + 1 })
}

chrome.contextMenus.onClicked.addListener((info, tab) => void add(pressed(info, tab), tab))
chrome.action.onClicked.addListener((tab) => void add(pressed({}, tab), tab))
