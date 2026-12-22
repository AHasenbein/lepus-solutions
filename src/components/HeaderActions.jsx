import { useEffect, useId, useRef, useState } from 'react'

/**
 * Header action group. `always` stays visible at every width (small icon buttons); `children`
 * sit inline on wide screens and fold into a "More" panel below the xl breakpoint. Children are
 * rendered once, so any button added to the header lands in the menu automatically.
 * Disclosure pattern: Esc or a click outside closes, and activating an item closes the panel.
 */
export function HeaderActions({ always, children }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef(null)
  const btn = useRef(null)
  const id = useId()

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btn.current?.focus()
      }
    }
    const onDown = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [open])

  // Close once an item is used (buttons and links), but not for clicks on the panel padding.
  const onPanelClick = (e) => { if (open && e.target.closest('button, a')) setOpen(false) }

  return (
    <div ref={wrap} className="relative flex items-center gap-1.5">
      <div
        id={id}
        onClick={onPanelClick}
        className={`${open ? 'flex' : 'hidden'} absolute right-0 top-full z-50 mt-2 w-64 max-w-[calc(100vw-2rem)] flex-col items-stretch gap-1 rounded-xl border border-zinc-800 bg-zinc-900 p-2 shadow-2xl shadow-black/50 [&>*]:w-full [&>*]:justify-start xl:static xl:order-none xl:mt-0 xl:flex xl:w-auto xl:flex-row xl:items-center xl:gap-1.5 xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none xl:[&>*]:w-auto xl:[&>*]:justify-center`}
      >
        {children}
      </div>
      {always}
      <button
        ref={btn}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm sm:px-3 font-medium ring-1 ring-inset transition-colors xl:hidden ${open ? 'bg-zinc-700 text-zinc-50 ring-zinc-600' : 'bg-zinc-800 text-zinc-100 ring-zinc-700 hover:bg-zinc-700'}`}
      >
        <span className="sr-only sm:not-sr-only">More</span>
        <svg aria-hidden="true" viewBox="0 0 20 20" className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} fill="currentColor">
          <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clipRule="evenodd" />
        </svg>
      </button>
    </div>
  )
}
