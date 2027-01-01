/**
 * After something was dragged and dropped, Safari's engine can think that the button is still down: it tells the next
 * press with a mousedown and without its pointerdown, and nothing on the page that listens for one feels it. This tells it.
 */
export function feelEveryPress() {
  let told = false
  addEventListener('pointerdown', () => (told = true), true)
  addEventListener('dragstart', () => (told = false), true)
  let pointerId = 1
  addEventListener('pointermove', (e) => e.pointerType === 'mouse' && (pointerId = e.pointerId), true)
  addEventListener(
    'mousedown',
    (e) => {
      if (!told && e.isTrusted) {
        const { clientX, clientY, screenX, screenY, button, buttons, shiftKey, altKey, ctrlKey, metaKey } = e
        const where = { clientX, clientY, screenX, screenY, button, buttons, shiftKey, altKey, ctrlKey, metaKey }
        const how = { bubbles: true, cancelable: true, composed: true, view: window }
        e.target?.dispatchEvent(
          new PointerEvent('pointerdown', { ...where, ...how, pointerId, pointerType: 'mouse', isPrimary: true }),
        )
      }
      told = false
    },
    true,
  )
}
