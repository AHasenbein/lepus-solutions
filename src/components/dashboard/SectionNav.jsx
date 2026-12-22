import { useEffect, useState } from 'react'

/**
 * Right-edge section rail (xl screens) with scroll-spy, plus a back-to-top button on every size.
 * `sections` = [{ id, label }]; each id must be an element on the page.
 */
export function SectionNav({ sections }) {
  const [active, setActive] = useState(sections[0]?.id)
  const [showTop, setShowTop] = useState(false)

  useEffect(() => {
    const els = sections.map((s) => document.getElementById(s.id)).filter(Boolean)
    if (!els.length || typeof IntersectionObserver === 'undefined') return undefined
    // The active section is the last one whose top has crossed 35% of the viewport.
    const io = new IntersectionObserver(() => {
      const line = window.innerHeight * 0.35
      let cur = els[0].id
      for (const el of els) if (el.getBoundingClientRect().top <= line) cur = el.id
      setActive(cur)
    }, { rootMargin: '0px 0px -50% 0px', threshold: [0, 0.25, 0.5, 1] })
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [sections])

  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 900)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const go = (id) => {
    const el = document.getElementById(id)
    if (!el) return
    el.scrollIntoView({ block: 'start' })
    // Move keyboard focus with the jump so screen-reader and keyboard users land in the section.
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1')
    el.focus({ preventScroll: true })
    setActive(id)
  }

  return (
    <>
      <nav aria-label="Page sections" className="fixed right-4 top-1/2 z-40 hidden -translate-y-1/2 2xl:block">
        <ul className="flex flex-col gap-1 rounded-xl border border-zinc-800 bg-zinc-950/80 p-1.5 shadow-lg shadow-black/30 backdrop-blur">
          {sections.map((s) => {
            const on = active === s.id
            return (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  onClick={(e) => { e.preventDefault(); go(s.id) }}
                  aria-current={on ? 'location' : undefined}
                  className={`group flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${on ? 'bg-indigo-500/15 text-indigo-200' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'}`}
                >
                  <span aria-hidden="true" className={`h-1.5 w-1.5 flex-none rounded-full transition-colors ${on ? 'bg-indigo-400' : 'bg-zinc-600 group-hover:bg-zinc-400'}`} />
                  {s.label}
                </a>
              </li>
            )
          })}
        </ul>
      </nav>
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0 })}
        aria-label="Back to top"
        className={`fixed bottom-20 right-5 z-40 hidden h-10 w-10 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900/90 text-zinc-300 shadow-lg shadow-black/40 backdrop-blur transition hover:bg-zinc-800 hover:text-white lg:flex ${showTop ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        tabIndex={showTop ? 0 : -1}
      >
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" d="M10 3a1 1 0 0 1 .7.3l5 5a1 1 0 0 1-1.4 1.4L11 6.42V16a1 1 0 1 1-2 0V6.41L5.7 9.71a1 1 0 0 1-1.4-1.42l5-5A1 1 0 0 1 10 3Z" clipRule="evenodd" /></svg>
      </button>
    </>
  )
}
