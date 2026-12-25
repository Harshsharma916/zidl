import { classifyHttpError, isAbortError, ProviderError } from './errors'

export interface StreamInit {
  headers: Record<string, string>
  body: unknown
  signal: AbortSignal
}

/** A blocked request (offline, or the host page's CSP) surfaces as a TypeError. */
function asNetworkError(e: unknown): never {
  if (isAbortError(e)) throw e
  throw new ProviderError('network', 'Could not reach the provider')
}

export async function openStream(
  fetchImpl: typeof fetch,
  url: string,
  init: StreamInit,
): Promise<ReadableStream<Uint8Array>> {
  let res: Response
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...init.headers },
      body: JSON.stringify(init.body),
      signal: init.signal,
    })
  } catch (e) {
    asNetworkError(e)
  }
  if (!res.ok) throw classifyHttpError(res.status, await res.text().catch(() => ''))
  if (!res.body) throw new ProviderError('server', 'Provider returned no stream')
  return res.body
}

export async function getJson<T>(
  fetchImpl: typeof fetch,
  url: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<T> {
  let res: Response
  try {
    res = await fetchImpl(url, { headers, signal })
  } catch (e) {
    asNetworkError(e)
  }
  if (!res.ok) throw classifyHttpError(res.status, await res.text().catch(() => ''))
  return (await res.json()) as T
}
