/** Numbered step heading that groups the long dashboard into a clear sequence. */
export function SectionHeading({ id, step, title, children, action }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 pt-4 first:pt-0">
      <div className="min-w-0">
        <h2 id={id} className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-zinc-50 sm:text-lg">
          {step && (
            <span aria-hidden="true" className="tabular flex h-6 w-6 flex-none items-center justify-center rounded-md bg-indigo-500/15 text-xs font-semibold text-indigo-300 ring-1 ring-inset ring-indigo-500/30">
              {step}
            </span>
          )}
          {title}
        </h2>
        {children && <p className="mt-1 max-w-3xl text-sm text-zinc-400">{children}</p>}
      </div>
      {action}
    </div>
  )
}
