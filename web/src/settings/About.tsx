import type { ReactNode } from 'react'
import { t } from '../i18n'
import type { IconName } from '../ui/icons'
import { Icon, Mark } from '../ui/ui'

export const REPO = 'https://github.com/OpenTodoApp/OpenTodoWall'
const SITE = 'https://wall.open-todo.app/'
export const out = (href: string) => ({ href, target: '_blank', rel: 'noopener noreferrer' })

/** What this is, where to get help, and how to support it. Links a person follows: the app loads nothing from them. */
export function About({ version }: { version: string }) {
  return (
    <div className="about">
      <section className="what">
        <span className="tile-mark">
          <Mark />
        </span>
        <div>
          <h2>
            OpenTodo Wall <small>{version}</small>
          </h2>
          <p>
            {t.familyLine} {t.licenceLine} <a {...out(SITE)}>wall.open-todo.app</a>
          </p>
        </div>
        {/^\d+\.\d+\.\d+$/.test(version) && (
          <a className="button" {...out(`${REPO}/releases/tag/v${version}`)}>
            <Icon name="star" />
            {t.whatsNew}
          </a>
        )}
      </section>
      <div className="two">
        <Links
          title={t.help}
          all={[
            ['book', t.guide, t.guideLine, `${SITE}docs/`],
            ['info', t.report, t.reportLine, `${REPO}/issues`],
          ]}
        />
        <Links
          title={t.project}
          all={[
            ['comment', 'Discord', t.discordLine, 'https://discord.gg/mmSsuCRduD'],
            ['code', t.sourceCode, 'GitHub', REPO],
          ]}
        />
      </div>
      <section className="rows backing" aria-labelledby="backing">
        <div>
          <h2 id="backing">{t.backIt}</h2>
          <p>{t.thanks}</p>
        </div>
        <Support />
      </section>
    </div>
  )
}

const Links = ({ title, all }: { title: string; all: [icon: IconName, name: string, line: string, to: string][] }) => (
  <section>
    <h2>{title}</h2>
    <ul className="rows links">
      {all.map(([icon, name, line, to]) => (
        <li key={name}>
          <a {...out(to)}>
            <Icon name={icon} />
            <span>
              <b>{name}</b>
              <small>{line}</small>
            </span>
          </a>
        </li>
      ))}
    </ul>
  </section>
)

export const Support = ({ children }: { children?: ReactNode }) => (
  <div className="support">
    <a className="button coffee" {...out('https://buymeacoffee.com/pixari')}>
      <Icon name="coffee" />
      Buy Me a Coffee
    </a>
    <a className="button" {...out('https://github.com/sponsors/pixari')}>
      <Icon name="heart" />
      GitHub Sponsors
    </a>
    {children}
  </div>
)
