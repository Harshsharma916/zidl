import { useCallback, useEffect, useRef, useState } from "react";
import type { Step, Task } from "@common/session";
import * as stepBuffer from "@/utils/stepBuffer";
import { readUiState, writeUiState } from "@/utils/uiState";
import { startRecorder, type RecorderHandle } from "../utils/recorder";
import { mergeSteps } from "../utils/steps";
import type { RecorderState } from "../RecorderStrip";

/**
 * The whole life of a step recording: arming it, pausing it, discarding it, and
 * the one path by which it reaches a task.
 *
 * Three rules shape everything here.
 *
 * 1. Recording is explicitly armed. No listeners touch the host page until Start
 *    is pressed. The cost of that choice, stated plainly, is that a task you hit
 *    before pressing Start has no recording to attach — the recorder is
 *    predictable rather than always-on.
 * 2. A reload must not end a take. The step buffer survives a reload by design,
 *    so the recording has to as well; otherwise steps captured before the reload
 *    could never reach a task. Testers reload constantly mid-hunt.
 * 3. Stop is a discard. The only way a recording reaches a task is `attachTo` —
 *    which is called when a task is *pinned*, not when one is edited.
 */
export function useStepRecorder({
  onAttached,
  saveTask,
}: {
  /** Called after a buffer lands on a task, so the panel can re-read it. */
  onAttached: () => Promise<void> | void;
  /** Persists the task carrying the attached steps — the board, not a store this hook owns.
   * Its own success/failure result (if any) is not this hook's concern. */
  saveTask: (task: Task) => Promise<unknown>;
}) {
  const [bufferedSteps, setBufferedSteps] = useState<Step[]>([]);
  // Restored from storage, so a reload comes back to the take you were in.
  const [state, setState] = useState<RecorderState>(() => readUiState().recorder);
  const handleRef = useRef<RecorderHandle | null>(null);
  // The in-flight buffer write, so attach and stop can wait for it to land.
  const pendingWriteRef = useRef<Promise<void> | null>(null);

  const arm = useCallback(
    (phase: "recording" | "paused") => {
      if (handleRef.current) return;
      const handle = startRecorder(window, (batch) => {
        // Tracked so attach can await it: `stop()` flushes synchronously into
        // this sink, but the write it kicks off is async — taking the buffer
        // without waiting would miss the final batch and strand it.
        pendingWriteRef.current = stepBuffer
          .appendSteps(batch)
          .then(() => stepBuffer.listSteps())
          .then(setBufferedSteps)
          .catch((e) => console.error("[zidl] step buffer write failed", e));
      });
      handleRef.current = handle;
      if (phase === "paused") handle.pause();
      setState(phase);
    },
    [],
  );

  // Re-arm to whatever phase was persisted, and reload the buffer that is still
  // sitting in the table (rule 2).
  useEffect(() => {
    const phase = readUiState().recorder;
    if (phase !== "idle") {
      arm(phase);
      stepBuffer
        .listSteps()
        .then(setBufferedSteps)
        .catch(() => setBufferedSteps([]));
    }
    return () => {
      handleRef.current?.stop();
      handleRef.current = null;
    };
  }, [arm]);

  // Persist the phase so the effect above can restore it.
  useEffect(() => {
    writeUiState({ recorder: state });
  }, [state]);

  /** Wait for any in-flight buffer write to land. Never rejects. */
  const settleWrites = async () => {
    try {
      await pendingWriteRef.current;
    } catch {
      /* already logged by the sink */
    }
  };

  const start = useCallback(() => arm("recording"), [arm]);

  /** Whether a recorder is live right now. A ref, so it is never a render behind. */
  const isArmed = useCallback(() => handleRef.current !== null, []);

  // Clearing the table as well as the handle means a stopped recorder leaves
  // nothing behind for the next take to inherit (rule 3).
  const stop = useCallback(async () => {
    handleRef.current?.stop();
    handleRef.current = null;
    setState("idle");
    setBufferedSteps([]);
    // Wait for the flush stop() just triggered before clearing, or its write
    // lands after the clear and the discarded take survives into the next one.
    await settleWrites();
    try {
      await stepBuffer.clearSteps();
    } catch (e) {
      console.error("[zidl] discarding the step buffer failed", e);
    }
  }, []);

  const togglePause = useCallback((paused: boolean) => {
    const handle = handleRef.current;
    if (!handle) return;
    if (paused) handle.pause();
    else handle.resume();
    setState(handle.isPaused() ? "paused" : "recording");
  }, []);

  /**
   * Close out the recording onto a task: stop capturing, then move the whole
   * buffer across. This is the only path from a recording to a task.
   */
  const attachTo = useCallback(
    async (task: Task) => {
      handleRef.current?.stop();
      handleRef.current = null;
      setState("idle");
      // stop() flushed synchronously into the sink; let that write land before
      // taking the buffer, or the final batch is missed and stranded.
      await settleWrites();
      try {
        // `task` is the one the caller just saved, not a re-read from a list —
        // there is no fresher copy to race against.
        // Read-and-clear atomically via takeSteps(): a plain listSteps() followed
        // by clearSteps() leaves a window where the recorder's own debounced flush
        // can land in between and be destroyed without ever reaching the task.
        const steps = await stepBuffer.takeSteps();
        if (steps.length === 0) return;
        try {
          await saveTask({
            ...task,
            steps: mergeSteps(task.steps ?? [], steps),
            updatedAt: Date.now(),
          });
        } catch (e) {
          // The steps are already out of the buffer at this point — a write
          // failure must not destroy them, and the SDK must never throw into
          // the host page, so put them back and log instead. That restore is
          // itself guarded: a second failure here must not escape either.
          try {
            await stepBuffer.appendSteps(steps);
            console.error("[zidl] attach steps failed", e);
            setBufferedSteps(await stepBuffer.listSteps());
          } catch (restoreError) {
            console.error(
              "[zidl] attach steps failed, and restoring the buffer also failed",
              restoreError,
            );
          }
          return;
        }
        setBufferedSteps([]);
        await onAttached();
      } catch (e) {
        console.error("[zidl] attach steps failed", e);
      }
    },
    [onAttached, saveTask],
  );

  return { state, bufferedSteps, isArmed, start, stop, togglePause, attachTo };
}
