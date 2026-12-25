export interface SseEvent {
  event?: string
  data: string
}

function parseBlock(raw: string): SseEvent | null {
  let event: string | undefined
  const data: string[] = []
  for (const line of raw.split('\n')) {
    if (!line || line.startsWith(':')) continue
    const i = line.indexOf(':')
    const field = i === -1 ? line : line.slice(0, i)
    const value = i === -1 ? '' : line.slice(i + 1).replace(/^ /, '')
    if (field === 'event') event = value
    else if (field === 'data') data.push(value)
  }
  if (!data.length) return null
  return event === undefined ? { data: data.join('\n') } : { event, data: data.join('\n') }
}

/** Server-sent events off a fetch body, joined across chunk boundaries. */
export async function* readSse(stream: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break

      buffer = buffer + decoder.decode(value, { stream: true })

      // Normalize CRLF to LF
      buffer = buffer.replace(/\r\n/g, '\n')

      // Extract trailing \r if present (might be start of split CRLF)
      let trailingCr = ''
      if (buffer.endsWith('\r')) {
        trailingCr = '\r'
        buffer = buffer.slice(0, -1)
      }

      // Convert interior lone \r to \n (SSE treats CR as line terminator)
      buffer = buffer.replace(/\r/g, '\n')

      // Restore the trailing \r for the next iteration
      buffer += trailingCr

      // Look for event boundaries
      let i = buffer.indexOf('\n\n')
      while (i !== -1) {
        const event = parseBlock(buffer.slice(0, i))
        buffer = buffer.slice(i + 2)
        if (event) yield event
        i = buffer.indexOf('\n\n')
      }
    }

    // After stream ends, convert any remaining \r to \n and emit final block
    const tail = parseBlock(buffer.replace(/\r/g, '\n').trim())
    if (tail) yield tail
  } finally {
    reader.releaseLock()
  }
}
