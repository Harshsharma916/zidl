export interface ConsoleCollector {
  recent(): string[]
  uninstall(): void
}

function format(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Error) return `${value.name}: ${value.message}`
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/** The host page's recent errors, so the agent sees what the tester saw. */
export function installConsoleCollector(win: Window, limit = 20): ConsoleCollector {
  const buffer: string[] = []
  const push = (line: string) => {
    if (line.startsWith('[zidl]')) return // our own logs are not the app's bug
    buffer.push(line.slice(0, 500))
    if (buffer.length > limit) buffer.shift()
  }

  const w = win as any
  const original = w.console.error
  const wrapper = (...args: unknown[]) => {
    push(args.map(format).join(' '))
    original.apply(w.console, args as never)
  }
  w.console.error = wrapper

  const onError = (e: Event) => push(`Uncaught ${(e as ErrorEvent).message ?? 'error'}`)
  const onRejection = (e: Event) => push(`Unhandled rejection: ${format((e as PromiseRejectionEvent).reason)}`)
  win.addEventListener('error', onError)
  win.addEventListener('unhandledrejection', onRejection)

  let uninstalled = false
  return {
    recent: () => [...buffer],
    uninstall() {
      if (uninstalled) return
      uninstalled = true
      if (w.console.error === wrapper) {
        w.console.error = original
      }
      win.removeEventListener('error', onError)
      win.removeEventListener('unhandledrejection', onRejection)
    },
  }
}
