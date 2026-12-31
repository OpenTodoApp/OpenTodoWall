import { useEffect, useRef } from 'react'
import { t } from './i18n'
import { Button, Icon, Mark } from './ui/ui'

const repo = 'https://github.com/OpenTodoApp/OpenTodoWall'

/** What this is, where to get help, and how to support it. Links a person follows: the app loads nothing from them. */
export function About({ version, onClose }: { version: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  return (
    <dialog
      ref={dialog}
      className="panel about"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
    >
      <header>
        <div className="logo">
          <Mark />
          <h1>OpenTodo Wall</h1>
          <small>{version}</small>
        </div>
        <Button icon="close" label={t.close} onClick={() => dialog.current?.close()} />
      </header>
      <ul>
        {(
          [
            [t.guide, `${repo}/blob/main/docs/README.md`],
            [t.report, `${repo}/issues`],
            ['Discord', 'https://discord.gg/mmSsuCRduD'],
            [t.sourceCode, repo],
          ] as const
        ).map(([label, href]) => (
          <li key={label}>
            <a className="row" {...out(href)}>
              <span>{label}</span>
              <Icon name="open" />
            </a>
          </li>
        ))}
      </ul>
      <p>{t.thanks}</p>
      <div className="support">
        <a className="button coffee" {...out('https://buymeacoffee.com/pixari')}>
          <Icon name="coffee" />
          Buy Me a Coffee
        </a>
        <a className="button" {...out('https://github.com/sponsors/pixari')}>
          <Icon name="heart" />
          GitHub Sponsors
        </a>
      </div>
    </dialog>
  )
}

const out = (href: string) => ({ href, target: '_blank', rel: 'noopener noreferrer' })
