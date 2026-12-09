import Vditor from 'vditor'
import 'vditor/dist/index.css'
import './style.css'
import type { DocNode } from './types'
import * as fs from './fs'
import { resolveRestoreAction } from './restoreDecision'
import {
  collectDocs,
  detachNode,
  findDoc,
  findNode,
  firstDocId,
  loadTree,
  pathOf,
  saveTree,
  uid,
} from './store'

const ACTIVE_KEY = 'litedocs:active:v2'

type DropPos = 'before' | 'after' | 'inside'

interface MenuEntry {
  label: string
  danger?: boolean
  run: () => void
}

function $<T extends Element = HTMLElement>(selector: string): T {
  const el = document.querySelector<T>(selector)
  if (!el) throw new Error(`element not found: ${selector}`)
  return el
}

const treeEl = $('#tree')
const editorEl = $('#editor')
const saveEl = $('#save-state')
const searchInput = $('#search-input') as unknown as HTMLInputElement
const searchClear = $('#search-clear') as unknown as HTMLButtonElement
const toggleAllBtn = $('#toggle-all-btn') as unknown as HTMLButtonElement
const localBtn = $('#local-btn') as unknown as HTMLButtonElement
const restoreBanner = $('#restore-banner') as unknown as HTMLElement
const sidebarEl = $('#sidebar')
const backdropEl = $('#sidebar-backdrop')
const sidebarToggle = $('#sidebar-toggle') as unknown as HTMLButtonElement

const DOC_ICON =
  '<svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor"><path d="M2 1.75C2 .784 2.784 0 3.75 0h6.586c.464 0 .909.184 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v9.586A1.75 1.75 0 0 1 13.25 16h-9.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h9.5a.25.25 0 0 0 .25-.25V6h-2.75A1.75 1.75 0 0 1 9 4.25V1.5Zm6.75.062V4.25c0 .138.112.25.25.25h2.688l-.011-.013-2.914-2.914-.013-.011Z"/></svg>'
const FOLDER_ICON =
  '<svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor"><path d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2C6.07 1.26 5.55 1 5 1H1.75Z"/></svg>'
const CHEVRON_ICON =
  '<svg viewBox="0 0 10 10" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 1.8 6.6 5l-3.4 3.2"/></svg>'
const MORE_ICON =
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><circle cx="3.2" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12.8" cy="8" r="1.1"/></svg>'
const SEARCH_ICON =
  '<svg viewBox="0 0 16 16" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><circle cx="7.2" cy="7.2" r="4.4"/><path d="m10.6 10.6 3 3"/></svg>'

const tree = loadTree()
sortRoot()
saveTree(tree)

let activeId = localStorage.getItem(ACTIVE_KEY) ?? firstDocId(tree) ?? ''
let query = ''
let saveTimer: number | undefined
let dragId: string | null = null
let dropTarget: { id: string; pos: DropPos } | null = null
let openMenuEl: HTMLElement | null = null
let fsRoot: FileSystemDirectoryHandle | null = null
let fsName = ''
let storedWorkspace: fs.StoredWorkspace | null = null
let restoreNoticeTimer: number | undefined
const imageUrlCache = new Map<string, { url: string; raw: string }>()
const hydratedImages = new WeakSet<HTMLImageElement>()
const missingImages = new WeakSet<HTMLImageElement>()
let imageHydrateTimer: number | undefined
let hydratingImages = false

/** 根级始终文件夹在前、文档在后，各自保持原有相对顺序 */
function sortRoot(): void {
  tree.sort((a, b) => {
    if (a.type === b.type) return 0
    return a.type === 'folder' ? -1 : 1
  })
}

function nowText(): string {
  return new Date().toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** 文档标题取正文第一行；如果第一行是 Markdown 标题，去掉 # 号 */
function deriveTitle(markdown: string): string {
  const firstLine =
    markdown
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? ''
  return firstLine.replace(/^#{1,6}\s+/, '').trim()
}

/** 把工具栏的「斜体 <Ctrl+I>」拆成「斜体 / Ctrl I」两行提示 */
function simplifyToolbarTips(): void {
  document
    .querySelectorAll<HTMLButtonElement>('#editor .vditor-toolbar button[aria-label]')
    .forEach((button) => {
      const aria = button.getAttribute('aria-label') ?? ''
      const match = aria.match(/^(.*?)\s*<([^>]+)>$/)
      const label = (match?.[1] ?? aria).trim()
      const shortcut = match?.[2]?.replace(/\+/g, ' ').trim()
      button.dataset.tip = shortcut ? `${label}\n${shortcut}` : label
    })
}

function setSaveState(text: string): void {
  saveEl.textContent = text
}

/* ---------- 轻提示与确认弹层 ---------- */

let toastEl: HTMLElement | null = null
let toastTimer: number | undefined

function showToast(message: string): void {
  if (!toastEl) {
    toastEl = document.createElement('div')
    toastEl.className = 'toast'
    toastEl.setAttribute('role', 'status')
    document.body.append(toastEl)
  }
  toastEl.textContent = message
  toastEl.classList.add('show')
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => toastEl?.classList.remove('show'), 3200)
}

interface ConfirmOptions {
  danger?: boolean
  confirmText?: string
  cancelText?: string
}

function confirmDialog(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return new Promise((resolve) => {
    const mask = document.createElement('div')
    mask.className = 'dialog-mask'

    const dialog = document.createElement('div')
    dialog.className = 'dialog'
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')

    const text = document.createElement('div')
    text.className = 'dialog-message'
    text.textContent = message

    const actions = document.createElement('div')
    actions.className = 'dialog-actions'

    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.className = 'dialog-btn'
    cancel.textContent = options.cancelText ?? '取消'

    const ok = document.createElement('button')
    ok.type = 'button'
    ok.className = `dialog-btn ${options.danger ? 'danger' : 'primary'}`
    ok.textContent = options.confirmText ?? '确定'

    const finish = (value: boolean): void => {
      document.removeEventListener('keydown', onKey)
      mask.remove()
      resolve(value)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        finish(false)
      }
    }

    cancel.addEventListener('click', () => finish(false))
    ok.addEventListener('click', () => finish(true))
    document.addEventListener('keydown', onKey)

    actions.append(cancel, ok)
    dialog.append(text, actions)
    mask.append(dialog)
    document.body.append(mask)
    ok.focus()
  })
}

