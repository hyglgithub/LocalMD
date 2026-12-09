import type { DocNode } from './types'

const DB_NAME = 'litedocs-fs'
const DB_VERSION = 1
const STORE_NAME = 'handles'
const ROOT_KEY = 'workspace'

export interface StoredWorkspace {
  handle: FileSystemDirectoryHandle
  name: string
  savedAt: number
}

export function fsSupported(): boolean {
  return (
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
      'function' || 'getDirectory' in navigator.storage
  )
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'))
      return
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function runStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode)
        const request = run(tx.objectStore(STORE_NAME))
        request.onsuccess = () => resolve(request.result as T)
        request.onerror = () => reject(request.error)
      }),
  )
}

export async function saveWorkspaceHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const record: StoredWorkspace = {
      handle,
      name: handle.name || '本地文件夹',
      savedAt: Date.now(),
    }
    await runStore('readwrite', (store) => store.put(record, ROOT_KEY))
  } catch (error) {
    console.warn('[workspacePersistence] failed to save workspace handle', error)
  }
}

export async function loadWorkspaceRecord(): Promise<StoredWorkspace | null> {
  try {
    const raw = await runStore<StoredWorkspace | FileSystemDirectoryHandle | undefined>(
      'readonly',
      (store) => store.get(ROOT_KEY),
    )
    if (!raw) return null
    if ('handle' in raw) return raw
    if (raw.kind === 'directory') {
      return { handle: raw, name: raw.name || '本地文件夹', savedAt: Date.now() }
    }
    return null
  } catch {
    return null
  }
}

export async function clearWorkspaceRecord(): Promise<void> {
  try {
    await runStore('readwrite', (store) => store.delete(ROOT_KEY))
  } catch {
    // Ignore cleanup failures.
  }
}

function permissionApi(handle: FileSystemDirectoryHandle): {
  queryPermission?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>
  requestPermission?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>
} {
  return handle as unknown as {
    queryPermission?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>
    requestPermission?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>
  }
}

export async function queryWorkspacePermission(
  handle: FileSystemDirectoryHandle,
): Promise<PermissionState> {
  const api = permissionApi(handle)
  if (typeof api.queryPermission !== 'function') return 'granted'
  try {
    return await api.queryPermission({ mode: 'readwrite' })
  } catch {
    return 'denied'
  }
}

export async function requestWorkspacePermission(
  handle: FileSystemDirectoryHandle,
): Promise<PermissionState> {
  const api = permissionApi(handle)
  if (typeof api.requestPermission !== 'function') {
    return queryWorkspacePermission(handle)
  }
  try {
    return await api.requestPermission({ mode: 'readwrite' })
  } catch {
    return 'denied'
  }
}

export async function ensurePermission(
  handle: FileSystemDirectoryHandle,
  request = true,
): Promise<boolean> {
  const state = request
    ? await requestWorkspacePermission(handle)
    : await queryWorkspacePermission(handle)
  return state === 'granted'
}

async function listEntries(
  dir: FileSystemDirectoryHandle,
): Promise<{ name: string; handle: FileSystemHandle }[]> {
  const anyDir = dir as unknown as {
    entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>
    values?: () => AsyncIterableIterator<FileSystemHandle>
  }
  const result: { name: string; handle: FileSystemHandle }[] = []
  if (typeof anyDir.entries === 'function') {
    for await (const [name, handle] of anyDir.entries()) result.push({ name, handle })
  } else if (typeof anyDir.values === 'function') {
    for await (const handle of anyDir.values()) result.push({ name: handle.name, handle })
  }
  return result
}

function newId(): string {
  return `f${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`
}

function titleFrom(content: string, filename: string): string {
  const firstLine =
    content
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? ''
  const title = firstLine.replace(/^#{1,6}\s+/, '').trim()
  return title || filename.replace(/\.md$/i, '')
}

async function readText(file: FileSystemFileHandle): Promise<string> {
  return (await file.getFile()).text()
}

async function writeText(
  dir: FileSystemDirectoryHandle,
  name: string,
  content: string,
): Promise<void> {
  const file = await dir.getFileHandle(name, { create: true })
  const writable = await file.createWritable()
  await writable.write(content)
  await writable.close()
}

async function getDir(
  root: FileSystemDirectoryHandle,
  path: string,
  create = true,
): Promise<FileSystemDirectoryHandle> {
  let dir = root
  for (const part of path.split('/').filter(Boolean)) {
    dir = await dir.getDirectoryHandle(part, { create })
  }
  return dir
}

export function dirname(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(0, index) : ''
}

export function basename(path: string): string {
  return path.split('/').pop() ?? path
}

export function sanitizeName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
  return cleaned || '未命名'
}

