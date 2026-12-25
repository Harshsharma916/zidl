import type { Pin, Task } from '@common/session'

export const MAX_ELEMENT_HTML = 4096

/** Everything the model gets about the task, as JSON for the task_context tool. */
export function buildTaskContext(
  /** `currentRoute` is where the tester is now, which can differ from where the task was filed. */
  input: { task?: Task; pin?: Pin; route: string; currentRoute?: string },
  doc: Document,
  /** Undefined when the reader has not agreed to share them. */
  consoleErrors?: string[],
): string {
  const { task, pin, route, currentRoute } = input
  let elementHtml: string | undefined
  if (pin?.cssPath) {
    try {
      elementHtml = doc.querySelector(pin.cssPath)?.outerHTML.slice(0, MAX_ELEMENT_HTML)
    } catch {
      // An old pin can hold a selector this DOM no longer parses.
      elementHtml = undefined
    }
  }

  return JSON.stringify(
    {
      title: task?.title,
      description: task?.description || undefined,
      route: task?.route ?? route,
      currentRoute,
      severity: task?.severity,
      status: task?.status,
      pin: pin
        ? {
            file: pin.detectedFile,
            line: pin.detectedLine,
            column: pin.columnNumber,
            component: pin.componentName,
            locator: pin.locator || undefined,
          }
        : undefined,
      steps: task?.steps?.map((s) => s.label),
      comments: task?.comments?.map((c) => ({ author: c.authorName, text: c.text })),
      elementHtml,
      consoleErrors,
    },
    null,
    2,
  )
}
