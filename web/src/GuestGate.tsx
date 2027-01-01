import type { Guest } from './api'
import { t } from './i18n'
import { GateArt } from './GateArt'
import { Button, Field, Mark } from './ui/ui'

/** Whoever may write on a wall says who they are first. */
export function GuestGate({ guest, onIn }: { guest: Guest; onIn: (name: string) => void }) {
  return (
    <main className="gate">
      <GateArt />
      <div className="door-way">
        <div className="logo">
          <Mark />
          OpenTodo Wall
        </div>
        <p className="lead">{t.invited(guest.owner)}</p>
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault()
            const name = String(new FormData(e.currentTarget).get('name')).trim()
            if (name) onIn(name)
          }}
        >
          <h1 dir="auto">{guest.title || t.untitled}</h1>
          <Field label={t.yourName} name="name" autoComplete="name" required maxLength={60} autoFocus />
          <Button type="submit" main>
            {t.enter}
          </Button>
        </form>
      </div>
    </main>
  )
}
