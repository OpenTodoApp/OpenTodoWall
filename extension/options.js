import { originOf } from './add.js'

const say = (key) => chrome.i18n.getMessage(key)
document.documentElement.lang = chrome.i18n.getUILanguage()
for (const e of document.querySelectorAll('[data-text]')) e.textContent = say(e.dataset.text)
const [input, state] = [document.getElementById('address'), document.getElementById('state')]
input.value = (await chrome.storage.local.get('address')).address ?? ''

document.querySelector('form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const address = originOf(input.value)
  if (address) await chrome.storage.local.set({ address })
  input.value = address || input.value
  state.textContent = say(address ? 'saved' : 'noAddress')
})
