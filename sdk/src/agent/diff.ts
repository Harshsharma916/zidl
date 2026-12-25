// A unified diff for the changed-files card. No dependency: the SDK ships this
// to the host page, and one diff library is larger than the whole feature.

interface Op {
  kind: ' ' | '-' | '+'
  text: string
}

const CONTEXT = 3
// Above this the quadratic table costs more than the diff is worth.
const MAX_CELLS = 4_000_000

// Note: splitLines drops trailing newlines, making trailing-newline-only edits invisible.
// Correct fix requires the "\ No newline at end of file" convention, outside this task.
function splitLines(text: string): string[] {
  const lines = text.split('\n')
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  return lines
}

function lcsOps(a: string[], b: string[]): Op[] {
  const n = a.length
  const m = b.length
  // lengths[i][j] = LCS of a[i..] and b[j..], flattened.
  const width = m + 1
  const lengths = new Uint32Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i * width + j] =
        a[i] === b[j]
          ? lengths[(i + 1) * width + j + 1] + 1
          : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1])
    }
  }

  const ops: Op[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ kind: ' ', text: a[i] })
      i++
      j++
    } else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) {
      ops.push({ kind: '-', text: a[i++] })
    } else {
      ops.push({ kind: '+', text: b[j++] })
    }
  }
  while (i < n) ops.push({ kind: '-', text: a[i++] })
  while (j < m) ops.push({ kind: '+', text: b[j++] })
  return ops
}

export interface DiffResult {
  diff: string
  added: number
  removed: number
}

export function unifiedDiff(path: string, before: string | null, after: string | null): DiffResult {
  if (before === after) return { diff: '', added: 0, removed: 0 }

  const a = before === null ? [] : splitLines(before)
  const b = after === null ? [] : splitLines(after)

  const ops =
    a.length * b.length > MAX_CELLS
      ? [...a.map<Op>((text) => ({ kind: '-', text })), ...b.map<Op>((text) => ({ kind: '+', text }))]
      : lcsOps(a, b)

  const added = ops.filter((o) => o.kind === '+').length
  const removed = ops.filter((o) => o.kind === '-').length
  if (!added && !removed) return { diff: '', added: 0, removed: 0 }

  // Keep CONTEXT unchanged lines around each run of edits; drop the rest.
  const keep = new Array<boolean>(ops.length).fill(false)
  ops.forEach((op, index) => {
    if (op.kind === ' ') return
    for (let k = Math.max(0, index - CONTEXT); k <= Math.min(ops.length - 1, index + CONTEXT); k++) keep[k] = true
  })

  const lines: string[] = [
    `--- ${before === null ? '/dev/null' : `a/${path}`}`,
    `+++ ${after === null ? '/dev/null' : `b/${path}`}`,
  ]

  let aLine = 1
  let bLine = 1
  let index = 0
  while (index < ops.length) {
    if (!keep[index]) {
      if (ops[index].kind !== '+') aLine++
      if (ops[index].kind !== '-') bLine++
      index++
      continue
    }
    const hunk: Op[] = []
    const aStart = aLine
    const bStart = bLine
    let aCount = 0
    let bCount = 0
    while (index < ops.length && keep[index]) {
      const op = ops[index]
      hunk.push(op)
      if (op.kind !== '+') {
        aLine++
        aCount++
      }
      if (op.kind !== '-') {
        bLine++
        bCount++
      }
      index++
    }
    lines.push(`@@ -${aStart},${aCount} +${bStart},${bCount} @@`)
    for (const op of hunk) lines.push(`${op.kind}${op.text}`)
  }

  return { diff: `${lines.join('\n')}\n`, added, removed }
}
