/** A viewport rect in CSS pixels. */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface CapturedImage {
  mediaType: 'image/png' | 'image/jpeg'
  dataUrl: string
  /** Decoded size, what the task image limit counts. */
  bytes: number
  width: number
  height: number
}

/** What capture.js publishes. Embed code imports this type only. */
export interface CaptureGlobal {
  captureRegion(win: Window, rect: Rect): Promise<CapturedImage>
}

declare global {
  interface Window {
    ZidlCapture?: CaptureGlobal
  }
}