function setSidebarOpen(open: boolean): void {
  sidebarEl.classList.toggle('open', open)
  backdropEl.classList.toggle('open', open)
  sidebarToggle.setAttribute('aria-expanded', String(open))
}

function persistDoc(doc: DocNode): void {
  if (!fsRoot || !doc.path) return
  void fs.writeDoc(fsRoot, doc.path, doc.content ?? '').catch((error) => {
    console.error(error)
    setSaveState('保存失败')
  })
}

function scheduleSave(): void {
  setSaveState('保存中…')
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    const doc = findDoc(tree, activeId)
    saveTree(tree)
    if (doc) persistDoc(doc)
    setSaveState(`已保存 ${nowText()}`)
  }, 500)
}

function flushSave(): void {
  window.clearTimeout(saveTimer)
  const doc = findDoc(tree, activeId)
  if (doc) {
    doc.content = getMarkdown()
    saveTree(tree)
    persistDoc(doc)
  }
}

/* ---------- 本地相对图片 ---------- */

function normalizeImagePath(input: string): string {
  const parts: string[] = []
  for (const part of input.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      parts.pop()
      continue
    }
    parts.push(part)
  }
  return parts.join('/')
}

function clearImageCache(): void {
  for (const value of imageUrlCache.values()) URL.revokeObjectURL(value.url)
  imageUrlCache.clear()
}

async function resolveImageUrl(docPath: string, raw: string): Promise<string | null> {
  if (!fsRoot || !raw) return null

  let clean = raw.split('#')[0].split('?')[0]
  try {
    clean = decodeURIComponent(clean)
  } catch {
    // keep the original when it is not valid URL encoding
  }
  clean = clean.replace(/\\/g, '/')

  if (/^file:\/\//i.test(clean)) {
    try {
      clean = new URL(clean).pathname
    } catch {
      return null
    }
    clean = clean.replace(/^\/([a-zA-Z]:)/, '$1')
  }

  if (/^(?:https?:|data:|blob:|\/\/)/i.test(clean)) return null

  const isDrivePath = /^[a-zA-Z]:\//.test(clean)
  if (!isDrivePath && /^[a-z][a-z0-9+.-]*:/i.test(clean)) return null

  const docDir = fs.dirname(docPath)
  let path: string
  if (isDrivePath) {
    // Typora 常把图片写成 E:\Markdown\xxx.assets\a.png，映射到当前打开的文件夹
    const marker = `/${fsName}/`
    const markerIndex = fsName
      ? clean.toLowerCase().indexOf(marker.toLowerCase())
      : -1
    if (markerIndex < 0) return null
    path = normalizeImagePath(clean.slice(markerIndex + marker.length))
  } else if (clean.startsWith('/')) {
    path = normalizeImagePath(clean.slice(1))
  } else {
    path = normalizeImagePath(docDir ? `${docDir}/${clean}` : clean)
  }
  if (!path) return null

  const candidates = [path]
  const relative = clean.replace(/^\.\//, '')
  if (!isDrivePath && !clean.startsWith('/') && relative.startsWith('assets/')) {
    // 兼容 Typora 的 X.assets 目录：Markdown 写 assets/a.png，实际在 X.assets/a.png
    const docBase = fs.basename(docPath).replace(/\.md$/i, '')
    const fallback = normalizeImagePath(
      `${docDir ? `${docDir}/` : ''}${docBase}.assets/${relative.slice('assets/'.length)}`,
    )
    if (fallback && fallback !== path) candidates.push(fallback)
  }

  for (const candidate of candidates) {
    const cacheKey = `${candidate}|${raw}`
    const cached = imageUrlCache.get(cacheKey)
    if (cached) return cached.url

    const file = await fs.readFileByPath(fsRoot, candidate)
    if (!file) continue

    const url = URL.createObjectURL(file)
    imageUrlCache.set(cacheKey, { url, raw })
    return url
  }
  return null
}

async function hydrateImages(): Promise<void> {
  if (!fsRoot || hydratingImages) return
  const doc = findDoc(tree, activeId)
  if (!doc?.path) return

  const images = Array.from(editorEl.querySelectorAll<HTMLImageElement>('img'))
  if (images.length === 0) return

  hydratingImages = true
  try {
    for (const img of images) {
      if (hydratedImages.has(img) || missingImages.has(img)) continue
      const raw = img.getAttribute('src') ?? ''
      if (!raw || raw.startsWith('blob:')) continue
      const url = await resolveImageUrl(doc.path, raw)
      if (!url) {
        missingImages.add(img)
        continue
      }
      hydratedImages.add(img)
      img.setAttribute('src', url)
    }
  } finally {
    hydratingImages = false
  }
}

function scheduleImageHydration(): void {
  window.clearTimeout(imageHydrateTimer)
  imageHydrateTimer = window.setTimeout(() => void hydrateImages(), 80)
}

/** 把编辑器里为了显示而替换的 Blob URL 还原成 Markdown 原始相对路径 */
function getMarkdown(): string {
  let markdown = vditor.getValue()
  for (const { url, raw } of imageUrlCache.values()) {
    if (markdown.includes(url)) markdown = markdown.split(url).join(raw)
  }
  return markdown
}

const vditor = new Vditor('editor', {
  cdn: '/vditor',
  mode: 'ir',
  height: '100%',
  placeholder: '开始写点什么，支持 Markdown…',
  cache: { enable: false },
  toolbar: [
    'headings',
    'bold',
    'italic',
    'strike',
    '|',
    'list',
    'ordered-list',
    'check',
    '|',
    'quote',
    'code',
    'inline-code',
    '|',
    'link',
    'table',
    '|',
    'undo',
    'redo',
  ],
  toolbarConfig: { pin: true },
  counter: { enable: true, type: 'text' },
  input: () => {
    const doc = findDoc(tree, activeId)
    if (!doc) return
    const value = getMarkdown()
    if (value === doc.content) return
    doc.content = value
    const title = deriveTitle(value)
    if (title && title !== doc.title) {
      doc.title = title
      renderTree()
    }
    scheduleSave()
  },
  after: () => {
    simplifyToolbarTips()
    if (!findDoc(tree, activeId)) {
      activeId = firstDocId(tree) ?? ''
    }
    renderAll()
    void tryRestoreFs()
  },
})

const imageObserver = new MutationObserver(() => scheduleImageHydration())
imageObserver.observe(editorEl, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['src'],
})

