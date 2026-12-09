import type { DocNode } from './types'

const STORAGE_KEY = 'litedocs:v2'

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

function seed(): DocNode[] {
  return [
    {
      id: 'folder-product',
      type: 'folder',
      title: '产品文档',
      expanded: true,
      children: [
        {
          id: 'doc-start',
          type: 'doc',
          title: '快速开始',
          content: [
            '# 快速开始',
            '',
            '欢迎使用 **轻文档 LiteDocs**，一个语雀风格的轻量 Markdown 文档库演示。',
            '',
            '## 三步上手',
            '',
            '1. 在左侧选择或新建文档',
            '2. 直接编辑，内容会自动保存',
            '3. 右上角可导出 Markdown 文件',
            '',
            '> 默认数据存在浏览器 localStorage；点目录旁的文件夹图标可以连接本地文件夹，把文档直接存成 `.md` 文件。',
            '',
            '## 能力一览',
            '',
            '| 能力 | 状态 |',
            '| --- | --- |',
            '| 目录树 | 已完成 |',
            '| Markdown 即时渲染 | 已完成 |',
            '| 自动保存 | 已完成 |',
            '| 全文搜索 | 已完成 |',
            '| 本地文件夹 | 已完成 |',
            '| 多端同步 | 待接后端 |',
            '',
            '## 常用快捷键',
            '',
            '- `Ctrl / Cmd + S` 立即保存',
            '- `Ctrl / Cmd + K` 聚焦搜索',
            '- 文档标题取正文第一行，修改后左侧目录会同步',
            '- 左侧目录支持新建、删除、折叠',
          ].join('\n'),
        },
        {
          id: 'doc-feature',
          type: 'doc',
          title: '功能介绍',
          content: [
            '# 功能介绍',
            '',
            '本文介绍这个轻量文档库已经具备的能力。',
            '',
            '## 编辑器',
            '',
            '采用 Vditor 的 **即时渲染（IR）** 模式，输入 Markdown 语法的同时就能看到最终效果，和语雀的写作体验接近。',
            '',
            '支持：',
            '',
            '- 标题、加粗、斜体、删除线',
            '- 有序 / 无序列表、任务列表',
            '- 引用、代码块、行内代码',
            '- 表格、链接、分割线',
            '',
            '## 目录树',
            '',
            '左侧是两层结构：知识库下的文件夹 + 文档。文件夹可以展开折叠，文档支持搜索和删除。',
            '',
            '## 数据存储',
            '',
            '当前版本用 localStorage 持久化，适合做交互原型和选型验证。接后端时只需要把 `store.ts` 里的读写换成 API 即可。',
          ].join('\n'),
        },
        {
          id: 'doc-changelog',
          type: 'doc',
          title: '发版记录',
          content: [
            '# 发版记录',
            '',
            '## v0.1.0',
            '',
            '- 完成语雀风格三栏布局',
            '- 接入 Vditor 即时渲染编辑器',
            '- 支持目录树、搜索、新建、删除、导出',
            '- 本地自动保存',
          ].join('\n'),
        },
      ],
    },
    {
      id: 'folder-team',
      type: 'folder',
      title: '团队协作',
      expanded: false,
      children: [
        {
          id: 'doc-style',
          type: 'doc',
          title: '写作规范',
          content: [
            '# 写作规范',
            '',
            '统一写作格式，降低团队阅读成本。',
            '',
            '## 标题',
            '',
            '一篇文档只用一个一级标题，层级不要超过四级。',
            '',
            '## 段落',
            '',
            '- 一段只讲一件事',
            '- 专有名词首次出现时给出解释',
            '- 中英文之间留一个空格',
            '',
            '## 配图',
            '',
            '截图保持宽度一致，重点区域加框标注。',
          ].join('\n'),
        },
      ],
    },
    {
      id: 'doc-about',
      type: 'doc',
      title: '关于本项目',
      content: [
        '# 关于本项目',
        '',
        '这是一个用于验证「语雀式轻量文档库」可行性的前端 demo。',
        '',
        '- 技术栈：Vite + TypeScript + Vditor',
        '- 无后端，纯前端，约 400 行代码',
        '- 可在此基础上接 API、加权限、做协同',
      ].join('\n'),
    },
  ]
}

/** 只允许一级文件夹：把历史数据里嵌套的文件夹提升到根级 */
function normalizeFolders(nodes: DocNode[]): DocNode[] {
  const root: DocNode[] = []
  const visit = (list: DocNode[], inFolder: boolean): void => {
    for (const node of list) {
      if (node.type === 'folder') {
        const children = node.children ?? []
        node.children = children.filter((child) => child.type === 'doc')
        root.push(node)
        for (const child of children) {
          if (child.type === 'folder') visit([child], true)
        }
      } else if (!inFolder) {
        root.push(node)
      }
    }
  }
  visit(nodes, false)
  return root
}

export function loadTree(): DocNode[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length) {
        const normalized = normalizeFolders(parsed as DocNode[])
        saveTree(normalized)
        return normalized
      }
    }
  } catch {
    // 损坏的数据直接重建
  }
  const initial = seed()
  saveTree(initial)
  return initial
}

export function saveTree(tree: DocNode[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tree))
}

export function findNode(nodes: DocNode[], id: string): DocNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node
    if (node.children) {
      const hit = findNode(node.children, id)
      if (hit) return hit
    }
  }
  return undefined
}

export function findDoc(nodes: DocNode[], id: string): DocNode | undefined {
  const node = findNode(nodes, id)
  return node?.type === 'doc' ? node : undefined
}

export function firstDocId(nodes: DocNode[]): string | undefined {
  for (const node of nodes) {
    if (node.type === 'doc') return node.id
    if (node.children) {
      const hit = firstDocId(node.children)
      if (hit) return hit
    }
  }
  return undefined
}

export function detachNode(nodes: DocNode[], id: string): DocNode | undefined {
  const index = nodes.findIndex((node) => node.id === id)
  if (index >= 0) return nodes.splice(index, 1)[0]
  for (const node of nodes) {
    if (node.children) {
      const hit = detachNode(node.children, id)
      if (hit) return hit
    }
  }
  return undefined
}

export function removeNode(nodes: DocNode[], id: string): boolean {
  const index = nodes.findIndex((node) => node.id === id)
  if (index >= 0) {
    nodes.splice(index, 1)
    return true
  }
  for (const node of nodes) {
    if (node.children && removeNode(node.children, id)) return true
  }
  return false
}

export function countDocs(nodes: DocNode[]): number {
  return nodes.reduce(
    (sum, node) =>
      sum +
      (node.type === 'doc' ? 1 : 0) +
      (node.children ? countDocs(node.children) : 0),
    0,
  )
}

export function pathOf(nodes: DocNode[], id: string): string[] {
  for (const node of nodes) {
    if (node.id === id) return [node.title || '无标题文档']
    if (node.children) {
      const rest = pathOf(node.children, id)
      if (rest.length) return [node.title || '无标题文档', ...rest]
    }
  }
  return []
}

export function collectDocs(nodes: DocNode[]): DocNode[] {
  const out: DocNode[] = []
  const walk = (list: DocNode[]) => {
    for (const node of list) {
      if (node.type === 'doc') out.push(node)
      if (node.children) walk(node.children)
    }
  }
  walk(nodes)
  return out
}
