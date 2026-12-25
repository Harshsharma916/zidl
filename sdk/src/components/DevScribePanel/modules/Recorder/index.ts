// Step recording: capturing what the tester did, showing it, and moving it onto
// a bug.
//
// `utils/recorder` is the capture engine (listeners on the host page, batched
// into the step buffer); `useStepRecorder` owns its lifecycle and the rules
// about when a take starts, survives a reload, is discarded, or is attached.
// `RecorderStrip` is the control surface and `StepList` the read-back.
export { default as RecorderStrip, type RecorderState } from './RecorderStrip'
export { default as StepList } from './StepList'
export { useStepRecorder } from './hooks/useStepRecorder'
export { startRecorder, FLUSH_MS, type RecorderHandle } from './utils/recorder'
export { toPlaywright } from './utils/playwright'
export { groupByTab, mergeSteps } from './utils/steps'