/* ---------- 树渲染 ---------- */

function hasFolder(nodes: DocNode[]): boolean {
  return nodes.some(
    (node) => node.type === 'folder' || (node.children ? hasFolder(node.children) : false),
  )
}

function hasExpanded(nodes: DocNode[]): boolean {
  return nodes.some(
    (node) =>
      node.type === 'folder' &&
      (node.expanded === true || (node.children ? hasExpanded(node.children) : false)),
  )
}

function updatePaths(node: DocNode, newPath: string): void {
  const oldPath = node.path
  if (!oldPath) return
  node.path = newPath
  for (const child of node.children ?? []) {
    if (child.path?.startsWith(`${oldPath}/`)) {
      child.path = `${newPath}/${child.path.slice(oldPath.length + 1)}`
    }
  }
}

function updateTreeActions(): void {
  const anyExpanded = hasExpanded(tree)
  toggleAllBtn.disabled = !hasFolder(tree)
  toggleAllBtn.classList.toggle('collapsed', !anyExpanded)
  toggleAllBtn.title = anyExpanded ? '全部折叠' : '全部展开'
  toggleAllBtn.setAttribute('aria-label', toggleAllBtn.title)
  localBtn.classList.toggle('connected', Boolean(fsRoot))
  localBtn.title = fsRoot ? `已连接：${fsName}（点击更换）` : '连接本地文件夹'
  localBtn.setAttribute('aria-label', localBtn.title)
}

function setAllExpanded(expanded: boolean): void {
  const walk = (nodes: DocNode[]): void => {
    for (const node of nodes) {
      if (node.type === 'folder') {
        node.expanded = expanded
        walk(node.children ?? [])
      }
    }
  }
  walk(tree)
  saveTree(tree)
  renderTree()
}

function focusRow(id: string): void {
  window.requestAnimationFrame(() => {
    treeEl.querySelector<HTMLElement>(`.tree-row[data-id="${id}"]`)?.focus()
  })
}

function moveRowFocus(row: HTMLElement, delta: number): void {
  const rows = Array.from(treeEl.querySelectorAll<HTMLElement>('.tree-row'))
  const index = rows.indexOf(row)
  rows[index + delta]?.focus()
}

function toggleFolder(node: DocNode): void {
  node.expanded = !node.expanded
  saveTree(tree)
  renderTree()
  focusRow(node.id)
}

function onRowKeydown(event: KeyboardEvent, node: DocNode, row: HTMLElement): void {
  // 只处理行本身获得焦点时的按键，避免重命名输入框等内部控件冒泡触发
  if (event.target !== row) return
  if (node.type === 'folder') {
    if (event.key === 'ArrowRight' && !node.expanded) {
      event.preventDefault()
      node.expanded = true
      saveTree(tree)
      renderTree()
      focusRow(node.id)
      return
    }
    if (event.key === 'ArrowLeft' && node.expanded) {
      event.preventDefault()
      node.expanded = false
      saveTree(tree)
      renderTree()
      focusRow(node.id)
      return
    }
  }
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    if (node.type === 'folder') toggleFolder(node)
    else selectDoc(node.id)
    return
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    moveRowFocus(row, event.key === 'ArrowDown' ? 1 : -1)
  }
}

