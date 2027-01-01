import { useEffect, useRef } from 'react'
import { t } from './i18n'
import { out, REPO, Support } from './settings/About'
import { Button, Icon, Mark } from './ui/ui'

/** Shown once to the owner of a new Wall, as OpenTodo ends its setup. */
export function Welcome({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
    dialog.current?.querySelector<HTMLElement>('.main')?.focus()
  }, [])
  return (
    <dialog ref={dialog} className="panel welcome" aria-labelledby="welcome" onClose={onClose}>
      <Mark />
      <h1 id="welcome">{t.welcome}</h1>
      <p>{t.thanks}</p>
      <Support>
        <a className="button" {...out(REPO)}>
          <Icon name="star" />
          {t.star}
        </a>
      </Support>
      <Button main onClick={() => dialog.current?.close()}>
        {t.toMyWall}
      </Button>
    </dialog>
  )
}
