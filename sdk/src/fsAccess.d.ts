// The File System Access API, and the e2e workspace hook. TypeScript 5.9's DOM
// lib has the handle types but not the picker, the permission calls, or entries().
interface FileSystemHandle {
  queryPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
}

interface FileSystemDirectoryHandle {
  entries(): AsyncIterableIterator<[string, FileSystemFileHandle | FileSystemDirectoryHandle]>
}

interface Window {
  showDirectoryPicker?(options?: { mode?: 'read' | 'readwrite'; id?: string }): Promise<FileSystemDirectoryHandle>
  /** e2e only: an in-memory repo, since a folder picker cannot be automated. */
  __ZIDL_TEST_WORKSPACE__?: Record<string, string>
}
