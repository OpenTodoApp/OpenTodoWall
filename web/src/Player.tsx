import { useEffect, useRef } from 'react'
import { about } from './data/files'
import type { Card } from './data/model'
import type { Pictures } from './data/pictures'
import { t } from './i18n'
import { Button } from './ui/ui'

/** Opens a file: a PDF as the browser shows it, anything else is saved. */
export function openFile(c: Card, pictures: Pictures, save = false) {
  const { name, plays } = about(c)
  const shown = plays === 'pdf' && !save
  let href = pictures.fileUrl(c.file, name, !shown)
  // Not on the server yet: what is opened here is only ever a PDF, whatever the file says it is.
  if (shown && href.startsWith('blob:'))
    return void pictures.fileBlob(c.file).then((file) => {
      const url = URL.createObjectURL(new Blob([file], { type: 'application/pdf' }))
      window.open(url, '_blank', 'noopener')
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    })
  if (shown) return void window.open(href, '_blank', 'noopener')
  const a = document.createElement('a')
  a.href = href
  a.download = name
  a.click()
}

/** Plays a film or a recording over the wall. */
export function Player({ card, pictures, onClose }: { card: Card; pictures: Pictures; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  const { name, plays } = about(card)
  const src = pictures.fileUrl(card.file, name)
  return (
    <dialog ref={dialog} className="panel player" aria-label={name} onClose={onClose}>
      <header>
        <h1 dir="auto">{card.text}</h1>
        <Button icon="save" label={t.download} onClick={() => openFile(card, pictures, true)} />
        <Button icon="close" label={t.close} onClick={() => dialog.current?.close()} />
      </header>
      {plays === 'video' ? <video src={src} controls autoPlay playsInline /> : <audio src={src} controls autoPlay />}
    </dialog>
  )
}
