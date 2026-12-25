import type { CaptureGlobal } from './global'
import { captureRegion } from './region'

const api: CaptureGlobal = { captureRegion }

window.ZidlCapture = api
