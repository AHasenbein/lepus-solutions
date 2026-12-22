import { useCallback, useEffect, useRef, useState } from 'react'

const LIMIT = 100

/** True when a key press belongs to a text field and should keep its own undo. */
function isTextTarget(el) {
  if (!el || !(el instanceof Element)) return false
  if (el.isContentEditable) return true
  const tag = el.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag !== 'INPUT') return false
  return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color'].includes(el.type)
}

/**
 * Undo/redo over a settings snapshot. Rapid changes (a slider drag) coalesce into one entry
 * once they settle for `delay` ms. `apply(snapshot)` must restore every setting.
 * Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z or Ctrl+Y redoes, unless focus is in a text field.
 */
export function useHistory(snapshot, apply, { delay = 500, enabled = true } = {}) {
  const key = JSON.stringify(snapshot)
  const committed = useRef({ key, value: snapshot })
  const latest = useRef({ key, value: snapshot })
  const past = useRef([])
  const future = useRef([])
  const applying = useRef(null)
  const timer = useRef(null)
  const applyRef = useRef(apply)
  const [info, setInfo] = useState({ p: 0, f: 0, ck: key })
  const bump = () => setInfo({ p: past.current.length, f: future.current.length, ck: committed.current.key })

  useEffect(() => { applyRef.current = apply }, [apply])

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = null
    const cur = latest.current
    if (cur.key === committed.current.key) return
    past.current = [...past.current, committed.current].slice(-LIMIT)
    future.current = []
    committed.current = cur
    bump()
  }, [])

  useEffect(() => {
    latest.current = { key, value: JSON.parse(key) }
    if (applying.current === key) {
      applying.current = null
      committed.current = latest.current
      bump()
      return
    }
    if (key === committed.current.key) {
      clearTimeout(timer.current)
      timer.current = null
      return
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, delay)
  }, [key, delay, flush])

  useEffect(() => () => clearTimeout(timer.current), [])

  const go = useCallback((from, to) => {
    flush()
    if (!from.current.length) return
    const target = from.current[from.current.length - 1]
    from.current = from.current.slice(0, -1)
    to.current = [...to.current, committed.current].slice(-LIMIT)
    committed.current = target
    applying.current = target.key
    applyRef.current(target.value)
    bump()
  }, [flush])

  const undo = useCallback(() => go(past, future), [go])
  const redo = useCallback(() => go(future, past), [go])

  useEffect(() => {
    if (!enabled) return undefined
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || isTextTarget(e.target)) return
      // Never change the plan behind an open dialog (report, sources, palette, tour).
      if (document.querySelector('[aria-modal="true"]')) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo() }
      else if ((k === 'z' && e.shiftKey) || (k === 'y' && !e.metaKey)) { e.preventDefault(); redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled, undo, redo])

  // A pending (not yet settled) change still counts as undoable.
  const pending = key !== info.ck
  return { undo, redo, canUndo: info.p > 0 || pending, canRedo: info.f > 0 && !pending }
}