export async function scanTree(root: FileSystemDirectoryHandle): Promise<DocNode[]> {
  const folders: DocNode[] = []
  const docs: DocNode[] = []

  for (const entry of await listEntries(root)) {
    if (entry.name.startsWith('.')) continue
    if (entry.handle.kind === 'file' && entry.name.toLowerCase().endsWith('.md')) {
      const content = await readText(entry.handle as FileSystemFileHandle)
      docs.push({
        id: newId(),
        type: 'doc',
        title: titleFrom(content, entry.name),
        content,
        path: entry.name,
      })
    } else if (entry.handle.kind === 'directory') {
      const children: DocNode[] = []
      for (const child of await listEntries(entry.handle as FileSystemDirectoryHandle)) {
        if (
          child.name.startsWith('.') ||
          child.handle.kind !== 'file' ||
          !child.name.toLowerCase().endsWith('.md')
        ) {
          continue
        }
        const content = await readText(child.handle as FileSystemFileHandle)
        children.push({
          id: newId(),
          type: 'doc',
          title: titleFrom(content, child.name),
          content,
          path: `${entry.name}/${child.name}`,
        })
      }
      folders.push({
        id: newId(),
        type: 'folder',
        title: entry.name,
        expanded: false,
        children,
        path: entry.name,
      })
    }
  }

  return [...folders, ...docs]
}

export async function writeDoc(
  root: FileSystemDirectoryHandle,
  path: string,
  content: string,
): Promise<void> {
  const dir = await getDir(root, dirname(path), true)
  await writeText(dir, basename(path), content)
}

export async function readFileByPath(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<File | null> {
  try {
    const dir = await getDir(root, dirname(path), false)
    const file = await dir.getFileHandle(basename(path))
    return await file.getFile()
  } catch {
    return null
  }
}

export async function createDocFile(
  root: FileSystemDirectoryHandle,
  folderPath: string,
  title: string,
  content: string,
): Promise<{ path: string; name: string }> {
  const dir = await getDir(root, folderPath, true)
  const base = sanitizeName(title)
  const names = new Set((await listEntries(dir)).map((entry) => entry.name))
  let name = `${base}.md`
  let index = 1
  while (names.has(name)) {
    name = `${base} (${index}).md`
    index += 1
  }
  await writeText(dir, name, content)
  return { path: folderPath ? `${folderPath}/${name}` : name, name }
}

export async function createFolderDir(
  root: FileSystemDirectoryHandle,
  title: string,
): Promise<string> {
  const base = sanitizeName(title)
  const names = new Set((await listEntries(root)).map((entry) => entry.name))
  let name = base
  let index = 1
  while (names.has(name)) {
    name = `${base} (${index})`
    index += 1
  }
  await root.getDirectoryHandle(name, { create: true })
  return name
}

async function copyFileEntry(
  sourceDir: FileSystemDirectoryHandle,
  name: string,
  targetDir: FileSystemDirectoryHandle,
  targetName = name,
): Promise<void> {
  const source = await sourceDir.getFileHandle(name)
  const target = await targetDir.getFileHandle(targetName, { create: true })
  const writable = await target.createWritable()
  await writable.write(await source.getFile())
  await writable.close()
}

async function copyDirRecursive(
  source: FileSystemDirectoryHandle,
  targetParent: FileSystemDirectoryHandle,
  name: string,
): Promise<void> {
  const target = await targetParent.getDirectoryHandle(name, { create: true })
  for (const entry of await listEntries(source)) {
    if (entry.handle.kind === 'file') {
      await copyFileEntry(source, entry.name, target)
    } else {
      await copyDirRecursive(entry.handle as FileSystemDirectoryHandle, target, entry.name)
    }
  }
}

export async function renameFolderDir(
  root: FileSystemDirectoryHandle,
  oldPath: string,
  title: string,
): Promise<string> {
  const base = sanitizeName(title)
  const names = new Set((await listEntries(root)).map((entry) => entry.name))
  let name = base
  let index = 1
  while (names.has(name) && name !== oldPath) {
    name = `${base} (${index})`
    index += 1
  }
  if (name === oldPath) return oldPath

  const source = await root.getDirectoryHandle(oldPath)
  await copyDirRecursive(source, root, name)
  await root.removeEntry(oldPath, { recursive: true })
  return name
}

export async function moveDocFile(
  root: FileSystemDirectoryHandle,
  oldPath: string,
  targetFolderPath: string,
): Promise<string> {
  const sourceDir = await getDir(root, dirname(oldPath), false)
  const name = basename(oldPath)
  if (dirname(oldPath) === targetFolderPath) return oldPath

  const targetDir = await getDir(root, targetFolderPath, true)
  const names = new Set((await listEntries(targetDir)).map((entry) => entry.name))
  let targetName = name
  if (names.has(targetName)) {
    const base = name.replace(/\.md$/i, '')
    let index = 1
    while (names.has(`${base} (${index}).md`)) index += 1
    targetName = `${base} (${index}).md`
  }
  await copyFileEntry(sourceDir, name, targetDir, targetName)
  await sourceDir.removeEntry(name)
  return targetFolderPath ? `${targetFolderPath}/${targetName}` : targetName
}

export async function deletePath(
  root: FileSystemDirectoryHandle,
  path: string,
  kind: 'doc' | 'folder',
): Promise<void> {
  const dir = await getDir(root, dirname(path), false)
  await dir.removeEntry(basename(path), { recursive: kind === 'folder' })
}
