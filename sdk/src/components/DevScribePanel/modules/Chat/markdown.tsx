import type { ReactNode } from 'react'
import styles from './Chat.module.css'

/**
 * The little of markdown a chat reply actually needs, parsed to React nodes.
 *
 * Never HTML: this overlay is injected into someone else's page and the input
 * is model output, so a `dangerouslySetInnerHTML` here would be an XSS sink.
 *
 * Emphasis is **bold** only. Single-asterisk italic is deliberately absent —
 * it collides with "* " bullets and buys nothing a reply needs. Links are left
 * as their own text rather than made into anchors: a panel over a live app has
 * no business opening navigation on the reader's behalf.
 */
export interface Span {
  text: string
  bold?: boolean
  code?: boolean
}

export type MdNode =
  | { kind: 'p'; spans: Span[] }
  | { kind: 'h'; spans: Span[] }
  | { kind: 'li'; spans: Span[]; marker: string }
  | { kind: 'code'; text: string }

const INLINE = /\*\*([\s\S]+?)\*\*|`([^`\n]+?)`/g

export function parseInline(text: string): Span[] {
  const out: Span[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0
    if (at > last) out.push({ text: text.slice(last, at) })
    if (m[1] !== undefined) out.push({ text: m[1], bold: true })
    else out.push({ text: m[2], code: true })
    last = at + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

export function parseMarkdown(src: string): MdNode[] {
  const lines = src.split('\n')
  const out: MdNode[] = []
  let para: string[] = []

  const flush = () => {
    if (!para.length) return
    out.push({ kind: 'p', spans: parseInline(para.join('\n')) })
    para = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    if (/^\s*```/.test(line)) {
      flush()
      const body: string[] = []
      i++
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++])
      // An unclosed fence still ends at the last line, so nothing is swallowed.
      out.push({ kind: 'code', text: body.join('\n') })
      continue
    }

    const heading = /^\s{0,3}#{1,6}\s+(.+)$/.exec(line)
    if (heading) {
      flush()
      out.push({ kind: 'h', spans: parseInline(heading[1]) })
      continue
    }

    const bullet = /^\s*[-*+]\s+(.+)$/.exec(line)
    if (bullet) {
      flush()
      out.push({ kind: 'li', marker: '•', spans: parseInline(bullet[1]) })
      continue
    }

    const numbered = /^\s*(\d{1,3})[.)]\s+(.+)$/.exec(line)
    if (numbered) {
      flush()
      out.push({ kind: 'li', marker: `${numbered[1]}.`, spans: parseInline(numbered[2]) })
      continue
    }

    if (!line.trim()) {
      flush()
      continue
    }
    para.push(line)
  }

  flush()
  return out
}

function spans(list: Span[]): ReactNode[] {
  return list.map((s, i) => {
    if (s.bold) return <strong key={i}>{s.text}</strong>
    if (s.code) return <code key={i} className={styles.mdCode}>{s.text}</code>
    return <span key={i}>{s.text}</span>
  })
}

/** One assistant reply, rendered. */
export default function Markdown({ text }: { text: string }) {
  const nodes = parseMarkdown(text)
  return (
    <div className={styles.md}>
      {nodes.map((node, i) => {
        if (node.kind === 'code') {
          return (
            <pre key={i} className={styles.mdBlock}>
              {node.text}
            </pre>
          )
        }
        if (node.kind === 'h') {
          return (
            <div key={i} className={styles.mdHeading}>
              {spans(node.spans)}
            </div>
          )
        }
        if (node.kind === 'li') {
          return (
            <div key={i} className={styles.mdItem}>
              <span className={styles.mdMarker}>{node.marker}</span>
              <span>{spans(node.spans)}</span>
            </div>
          )
        }
        return (
          <p key={i} className={styles.mdPara}>
            {spans(node.spans)}
          </p>
        )
      })}
    </div>
  )
}
