import { useEffect, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'

const tabbable = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'

/**
 * Keeps keyboard focus inside a modal dialog. Tab wraps between the first and last
 * enabled controls, found when the key is pressed, so disabled controls cannot open a
 * gap. A press on the backdrop does not move focus, and Escape closes the dialog unless
 * a request is pending.
 */
export function useModalFocus(dialogRef: RefObject<HTMLDivElement | null>, pending: boolean, onClose: () => void) {
  // While a request is pending the focused button becomes disabled, which would drop focus to the
  // page body; moving it to the dialog keeps keyboard focus inside.
  useEffect(() => { if (pending) dialogRef.current?.focus() }, [dialogRef, pending])

  const onDialogKeyDown = (keyEvent: KeyboardEvent<HTMLDivElement>) => {
    if (keyEvent.key === 'Escape' && !pending) onClose()
    const dialog = dialogRef.current
    if (keyEvent.key !== 'Tab' || !dialog) return
    const controls = Array.from(dialog.querySelectorAll<HTMLElement>(tabbable))
    const first = controls[0]
    const last = controls[controls.length - 1]
    const active = document.activeElement
    if (!first) {
      keyEvent.preventDefault()
      dialog.focus()
    } else if (keyEvent.shiftKey && (active === first || active === dialog)) {
      keyEvent.preventDefault()
      last.focus()
    } else if (!keyEvent.shiftKey && (active === last || active === dialog)) {
      keyEvent.preventDefault()
      first.focus()
    }
  }

  const onBackdropMouseDown = (mouseEvent: MouseEvent<HTMLDivElement>) => {
    if (mouseEvent.target === mouseEvent.currentTarget) mouseEvent.preventDefault()
  }

  return { onDialogKeyDown, onBackdropMouseDown }
}