function buildRow(node: DocNode, depth = 0): HTMLElement {
  const row = document.createElement('div')
  row.className = 'tree-row'
  if (depth > 0) row.classList.add('nested')
  if (node.id === activeId) row.classList.add('active')
  row.dataset.id = node.id
  row.draggable = true
  row.tabIndex = 0
  row.setAttribute('role', 'treeitem')
  row.setAttribute('aria-selected', String(node.id === activeId))
  if (node.type === 'folder') {
    row.setAttribute('aria-expanded', String(Boolean(node.expanded)))
  }

  const icon = document.createElement('span')
  icon.className = `node-icon ${node.type}`
  icon.innerHTML = node.type === 'folder' ? FOLDER_ICON : DOC_ICON
  row.append(icon)

  const title = document.createElement('span')
  title.className = 'row-title'

  const label = document.createElement('span')
  label.className = 'node-label'
  label.textContent = node.title || '无标题文档'
  label.title = node.title || '无标题文档'
  title.append(label)

  if (node.type === 'folder' && !node.expanded) {
    const chevron = document.createElement('span')
    chevron.className = 'row-chevron'
    chevron.innerHTML = CHEVRON_ICON
    title.append(chevron)
  }

  row.append(title)

  const more = document.createElement('button')
  more.className = 'row-more'
  more.type = 'button'
  more.title = '更多操作'
  more.innerHTML = MORE_ICON
  more.addEventListener('click', (event) => {
    event.stopPropagation()
    openMenu(node, more)
  })
  row.append(more)

  row.addEventListener('click', () => {
    if (node.type === 'folder') toggleFolder(node)
    else selectDoc(node.id)
  })
  row.addEventListener('keydown', (event) => onRowKeydown(event, node, row))

  attachDragAndDrop(row, node)
  return row
}

function renderTreeNode(node: DocNode, depth = 0): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'tree-node'
  wrap.append(buildRow(node, depth))

  if (node.type === 'folder' && node.expanded) {
    const children = document.createElement('div')
    children.className = 'tree-children'
    const list = node.children ?? []
    if (list.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'tree-child-empty'
      empty.textContent = '空文件夹'
      children.append(empty)
    } else {
      for (const child of list) children.append(renderTreeNode(child, depth + 1))
    }
    wrap.append(children)
  }
  return wrap
}

function appendHighlighted(el: HTMLElement, text: string, keyword: string): void {
  const lower = text.toLowerCase()
  let cursor = 0
  while (cursor < text.length) {
    const index = lower.indexOf(keyword, cursor)
    if (index < 0) {
      el.append(text.slice(cursor))
      break
    }
    if (index > cursor) el.append(text.slice(cursor, index))
    const mark = document.createElement('mark')
    mark.textContent = text.slice(index, index + keyword.length)
    el.append(mark)
    cursor = index + keyword.length
  }
}

function plainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^\s*[-+*]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function makeSnippet(content: string, keyword: string): string {
  const text = plainText(content)
  const lower = text.toLowerCase()
  const index = lower.indexOf(keyword)
  if (index < 0) return ''
  const start = Math.max(0, index - 24)
  const end = Math.min(text.length, index + keyword.length + 36)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`
}

function buildSearchRow(doc: DocNode, keyword: string, snippet: string): HTMLElement {
  const row = document.createElement('div')
  row.className = 'tree-row search-row'
  if (doc.id === activeId) row.classList.add('active')
  row.dataset.id = doc.id
  row.tabIndex = 0
  row.setAttribute('role', 'option')
  row.setAttribute('aria-selected', String(doc.id === activeId))

  const icon = document.createElement('span')
  icon.className = 'node-icon doc'
  icon.innerHTML = DOC_ICON
  row.append(icon)

  const text = document.createElement('span')
  text.className = 'search-text'

  const title = document.createElement('span')
  title.className = 'search-title node-label'
  appendHighlighted(title, doc.title || '无标题文档', keyword)
  text.append(title)

  const sub = document.createElement('span')
  sub.className = 'search-sub'
  if (snippet) {
    appendHighlighted(sub, snippet, keyword)
  } else {
    sub.textContent = pathOf(tree, doc.id).slice(0, -1).join(' / ') || '根目录'
  }
  text.append(sub)

  row.append(text)
  row.addEventListener('click', () => selectDoc(doc.id))
  row.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      selectDoc(doc.id)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      moveRowFocus(row, event.key === 'ArrowDown' ? 1 : -1)
    }
  })
  return row
}

function renderSearchResults(keyword: string): void {
  const hits = collectDocs(tree)
    .map((doc) => {
      const title = doc.title || '无标题文档'
      const content = doc.content ?? ''
      const titleHit = title.toLowerCase().includes(keyword)
      const contentHit = content.toLowerCase().includes(keyword)
      return {
        doc,
        titleHit,
        contentHit,
        snippet: contentHit && !titleHit ? makeSnippet(content, keyword) : '',
      }
    })
    .filter((hit) => hit.titleHit || hit.contentHit)

  if (hits.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'tree-empty'
    const icon = document.createElement('span')
    icon.innerHTML = SEARCH_ICON
    const text = document.createElement('span')
    text.textContent = `没有找到「${keyword}」`
    empty.append(icon, text)
    treeEl.append(empty)
    return
  }

  const summary = document.createElement('div')
  summary.className = 'search-summary'
  summary.textContent = `找到 ${hits.length} 篇文档`
  treeEl.append(summary)

  for (const hit of hits) {
    treeEl.append(buildSearchRow(hit.doc, keyword, hit.snippet))
  }
}

function renderTree(): void {
  treeEl.innerHTML = ''
  const keyword = query.trim().toLowerCase()
  if (keyword) {
    treeEl.setAttribute('role', 'listbox')
    renderSearchResults(keyword)
  } else {
    treeEl.setAttribute('role', 'tree')
    for (const node of tree) treeEl.append(renderTreeNode(node))
  }
  updateTreeActions()
}

/* ---------- 菜单 / 重命名 ---------- */

function closeMenu(): void {
  openMenuEl?.remove()
  openMenuEl = null
}

function openMenu(node: DocNode, anchor: HTMLElement): void {
  const entries: Array<MenuEntry | null> =
    node.type === 'folder'
      ? [
          { label: '新建文档', run: () => void createDoc(node.id) },
          null,
          { label: '重命名', run: () => startRename(node) },
          { label: '删除文件夹', danger: true, run: () => void deleteNode(node) },
        ]
      : [{ label: '删除文档', danger: true, run: () => void deleteNode(node) }]
  showMenu(anchor, entries)
}

function openCreateMenu(anchor: HTMLElement): void {
  showMenu(anchor, [
    { label: '新建文档', run: () => void createDoc() },
    { label: '新建文件夹', run: () => void createFolder() },
  ])
}

function showMenu(anchor: HTMLElement, entries: Array<MenuEntry | null>): void {
  closeMenu()
  const menu = document.createElement('div')
  menu.className = 'tree-menu'

  for (const entry of entries) {
    if (!entry) {
      const sep = document.createElement('div')
      sep.className = 'tree-menu-sep'
      menu.append(sep)
      continue
    }
    const item = document.createElement('button')
    item.type = 'button'
    item.className = `tree-menu-item${entry.danger ? ' danger' : ''}`
    item.textContent = entry.label
    item.addEventListener('click', (event) => {
      event.stopPropagation()
      closeMenu()
      entry.run()
    })
    menu.append(item)
  }

  menu.style.visibility = 'hidden'
  document.body.append(menu)

  const rect = anchor.getBoundingClientRect()
  const menuRect = menu.getBoundingClientRect()
  const left = Math.max(
    8,
    Math.min(rect.right - menuRect.width, window.innerWidth - menuRect.width - 8),
  )
  let top = rect.bottom + 6
  if (top + menuRect.height > window.innerHeight - 8) {
    top = rect.top - menuRect.height - 6
  }
  menu.style.left = `${left}px`
  menu.style.top = `${Math.max(8, top)}px`
  menu.style.visibility = 'visible'
  openMenuEl = menu
}

function startRename(node: DocNode): void {
  if (node.type !== 'folder') return
  const row = treeEl.querySelector<HTMLElement>(`.tree-row[data-id="${node.id}"]`)
  if (!row) return
  const label = row.querySelector<HTMLElement>('.node-label')
  if (!label) return

  row.draggable = false
  const input = document.createElement('input')
  input.className = 'rename-input'
  input.value = node.title || ''
  input.setAttribute('aria-label', '重命名')
  label.replaceWith(input)
  input.focus()
  input.select()

  let finished = false
  const commit = async (save: boolean): Promise<void> => {
    if (finished) return
    finished = true
    const value = input.value.trim()
    if (save && value) {
      let title = value
      if (fsRoot && node.path) {
        try {
          const newPath = await fs.renameFolderDir(fsRoot, node.path, value)
          updatePaths(node, newPath)
          clearImageCache()
          title = newPath
        } catch (error) {
          showToast(`重命名失败：${String(error)}`)
          renderTree()
          return
        }
      }
      node.title = title
      saveTree(tree)
    }
    renderTree()
  }

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      void commit(true)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      void commit(false)
    }
  })
  input.addEventListener('blur', () => void commit(true))
  input.addEventListener('click', (event) => event.stopPropagation())
  input.addEventListener('dblclick', (event) => event.stopPropagation())
}

async function deleteNode(node: DocNode): Promise<void> {
  const hasChildren = node.type === 'folder' && (node.children?.length ?? 0) > 0
  const suffix = hasChildren ? '及其中的所有内容' : ''
  const confirmed = await confirmDialog(
    `确定删除「${node.title || '无标题文档'}」${suffix}？`,
    { danger: true, confirmText: '删除' },
  )
  if (!confirmed) return

  if (fsRoot && node.path && node.path !== '') {
    try {
      await fs.deletePath(fsRoot, node.path, node.type)
      clearImageCache()
    } catch (error) {
      showToast(`删除失败：${String(error)}`)
      return
    }
  }

  detachNode(tree, node.id)
  if (!findDoc(tree, activeId)) activeId = firstDocId(tree) ?? ''
  if (activeId) localStorage.setItem(ACTIVE_KEY, activeId)
  else localStorage.removeItem(ACTIVE_KEY)
  saveTree(tree)
  renderAll()
}

/* ---------- 拖拽 ---------- */

function containsNode(node: DocNode, id: string): boolean {
  if (node.id === id) return true
  return (node.children ?? []).some((child) => containsNode(child, id))
}

function findSiblings(nodes: DocNode[], id: string): DocNode[] | null {
  if (nodes.some((node) => node.id === id)) return nodes
  for (const node of nodes) {
    if (node.children) {
      const hit = findSiblings(node.children, id)
      if (hit) return hit
    }
  }
  return null
}

function findParentOf(nodes: DocNode[], id: string): DocNode | null {
  for (const node of nodes) {
    if ((node.children ?? []).some((child) => child.id === id)) return node
    if (node.children) {
      const hit = findParentOf(node.children, id)
      if (hit) return hit
    }
  }
  return null
}

function clearDropStyles(): void {
  treeEl
    .querySelectorAll<HTMLElement>('.drop-before, .drop-after, .drop-inside')
    .forEach((el) => el.classList.remove('drop-before', 'drop-after', 'drop-inside'))
  treeEl.classList.remove('drop-root')
}

async function moveNode(id: string, targetId: string, pos: DropPos): Promise<void> {
  if (id === targetId) return
  const moving = findNode(tree, id)
  const target = findNode(tree, targetId)
  if (!moving || !target || containsNode(moving, targetId)) return

  // 只允许一级文件夹：文件夹只能留在根级
  if (moving.type === 'folder') {
    if (pos === 'inside' || findParentOf(tree, targetId)) return
  }

  const oldPath = moving.path
  detachNode(tree, id)
  if (pos === 'inside' && target.type === 'folder') {
    target.children = target.children ?? []
    target.children.unshift(moving)
    target.expanded = true
  } else {
    const siblings = findSiblings(tree, targetId)
    if (!siblings) {
      tree.push(moving)
    } else {
      const index = siblings.findIndex((item) => item.id === targetId)
      siblings.splice(pos === 'before' ? index : index + 1, 0, moving)
    }
  }

  if (fsRoot && moving.type === 'doc' && oldPath) {
    const parent = findParentOf(tree, moving.id)
    const targetDir = parent?.path ?? ''
    if (fs.dirname(oldPath) !== targetDir) {
      try {
        moving.path = await fs.moveDocFile(fsRoot, oldPath, targetDir)
        clearImageCache()
      } catch (error) {
        showToast(`移动文件失败：${String(error)}`)
        await reloadFromFs()
        return
      }
    }
  }

  sortRoot()
  saveTree(tree)
  renderTree()
}

function attachDragAndDrop(row: HTMLElement, node: DocNode): void {
  row.addEventListener('dragstart', (event) => {
    dragId = node.id
    if (event.dataTransfer) {
      event.dataTransfer.setData('text/plain', node.id)
      event.dataTransfer.effectAllowed = 'move'
    }
    row.classList.add('dragging')
  })

  row.addEventListener('dragend', () => {
    dragId = null
    dropTarget = null
    row.classList.remove('dragging')
    clearDropStyles()
  })

  row.addEventListener('dragover', (event) => {
    if (!dragId || dragId === node.id) return
    const source = findNode(tree, dragId)
    if (!source || containsNode(source, node.id)) return
    event.preventDefault()
    event.stopPropagation()

    const rect = row.getBoundingClientRect()
    const y = event.clientY - rect.top
    let pos: DropPos
    if (source.type === 'folder') {
      // 文件夹只能放在根级，且不能拖进文件夹
      if (findParentOf(tree, node.id)) return
      pos = y < rect.height / 2 ? 'before' : 'after'
    } else if (node.type === 'folder' && y > rect.height * 0.28 && y < rect.height * 0.72) {
      pos = 'inside'
    } else {
      pos = y < rect.height / 2 ? 'before' : 'after'
    }

    dropTarget = { id: node.id, pos }
    clearDropStyles()
    row.classList.add(`drop-${pos}`)
  })

  row.addEventListener('dragleave', (event) => {
    if (!row.contains(event.relatedTarget as Node | null)) {
      row.classList.remove('drop-before', 'drop-after', 'drop-inside')
    }
  })

  row.addEventListener('drop', (event) => {
    event.preventDefault()
    event.stopPropagation()
    if (dragId && dropTarget) void moveNode(dragId, dropTarget.id, dropTarget.pos)
    dragId = null
    dropTarget = null
    clearDropStyles()
  })
}

treeEl.addEventListener('dragover', (event) => {
  if (!dragId || event.target !== treeEl) return
  event.preventDefault()
  treeEl.classList.add('drop-root')
})

treeEl.addEventListener('dragleave', (event) => {
  if (event.target === treeEl) treeEl.classList.remove('drop-root')
})

treeEl.addEventListener('drop', async (event) => {
  if (!dragId || event.target !== treeEl) return
  event.preventDefault()
  const moving = detachNode(tree, dragId)
  if (moving) tree.push(moving)
  dragId = null
  dropTarget = null
  clearDropStyles()

  if (fsRoot && moving?.type === 'doc' && moving.path && fs.dirname(moving.path)) {
    try {
      moving.path = await fs.moveDocFile(fsRoot, moving.path, '')
      clearImageCache()
    } catch (error) {
      showToast(`移动文件失败：${String(error)}`)
      await reloadFromFs()
      return
    }
  }

  sortRoot()
  saveTree(tree)
  renderTree()
})

/* ---------- 文档操作 ---------- */

function expandAncestors(nodes: DocNode[], id: string): boolean {
  for (const node of nodes) {
    if (node.id === id) return true
    if (node.children && expandAncestors(node.children, id)) {
      if (node.type === 'folder') node.expanded = true
      return true
    }
  }
  return false
}

function renderDocument(): void {
  const doc = findDoc(tree, activeId)
  vditor.setValue(doc?.content ?? '', true)
  scheduleImageHydration()
}

function renderAll(): void {
  renderDocument()
  renderTree()
  setSaveState('已保存')
}

function selectDoc(id: string): void {
  if (id !== activeId) {
    flushSave()
    activeId = id
    localStorage.setItem(ACTIVE_KEY, id)
    expandAncestors(tree, id)
    renderDocument()
  }
  // 保留当前搜索词和结果，方便继续点击其他结果
  saveTree(tree)
  renderTree()
  setSaveState('已保存')
  if (window.innerWidth <= 768) setSidebarOpen(false)
}

function insertNode(nodes: DocNode[], parentId: string | undefined, node: DocNode): void {
  if (parentId) {
    const parent = findNode(nodes, parentId)
    if (parent?.type === 'folder') {
      parent.children = parent.children ?? []
      parent.children.unshift(node)
      parent.expanded = true
      return
    }
  }
  nodes.unshift(node)
}

async function createDoc(parentId?: string): Promise<void> {
  flushSave()
  const content = '# 无标题文档\n\n'
  let doc: DocNode

  if (fsRoot) {
    const parent = parentId ? findNode(tree, parentId) : null
    const folderPath = parent?.type === 'folder' ? parent.path ?? '' : ''
    try {
      const created = await fs.createDocFile(fsRoot, folderPath, '无标题文档', content)
      doc = {
        id: uid(),
        type: 'doc',
        title: '无标题文档',
        content,
        path: created.path,
      }
    } catch (error) {
      showToast(`新建文档失败：${String(error)}`)
      return
    }
  } else {
    doc = { id: uid(), type: 'doc', title: '无标题文档', content }
  }

  insertNode(tree, parentId, doc)
  sortRoot()
  activeId = doc.id
  localStorage.setItem(ACTIVE_KEY, activeId)
  if (query) clearSearchState()
  saveTree(tree)
  renderAll()
  if (window.innerWidth <= 768) setSidebarOpen(false)
}

async function createFolder(): Promise<void> {
  flushSave()
  let path: string | undefined
  if (fsRoot) {
    try {
      path = await fs.createFolderDir(fsRoot, '新建文件夹')
    } catch (error) {
      showToast(`新建文件夹失败：${String(error)}`)
      return
    }
  }
  const folder: DocNode = {
    id: uid(),
    type: 'folder',
    title: '新建文件夹',
    expanded: true,
    children: [],
    path,
  }
  tree.unshift(folder)
  sortRoot()
  if (query) clearSearchState()
  saveTree(tree)
  renderTree()
  window.setTimeout(() => startRename(folder), 80)
}

/* ---------- 本地文件夹 ---------- */

async function reloadFromFs(silent = false): Promise<boolean> {
  if (!fsRoot) return false
  try {
    clearImageCache()
    const expandedPaths = new Set<string>()
    const collectExpanded = (nodes: DocNode[]): void => {
      for (const node of nodes) {
        if (node.type === 'folder') {
          if (node.expanded && node.path) expandedPaths.add(node.path)
          collectExpanded(node.children ?? [])
        }
      }
    }
    collectExpanded(tree)
    const activePath = findDoc(tree, activeId)?.path

    const loaded = await fs.scanTree(fsRoot)
    const applyExpanded = (nodes: DocNode[]): void => {
      for (const node of nodes) {
        if (node.type === 'folder') {
          if (node.path && expandedPaths.has(node.path)) node.expanded = true
          applyExpanded(node.children ?? [])
        }
      }
    }
    applyExpanded(loaded)

    tree.splice(0, tree.length, ...loaded)
    sortRoot()

    if (activePath) {
      const match = collectDocs(tree).find((doc) => doc.path === activePath)
      if (match) activeId = match.id
    }
    if (!findDoc(tree, activeId)) activeId = firstDocId(tree) ?? ''

    saveTree(tree)
    if (activeId) localStorage.setItem(ACTIVE_KEY, activeId)
    else localStorage.removeItem(ACTIVE_KEY)
    renderAll()
    updateTreeActions()
    return true
  } catch (error) {
    if (!silent) showToast(`读取本地文件夹失败：${String(error)}`)
    return false
  }
}

async function enterFs(handle: FileSystemDirectoryHandle): Promise<void> {
  fsRoot = handle
  fsName = handle.name || '本地文件夹'
  const ok = await reloadFromFs(true)
  if (!ok) {
    fsRoot = null
    fsName = ''
    updateTreeActions()
    throw new Error('无法读取该文件夹')
  }
  await fs.saveWorkspaceHandle(handle)
  updateTreeActions()
}

function hideRestoreBanner(): void {
  window.clearTimeout(restoreNoticeTimer)
  restoreBanner.hidden = true
  restoreBanner.innerHTML = ''
  restoreBanner.classList.remove('warn')
}

function showRestoreNotice(message: string): void {
  window.clearTimeout(restoreNoticeTimer)
  restoreBanner.hidden = false
  restoreBanner.classList.add('warn')
  restoreBanner.innerHTML = ''
  const text = document.createElement('div')
  text.textContent = message
  restoreBanner.append(text)
  restoreNoticeTimer = window.setTimeout(() => hideRestoreBanner(), 6000)
}

function showRestoreBanner(record: fs.StoredWorkspace): void {
  storedWorkspace = record
  restoreBanner.hidden = false
  restoreBanner.classList.remove('warn')
  restoreBanner.innerHTML = ''

  const text = document.createElement('div')
  text.textContent = `继续上次工作空间：${record.name || '本地文件夹'}`
  restoreBanner.append(text)

  const actions = document.createElement('div')
  actions.className = 'restore-actions'

  const continueBtn = document.createElement('button')
  continueBtn.type = 'button'
  continueBtn.className = 'restore-btn primary'
  continueBtn.textContent = '继续'
  continueBtn.addEventListener('click', () => void continueStoredWorkspace())

  const dismissBtn = document.createElement('button')
  dismissBtn.type = 'button'
  dismissBtn.className = 'restore-btn'
  dismissBtn.textContent = '忽略'
  dismissBtn.addEventListener('click', hideRestoreBanner)

  actions.append(continueBtn, dismissBtn)
  restoreBanner.append(actions)
}

async function continueStoredWorkspace(): Promise<void> {
  if (!storedWorkspace) return
  const record = storedWorkspace
  const permission = await fs.requestWorkspacePermission(record.handle)
  if (permission !== 'granted') {
    await fs.clearWorkspaceRecord()
    storedWorkspace = null
    hideRestoreBanner()
    showRestoreNotice('已取消授权，请重新选择本地文件夹。')
    return
  }

  try {
    await enterFs(record.handle)
    storedWorkspace = null
    hideRestoreBanner()
    setSaveState('已恢复上次工作空间')
  } catch {
    await fs.clearWorkspaceRecord()
    storedWorkspace = null
    hideRestoreBanner()
    showRestoreNotice('上次的工作空间已不可用，请重新选择。')
  }
}

async function connectLocalFolder(): Promise<void> {
  try {
    let handle: FileSystemDirectoryHandle | null = null
    if (new URLSearchParams(location.search).get('fs') === 'opfs') {
      const storage = navigator.storage as unknown as {
        getDirectory: () => Promise<FileSystemDirectoryHandle>
      }
      handle = await storage.getDirectory()
    } else {
      const picker = (
        window as unknown as {
          showDirectoryPicker?: (options?: {
            mode?: 'read' | 'readwrite'
          }) => Promise<FileSystemDirectoryHandle>
        }
      ).showDirectoryPicker
      if (typeof picker !== 'function') {
        showToast('当前浏览器不支持本地文件夹，请使用 Chrome 或 Edge')
        return
      }
      handle = await picker.call(window, { mode: 'readwrite' })
    }
    if (!handle) return
    if (!(await fs.ensurePermission(handle, true))) {
      showToast('没有获得文件夹读写权限')
      return
    }
    try {
      await enterFs(handle)
      storedWorkspace = null
      hideRestoreBanner()
      setSaveState('已连接本地文件夹')
    } catch (error) {
      await fs.clearWorkspaceRecord()
      showToast(`连接本地文件夹失败：${String(error)}`)
    }
  } catch (error) {
    if ((error as DOMException)?.name === 'AbortError') return
    showToast(`连接本地文件夹失败：${String(error)}`)
  }
}

async function tryRestoreFs(): Promise<void> {
  if (!fs.fsSupported()) return
  const record = await fs.loadWorkspaceRecord()
  if (!record) return

  const permission = await fs.queryWorkspacePermission(record.handle)
  const action = resolveRestoreAction(permission)

  if (action === 'ask') {
    showRestoreBanner(record)
    return
  }

  if (action === 'discard') {
    await fs.clearWorkspaceRecord()
    showRestoreNotice('上次的工作空间已失效，请重新选择。')
    return
  }

  try {
    await enterFs(record.handle)
    setSaveState('已恢复上次工作空间')
  } catch {
    await fs.clearWorkspaceRecord()
    showRestoreNotice('上次的工作空间已不可用，请重新选择。')
  }
}

/* ---------- 搜索 ---------- */

function clearSearchState(): void {
  query = ''
  searchInput.value = ''
  searchClear.hidden = true
}

searchInput.addEventListener('input', () => {
  query = searchInput.value
  searchClear.hidden = query.length === 0
  renderTree()
})

searchClear.addEventListener('click', () => {
  clearSearchState()
  renderTree()
  searchInput.focus()
})

searchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    clearSearchState()
    renderTree()
    searchInput.blur()
  }
})

/* ---------- 全局事件 ---------- */

document.addEventListener(
  'pointerdown',
  (event) => {
    if (openMenuEl && !openMenuEl.contains(event.target as Node)) closeMenu()
  },
  true,
)

window.addEventListener('resize', () => {
  closeMenu()
  if (window.innerWidth > 768) setSidebarOpen(false)
})
window.addEventListener('scroll', closeMenu, true)

const newMenuBtn = $('#new-menu-btn')
newMenuBtn.addEventListener('click', () => openCreateMenu(newMenuBtn))
toggleAllBtn.addEventListener('click', () => setAllExpanded(!hasExpanded(tree)))
localBtn.addEventListener('click', () => void connectLocalFolder())
sidebarToggle.addEventListener('click', () =>
  setSidebarOpen(!sidebarEl.classList.contains('open')),
)
backdropEl.addEventListener('click', () => setSidebarOpen(false))

$('#export-btn').addEventListener('click', () => {
  const doc = findDoc(tree, activeId)
  if (!doc) return
  const blob = new Blob([doc.content ?? ''], {
    type: 'text/markdown;charset=utf-8',
  })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `${doc.title || '无标题文档'}.md`
  link.click()
  URL.revokeObjectURL(link.href)
})

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && sidebarEl.classList.contains('open')) {
    setSidebarOpen(false)
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    searchInput.focus()
    searchInput.select()
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    const doc = findDoc(tree, activeId)
    if (doc) {
      doc.content = getMarkdown()
      const title = deriveTitle(doc.content)
      if (title) doc.title = title
      persistDoc(doc)
    }
    saveTree(tree)
    setSaveState(`已保存 ${nowText()}`)
  }
})

window.addEventListener('beforeunload', flushSave)
