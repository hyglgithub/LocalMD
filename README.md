# 轻文档 LiteDocs

一个语雀风格的轻量 Markdown 文档库前端 demo：左侧目录树 + 中间文档 + 即时渲染编辑器。

## 技术栈

- Vite 8 + TypeScript
- Vditor 3（IR 即时渲染模式，MIT）
- 无框架、无后端，数据存 localStorage

## 启动

```bash
npm install
npm run dev
```

打开 http://localhost:5173/

生产构建：

```bash
npm run build
npm run preview
```

## 已实现

- 单工作区侧栏：`目录` 一级文件夹 + 文档
- 文件夹只支持一级，内部只放文档，不能新建子文件夹
- 文件夹和文档同级左对齐，文件夹可折叠，折叠时在名称右侧显示箭头
- 新建文档/文件夹、文件夹行内重命名、右键菜单、拖拽移动/排序、删除
- 目录标题旁提供全部折叠/展开切换按钮（同一图标两种状态）
- 搜索框旁提供新建按钮，`Ctrl/Cmd + K` 可快速聚焦搜索
- 搜索标题和正文，结果带关键词高亮和正文摘要
- 本地文件夹（Chrome/Edge）：打开任意包含目录和 `.md` 的文件夹即可使用，不生成任何配置文件；文档自动保存为 `.md`，新建、重命名、移动、删除会同步到磁盘
- 记住上次打开的文件夹：句柄存 IndexedDB，下次启动自动恢复；需要重新授权时显示「继续上次工作空间：{文件夹名}」
- 本地文件夹模式支持 Markdown 图片：相对路径、Typora 的 Windows 绝对路径（`E:\...`）和 `file://` URL 都会映射到当前文件夹显示，保存时仍写回原始路径；文件夹外的路径无法读取
- Markdown 即时渲染编辑（标题、列表、任务、引用、代码、表格等）
- 编辑区占满顶栏以下的全部空间，文档标题取正文第一行（如是 Markdown 标题会自动去掉 `#`），修改后左侧目录实时同步
- 编辑防抖自动保存、`Ctrl/Cmd + S` 手动保存
- 导出当前文档为 `.md`
- 中文界面、绿色主题、响应式收窄

## 目录

```
src/
  main.ts     # 布局、目录树、交互、Vditor 接入
  store.ts    # 数据模型、localStorage、树操作、示例数据
  fs.ts       # 本地文件夹读写（File System Access API）
  types.ts    # DocNode 类型
  style.css   # 界面样式
scripts/
  copy-vditor.mjs  # 安装后复制 Vditor 静态资源到 public/
```

## 接后端时改哪里

1. `store.ts` 的 `loadTree` / `saveTree` 换成 API 调用
2. 文档内容保存改为 `PATCH /docs/:id`，加乐观更新和冲突处理
3. 多人协同：Vditor 之外接 Yjs + Hocuspocus，或整体换 Docmost
4. 权限：在目录树渲染和文档读写接口上同时校验
5. 附件：`/app/data/storage` 类本地盘换成 S3/OSS

## 说明

`public/vditor/` 是 `npm install` 时由 `scripts/copy-vditor.mjs` 生成的静态资源，不需要提交到仓库。
