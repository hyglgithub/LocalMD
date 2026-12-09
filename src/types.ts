export interface DocNode {
  id: string
  type: 'doc' | 'folder'
  title: string
  content?: string
  expanded?: boolean
  children?: DocNode[]
  /** 本地文件夹模式下对应的相对路径，例如 src/note.md */
  path?: string
}
