// The board a demo visitor (no Zidl key) works on: kept in this browser only,
// as one row in the local database's meta table, so it survives a reload and
// never touches the network. IndexedDB rather than the shared localStorage
// entry, because a board with drawings can outgrow what that entry should hold.
import type { Session } from '@common/session'
import { db } from '@/utils/db'

const KEY = 'demoBoard'

export async function readDemoBoard(): Promise<Session | null> {
  try {
    const row = await db.meta.get(KEY)
    return row ? (JSON.parse(row.value) as Session) : null
  } catch (e) {
    console.error('[zidl] could not read the demo board', e)
    return null
  }
}

export async function writeDemoBoard(board: Session): Promise<void> {
  try {
    await db.meta.put({ key: KEY, value: JSON.stringify(board) })
  } catch (e) {
    console.error('[zidl] could not save the demo board', e)
  }
}
