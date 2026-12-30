import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Folder,
  FolderOpen,
  File,
  ChevronRight,
  ChevronDown,
  RefreshCw,
  Search,
  Edit3,
  Move,
  ExternalLink,
  FolderPlus,
  HardDrive,
  Settings,
  FileText,
  Image,
  FileSpreadsheet,
  Activity,
  CheckCircle,
  XCircle
} from 'lucide-react'
import { FileNode } from '../../../shared/types'
import { useToast } from '../contexts/ToastContext'
import { formatDate } from '../utils/dateUtils'
import { Modal, Field, TableWrap } from './ui'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const formatSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** safeHandle returns `{ error: true, message }` instead of throwing; null when the call succeeded. */
const ipcErrorMessage = (result: unknown): string | null => {
  if (result && typeof result === 'object' && 'error' in result && result.error) {
    const message = 'message' in result ? result.message : undefined
    return (typeof message === 'string' && message) || 'Unknown error'
  }
  return null
}

const baseName = (p: string): string => {
  const parts = p.replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] || p
}

const getFileIcon = (name: string): React.JSX.Element => {
  const ext = name.split('.').pop()?.toLowerCase() || ''
  if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'svg', 'webp'].includes(ext))
    return <Image size={16} style={{ color: '#ff64c8' }} />
  if (['xls', 'xlsx', 'csv'].includes(ext))
    return <FileSpreadsheet size={16} style={{ color: '#44cc88' }} />
  if (['pdf'].includes(ext)) return <FileText size={16} style={{ color: '#ff6b6b' }} />
  if (['doc', 'docx', 'txt', 'rtf'].includes(ext))
    return <FileText size={16} style={{ color: '#6464ff' }} />
  return <File size={16} style={{ color: 'var(--text-secondary)' }} />
}

// ---------------------------------------------------------------------------
// TreeNode (recursive)
// ---------------------------------------------------------------------------

interface TreeNodeProps {
  node: FileNode
  depth: number
  selectedPath: string | null
  expandedPaths: Set<string>
  onSelect: (path: string) => void
  onToggle: (path: string) => void
  onContextMenu: (e: React.MouseEvent, path: string) => void
}

function TreeNode({
  node,
  depth,
  selectedPath,
  expandedPaths,
  onSelect,
  onToggle,
  onContextMenu
}: TreeNodeProps): React.JSX.Element | null {
  if (!node.isDirectory) return null
  const isExpanded = expandedPaths.has(node.path)
  const isSelected = selectedPath === node.path

  return (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: '4px 8px',
          paddingLeft: depth * 16 + 8,
          cursor: 'pointer',
          borderRadius: 6,
          background: isSelected ? 'rgba(var(--accent-primary-rgb), 0.1)' : 'transparent',
          color: isSelected ? 'var(--accent-primary)' : 'var(--text-primary)',
          fontSize: '0.85rem',
          userSelect: 'none',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis'
        }}
        onClick={() => onSelect(node.path)}
        onContextMenu={(e) => onContextMenu(e, node.path)}
        title={node.name}
        role="treeitem"
        tabIndex={0}
        aria-expanded={isExpanded}
        aria-selected={isSelected}
        onKeyDown={(e) => {
          // Enter / Space open the folder; arrows expand / collapse; Shift+F10 or the menu key
          // opens its context menu
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onSelect(node.path)
          } else if (e.key === 'ArrowRight' && !isExpanded) {
            e.preventDefault()
            onToggle(node.path)
          } else if (e.key === 'ArrowLeft' && isExpanded) {
            e.preventDefault()
            onToggle(node.path)
          } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault()
            const r = e.currentTarget.getBoundingClientRect()
            onContextMenu(
              {
                clientX: r.left + 24,
                clientY: r.bottom,
                preventDefault: () => {},
                stopPropagation: () => {}
              } as unknown as React.MouseEvent,
              node.path
            )
          }
        }}
      >
        <span
          onClick={(e) => {
            e.stopPropagation()
            onToggle(node.path)
          }}
          style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}
        >
          {isExpanded ? (
            <ChevronDown size={14} style={{ color: 'var(--text-secondary)' }} />
          ) : (
            <ChevronRight size={14} style={{ color: 'var(--text-secondary)' }} />
          )}
        </span>
        {isExpanded ? (
          <FolderOpen size={15} style={{ color: '#ffb020', flexShrink: 0 }} />
        ) : (
          <Folder size={15} style={{ color: '#ffb020', flexShrink: 0 }} />
        )}
        <span
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis'
          }}
        >
          {node.name}
        </span>
      </div>
      {isExpanded &&
        node.children
          ?.filter((c) => c.isDirectory)
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((child) => (
            <TreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedPath={selectedPath}
              expandedPaths={expandedPaths}
              onSelect={onSelect}
              onToggle={onToggle}
              onContextMenu={onContextMenu}
            />
          ))}
    </>
  )
}

// ---------------------------------------------------------------------------
// FileManager
// ---------------------------------------------------------------------------

// -------------------------------------------------------------------------
// Move modal tree (simplified). Module level so expanded folders survive re-renders
// -------------------------------------------------------------------------

function MoveTreeNode({
  node,
  depth,
  sourcePath,
  destination,
  onSelect
}: {
  node: FileNode
  depth: number
  sourcePath: string
  destination: string | null
  onSelect: (path: string) => void
}): React.JSX.Element | null {
  const [expanded, setExpanded] = useState(depth < 2)
  if (!node.isDirectory) return null
  // Don't allow moving into itself or its children
  const isSelf = node.path === sourcePath
  const isChild = node.path.startsWith(sourcePath + '\\')
  const isSelected = destination === node.path

  return (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: '3px 6px',
          paddingLeft: depth * 16 + 6,
          cursor: isSelf || isChild ? 'not-allowed' : 'pointer',
          borderRadius: 6,
          background: isSelected ? 'rgba(var(--accent-primary-rgb), 0.12)' : 'transparent',
          opacity: isSelf || isChild ? 0.4 : 1,
          fontSize: '0.83rem',
          color: isSelected ? 'var(--accent-primary)' : 'var(--text-primary)'
        }}
        onClick={() => {
          if (!isSelf && !isChild) onSelect(node.path)
        }}
      >
        <span
          onClick={(e) => {
            e.stopPropagation()
            setExpanded(!expanded)
          }}
          style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}
        >
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </span>
        <Folder size={14} style={{ color: '#ffb020', flexShrink: 0 }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {node.name}
        </span>
      </div>
      {expanded &&
        node.children
          ?.filter((c) => c.isDirectory)
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((child) => (
            <MoveTreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              sourcePath={sourcePath}
              destination={destination}
              onSelect={onSelect}
            />
          ))}
    </>
  )
}

export default function FileManager(): React.JSX.Element {
  const { showSuccess, showError, showToast } = useToast()

  // Core state
  const [rootPath, setRootPath] = useState<string | null>(null)
  const [tree, setTree] = useState<FileNode | null>(null)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [contents, setContents] = useState<FileNode[]>([])
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')

  // Context menu
  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    path: string
    isDir: boolean
  } | null>(null)

  // Modals
  const [renameModal, setRenameModal] = useState<{ path: string; name: string } | null>(null)
  const [moveModal, setMoveModal] = useState<{ sourcePath: string } | null>(null)
  const [moveDestination, setMoveDestination] = useState<string | null>(null)
  const [newFolderModal, setNewFolderModal] = useState<string | null>(null)
  const [newFolderName, setNewFolderName] = useState('')
  const [healthCheckResults, setHealthCheckResults] = useState<
    | { table: string; id: string; column: string; path: string; label: string; exists: boolean }[]
    | null
  >(null)
  const [showSettings, setShowSettings] = useState(false)
  const [newRootInput, setNewRootInput] = useState('')
  const [healthLoading, setHealthLoading] = useState(false)

  const renameInputRef = useRef<HTMLInputElement>(null)
  const newFolderInputRef = useRef<HTMLInputElement>(null)

  // -------------------------------------------------------------------------
  // Data loading
  // -------------------------------------------------------------------------

  const loadRoot = useCallback(async () => {
    try {
      const root = await window.api.fileManagerGetRoot()
      setRootPath(root)
      if (root) {
        setNewRootInput(root)
      }
      return root
    } catch {
      return null
    }
  }, [])

  const loadTree = useCallback(
    async (root?: string) => {
      const r = root || rootPath
      if (!r) return
      setLoading(true)
      try {
        const t = await window.api.fileManagerReadTree(r, 4)
        setTree(t)
        // Auto-expand root
        setExpandedPaths((prev) => {
          const next = new Set(prev)
          next.add(r)
          return next
        })
      } catch (err) {
        showError(
          'Failed to read directory tree: ' + (err instanceof Error ? err.message : String(err))
        )
      } finally {
        setLoading(false)
      }
    },
    [rootPath, showError]
  )

  const loadContents = useCallback(
    async (dirPath: string) => {
      try {
        const items = await window.api.fileManagerReadDirectory(dirPath)
        setContents(items)
      } catch (err) {
        showError('Failed to read directory: ' + (err instanceof Error ? err.message : String(err)))
        setContents([])
      }
    },
    [showError]
  )

  // Latest loadTree for the mount-only initial load (it is always given the root explicitly,
  // so a newer rootPath in its closure does not matter)
  const loadTreeRef = useRef(loadTree)
  useEffect(() => {
    loadTreeRef.current = loadTree
  }, [loadTree])

  // Initial load
  useEffect(() => {
    ;(async () => {
      const root = await loadRoot()
      if (root) {
        await loadTreeRef.current(root)
        setSelectedPath(root)
        const items = await window.api.fileManagerReadDirectory(root)
        setContents(items)
      }
    })()
  }, [loadRoot])

  // -------------------------------------------------------------------------
  // Tree interaction
  // -------------------------------------------------------------------------

  const handleSelectFolder = useCallback(
    async (path: string) => {
      setSelectedPath(path)
      await loadContents(path)
    },
    [loadContents]
  )

  const handleToggleExpand = useCallback((path: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  const handleTreeContextMenu = useCallback((e: React.MouseEvent, path: string) => {
    e.preventDefault()
    e.stopPropagation()
    setContextMenu({ x: e.clientX, y: e.clientY, path, isDir: true })
  }, [])

  const handleContentsContextMenu = useCallback(
    (e: React.MouseEvent, path: string, isDir: boolean) => {
      e.preventDefault()
      e.stopPropagation()
      setContextMenu({ x: e.clientX, y: e.clientY, path, isDir })
    },
    []
  )

  // Context menu by keyboard: first item focused on open, arrows move, Enter runs, Esc closes
  const contextMenuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!contextMenu) return
    const first = contextMenuRef.current?.querySelector<HTMLElement>('[role=menuitem]')
    first?.focus()
  }, [contextMenu])
  const onContextMenuKey = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]'))
    const i = items.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      items[(i + 1) % items.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      items[(i - 1 + items.length) % items.length]?.focus()
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      ;(document.activeElement as HTMLElement | null)?.click()
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      setContextMenu(null)
    }
  }

  // Close context menu on any click
  useEffect(() => {
    const handler = (): void => setContextMenu(null)
    window.addEventListener('click', handler)
    return () => window.removeEventListener('click', handler)
  }, [])

  // Close modals on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setContextMenu(null)
        setRenameModal(null)
        setMoveModal(null)
        setNewFolderModal(null)
        setHealthCheckResults(null)
        setShowSettings(false)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  const handleRename = useCallback(async () => {
    if (!renameModal) return
    const newName = renameInputRef.current?.value?.trim()
    if (!newName || newName === renameModal.name) {
      setRenameModal(null)
      return
    }
    try {
      const result = await window.api.fileManagerRenameFolder(renameModal.path, newName)
      const renameError = ipcErrorMessage(result)
      if (renameError !== null) {
        showError('Rename failed: ' + renameError)
        return
      }
      showSuccess(
        `Renamed. ${result.remapped || 0} file link${result.remapped !== 1 ? 's' : ''} remapped.`
      )
      setRenameModal(null)
      await loadTree()
      if (selectedPath === renameModal.path || selectedPath?.startsWith(renameModal.path + '\\')) {
        const newSelected = selectedPath.replace(renameModal.path, result.newPath)
        setSelectedPath(newSelected)
        await loadContents(newSelected)
      } else if (selectedPath) {
        await loadContents(selectedPath)
      }
    } catch (err) {
      showError('Rename failed: ' + (err instanceof Error ? err.message : String(err)))
    }
  }, [renameModal, loadTree, selectedPath, loadContents, showSuccess, showError])

  const handleMove = useCallback(async () => {
    if (!moveModal || !moveDestination) return
    try {
      const result = await window.api.fileManagerMoveFolder(moveModal.sourcePath, moveDestination)
      const moveError = ipcErrorMessage(result)
      if (moveError !== null) {
        showError('Move failed: ' + moveError)
        return
      }
      showSuccess(
        `Moved. ${result.remapped || 0} file link${result.remapped !== 1 ? 's' : ''} remapped.`
      )
      setMoveModal(null)
      setMoveDestination(null)
      await loadTree()
      if (
        selectedPath === moveModal.sourcePath ||
        selectedPath?.startsWith(moveModal.sourcePath + '\\')
      ) {
        setSelectedPath(rootPath)
        if (rootPath) await loadContents(rootPath)
      } else if (selectedPath) {
        await loadContents(selectedPath)
      }
    } catch (err) {
      showError('Move failed: ' + (err instanceof Error ? err.message : String(err)))
    }
  }, [
    moveModal,
    moveDestination,
    loadTree,
    selectedPath,
    rootPath,
    loadContents,
    showSuccess,
    showError
  ])

  const handleCreateFolder = useCallback(async () => {
    if (!newFolderModal) return
    const name = newFolderName.trim()
    if (!name) return
    try {
      await window.api.fileManagerCreateFolder(newFolderModal, name)
      showSuccess(`Folder "${name}" created.`)
      setNewFolderModal(null)
      setNewFolderName('')
      await loadTree()
      if (selectedPath === newFolderModal) {
        await loadContents(newFolderModal)
      }
    } catch (err) {
      showError('Create folder failed: ' + (err instanceof Error ? err.message : String(err)))
    }
  }, [newFolderModal, newFolderName, loadTree, selectedPath, loadContents, showSuccess, showError])

  const handleHealthCheck = useCallback(async () => {
    setHealthLoading(true)
    try {
      const results = await window.api.fileManagerHealthCheck()
      setHealthCheckResults(results)
    } catch (err) {
      showError('Health check failed: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setHealthLoading(false)
    }
  }, [showError])

  const handleOpenInExplorer = useCallback(
    async (path: string) => {
      try {
        await window.api.fileManagerOpenInExplorer(path)
      } catch (err) {
        showError('Failed to open: ' + (err instanceof Error ? err.message : String(err)))
      }
    },
    [showError]
  )

  const handleOpenFile = useCallback(
    async (path: string) => {
      try {
        await window.api.fileManagerOpenFile(path)
      } catch (err) {
        showError('Failed to open file: ' + (err instanceof Error ? err.message : String(err)))
      }
    },
    [showError]
  )

  const handleSaveRoot = useCallback(async () => {
    const val = newRootInput.trim()
    if (!val) return
    try {
      await window.api.fileManagerSetRoot(val)
      setRootPath(val)
      setShowSettings(false)
      showSuccess('Root folder updated.')
      await loadTree(val)
      setSelectedPath(val)
      await loadContents(val)
    } catch (err) {
      showError('Failed to set root: ' + (err instanceof Error ? err.message : String(err)))
    }
  }, [newRootInput, loadTree, loadContents, showSuccess, showError])

  const handleBrowseRoot = useCallback(async () => {
    try {
      const dir = await window.api.setupSelectDirectory()
      if (dir) {
        setNewRootInput(dir)
      }
    } catch {
      // user cancelled
    }
  }, [])

  const handleRefresh = useCallback(async () => {
    await loadTree()
    if (selectedPath) await loadContents(selectedPath)
    showToast('Refreshed', 'info')
  }, [loadTree, selectedPath, loadContents, showToast])

  const handleDoubleClickItem = useCallback(
    async (item: FileNode) => {
      if (item.isDirectory) {
        setSelectedPath(item.path)
        await loadContents(item.path)
        setExpandedPaths((prev) => {
          const next = new Set(prev)
          next.add(item.path)
          return next
        })
      } else {
        await handleOpenFile(item.path)
      }
    },
    [loadContents, handleOpenFile]
  )

  // -------------------------------------------------------------------------
  // Breadcrumbs
  // -------------------------------------------------------------------------

  const getBreadcrumbs = useCallback(() => {
    if (!selectedPath || !rootPath) return []
    const normRoot = rootPath.replace(/\\/g, '/')
    const normSelected = selectedPath.replace(/\\/g, '/')
    const relative = normSelected.startsWith(normRoot)
      ? normSelected.slice(normRoot.length).replace(/^\//, '')
      : ''
    const crumbs = [{ name: baseName(rootPath), fullPath: rootPath }]
    if (relative) {
      const parts = relative.split('/').filter(Boolean)
      let current = rootPath
      for (const part of parts) {
        current = current + '\\' + part
        crumbs.push({ name: part, fullPath: current })
      }
    }
    return crumbs
  }, [selectedPath, rootPath])

  // -------------------------------------------------------------------------
  // Filtered contents
  // -------------------------------------------------------------------------

  const filteredContents = contents
    .filter((item) => {
      if (!search) return true
      return item.name.toLowerCase().includes(search.toLowerCase())
    })
    .sort((a, b) => {
      // Folders first, then alphabetical
      if (a.isDirectory && !b.isDirectory) return -1
      if (!a.isDirectory && b.isDirectory) return 1
      return a.name.localeCompare(b.name)
    })

  // -------------------------------------------------------------------------
  // First-time setup
  // -------------------------------------------------------------------------

  if (rootPath === null && !loading) {
    // Still checking — show nothing while loadRoot runs
  }

  if (rootPath === null) {
    return (
      <div style={{ padding: 32 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            marginBottom: 24
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              background: 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <HardDrive size={22} color="#fff" />
          </div>
          <div>
            <h2 style={{ margin: 0, color: 'var(--text-primary)', fontSize: '1.4rem' }}>
              File Manager
            </h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
              Manage your document folder structure
            </p>
          </div>
        </div>

        <div
          className="glass-card"
          style={{
            padding: 40,
            textAlign: 'center',
            maxWidth: 500
          }}
        >
          <HardDrive size={48} style={{ color: 'var(--text-secondary)', marginBottom: 16 }} />
          <h3
            style={{
              color: 'var(--text-primary)',
              marginBottom: 8,
              fontSize: '1.1rem'
            }}
          >
            Configure Your Document Root
          </h3>
          <p
            style={{
              color: 'var(--text-secondary)',
              fontSize: '0.9rem',
              marginBottom: 24,
              lineHeight: 1.5
            }}
          >
            Select the root folder where your vessel documents are stored. This will be the
            top-level folder displayed in the file manager.
          </p>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <input
              type="text"
              value={newRootInput}
              onChange={(e) => setNewRootInput(e.target.value)}
              placeholder="C:\Documents\Vessels"
              style={{ width: 280 }}
            />
            <button className="btn-secondary" onClick={handleBrowseRoot}>
              Browse
            </button>
            <button
              className="btn-primary"
              onClick={handleSaveRoot}
              disabled={!newRootInput.trim()}
              title={!newRootInput.trim() ? 'Type the folder first' : undefined}
            >
              Save
            </button>
          </div>
        </div>
      </div>
    )
  }

  // -------------------------------------------------------------------------
  // Health check summary
  // -------------------------------------------------------------------------

  const healthOk = healthCheckResults?.filter((r) => r.exists).length ?? 0
  const healthBroken = healthCheckResults?.filter((r) => !r.exists).length ?? 0
  const healthTotal = healthCheckResults?.length ?? 0

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <div style={{ padding: 32, height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 20
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              background: 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <HardDrive size={22} color="#fff" />
          </div>
          <div>
            <h2 style={{ margin: 0, color: 'var(--text-primary)', fontSize: '1.4rem' }}>
              File Manager
            </h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
              Browse and manage your document folder structure
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn-secondary"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            onClick={handleHealthCheck}
            disabled={healthLoading}
          >
            <Activity size={15} />
            {healthLoading ? 'Checking...' : 'Health Check'}
          </button>
          <button
            className="btn-secondary"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            onClick={() => {
              setNewRootInput(rootPath || '')
              setShowSettings(true)
            }}
          >
            <Settings size={15} />
            Settings
          </button>
        </div>
      </div>

      {/* Main two-panel layout */}
      <div className="file-panels">
        {/* Tree panel (left) */}
        <div
          className="glass-card file-tree"
          style={{
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          <div
            style={{
              padding: '12px 14px 8px',
              borderBottom: '1px solid var(--table-border)',
              fontSize: '0.8rem',
              fontWeight: 600,
              color: 'var(--text-secondary)',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <Folder size={14} />
            Folders
          </div>
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              overflowX: 'hidden',
              padding: '6px 4px'
            }}
          >
            {loading && !tree ? (
              <div
                style={{
                  padding: 20,
                  textAlign: 'center',
                  color: 'var(--text-secondary)',
                  fontSize: '0.85rem'
                }}
              >
                <RefreshCw
                  size={18}
                  style={{ animation: 'spin 1s linear infinite', marginBottom: 8 }}
                />
                <div>Loading...</div>
              </div>
            ) : tree ? (
              <TreeNode
                node={tree}
                depth={0}
                selectedPath={selectedPath}
                expandedPaths={expandedPaths}
                onSelect={handleSelectFolder}
                onToggle={handleToggleExpand}
                onContextMenu={handleTreeContextMenu}
              />
            ) : null}
          </div>
        </div>

        {/* Contents panel (right) */}
        <div
          className="glass-card"
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          {/* Breadcrumb */}
          <div
            style={{
              padding: '10px 16px',
              borderBottom: '1px solid var(--table-border)',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              fontSize: '0.85rem',
              flexWrap: 'wrap'
            }}
          >
            {getBreadcrumbs().map((crumb, i, arr) => (
              <span key={crumb.fullPath} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <span
                  style={{
                    cursor: 'pointer',
                    color: i === arr.length - 1 ? 'var(--text-primary)' : 'var(--accent-primary)',
                    fontWeight: i === arr.length - 1 ? 600 : 400
                  }}
                  onClick={() => handleSelectFolder(crumb.fullPath)}
                >
                  {crumb.name}
                </span>
                {i < arr.length - 1 && (
                  <ChevronRight size={13} style={{ color: 'var(--text-secondary)' }} />
                )}
              </span>
            ))}
          </div>

          {/* Toolbar */}
          <div
            style={{
              padding: '8px 16px',
              borderBottom: '1px solid var(--table-border)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap'
            }}
          >
            <button
              className="btn-secondary"
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 12px' }}
              onClick={() => {
                if (selectedPath) {
                  setNewFolderModal(selectedPath)
                  setNewFolderName('')
                }
              }}
              disabled={!selectedPath}
              title={!selectedPath ? 'Choose a folder on the left first' : undefined}
            >
              <FolderPlus size={14} />
              New Folder
            </button>
            <button
              className="btn-secondary"
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 12px' }}
              onClick={() => selectedPath && handleOpenInExplorer(selectedPath)}
              disabled={!selectedPath}
              title={!selectedPath ? 'Choose a folder on the left first' : undefined}
            >
              <ExternalLink size={14} />
              Open in Explorer
            </button>
            <button
              title="Refresh"
              aria-label="Refresh"
              className="btn-secondary"
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 12px' }}
              onClick={handleRefresh}
            >
              <RefreshCw size={14} />
            </button>

            <div style={{ flex: 1 }} />

            {/* Search */}
            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-secondary)'
                }}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter..."
                style={{
                  width: 180,
                  padding: '5px 12px 5px 30px',
                  fontSize: '0.83rem'
                }}
              />
            </div>
          </div>

          {/* File list */}
          <div style={{ flex: 1, overflowY: 'auto', '--page-pad': '0px' } as React.CSSProperties}>
            {filteredContents.length === 0 ? (
              <div
                style={{
                  padding: 56,
                  textAlign: 'center',
                  color: 'var(--text-secondary)',
                  fontSize: '0.9rem'
                }}
              >
                <Folder
                  size={44}
                  style={{ color: 'var(--text-secondary)', opacity: 0.3, marginBottom: 16 }}
                />
                <div style={{ fontWeight: 500 }}>
                  {search ? 'No matching items' : 'This folder is empty'}
                </div>
                <div style={{ fontSize: '0.8rem', marginTop: 6, opacity: 0.7 }}>
                  {search
                    ? 'Try a different search term'
                    : 'Create a new folder or add files via Explorer'}
                </div>
              </div>
            ) : (
              <TableWrap style={{ border: 'none', borderRadius: 0 }}>
                <table className="data-table" style={{ tableLayout: 'fixed' }}>
                  <thead>
                    <tr>
                      <th style={{ width: 200 }}>Name</th>
                      <th className="num" data-drop="1" style={{ width: 90 }}>
                        Size
                      </th>
                      <th className="num" data-drop="2" style={{ width: 130 }}>
                        Modified
                      </th>
                      <th style={{ width: 160, textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredContents.map((item) => (
                      <tr
                        key={item.path}
                        className="clickable"
                        onDoubleClick={() => handleDoubleClickItem(item)}
                        onContextMenu={(e) =>
                          handleContentsContextMenu(e, item.path, item.isDirectory)
                        }
                      >
                        {/* Name + icon */}
                        <td>
                          <span
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 12,
                              overflow: 'hidden'
                            }}
                          >
                            <span
                              style={{
                                width: 36,
                                height: 36,
                                borderRadius: 8,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                                background: item.isDirectory
                                  ? 'rgba(255,176,32,0.12)'
                                  : 'rgba(var(--accent-primary-rgb), 0.08)'
                              }}
                            >
                              {item.isDirectory ? (
                                <Folder size={18} style={{ color: '#ffb020' }} />
                              ) : (
                                getFileIcon(item.name)
                              )}
                            </span>
                            <span
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                fontWeight: item.isDirectory ? 600 : 400
                              }}
                            >
                              {item.name}
                            </span>
                          </span>
                        </td>

                        <td className="num muted">
                          {!item.isDirectory && item.size != null ? formatSize(item.size) : '—'}
                        </td>

                        <td className="num muted">{formatDate(item.modified)}</td>

                        {/* Action buttons */}
                        <td onClick={(e) => e.stopPropagation()}>
                          <span style={{ display: 'flex', gap: 2, justifyContent: 'center' }}>
                            {!item.isDirectory ? (
                              <button
                                className="btn-ghost btn-icon btn-sm"
                                onClick={() => handleOpenFile(item.path)}
                                title="Open file"
                                style={{ color: 'var(--accent-primary)' }}
                              >
                                <ExternalLink size={15} />
                              </button>
                            ) : (
                              <button
                                className="btn-ghost btn-icon btn-sm"
                                onClick={() => handleSelectFolder(item.path)}
                                title="Open folder"
                                style={{ color: '#ffb020' }}
                              >
                                <FolderOpen size={15} />
                              </button>
                            )}
                            <button
                              className="btn-ghost btn-icon btn-sm"
                              onClick={() => {
                                setRenameModal({ path: item.path, name: item.name })
                              }}
                              title="Rename"
                            >
                              <Edit3 size={15} />
                            </button>
                            <button
                              className="btn-ghost btn-icon btn-sm"
                              onClick={() => {
                                setMoveModal({ sourcePath: item.path })
                              }}
                              title="Move"
                            >
                              <Move size={15} />
                            </button>
                            <button
                              className="btn-ghost btn-icon btn-sm"
                              onClick={() => handleOpenInExplorer(item.path)}
                              title="Show in Explorer"
                            >
                              <HardDrive size={15} />
                            </button>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </div>

          {/* Status bar */}
          <div
            style={{
              padding: '8px 16px',
              borderTop: '1px solid var(--table-border)',
              fontSize: '0.75rem',
              color: 'var(--text-secondary)',
              display: 'flex',
              gap: 16,
              background: 'var(--table-header-bg)'
            }}
          >
            <span>
              {filteredContents.filter((c) => c.isDirectory).length} folder
              {filteredContents.filter((c) => c.isDirectory).length !== 1 ? 's' : ''}
            </span>
            <span>·</span>
            <span>
              {filteredContents.filter((c) => !c.isDirectory).length} file
              {filteredContents.filter((c) => !c.isDirectory).length !== 1 ? 's' : ''}
            </span>
          </div>
        </div>
      </div>

      {/* ======================== Context Menu ======================== */}
      {contextMenu && (
        <div
          style={{
            position: 'fixed',
            left: contextMenu.x,
            top: contextMenu.y,
            background: 'var(--bg-primary)',
            border: 'var(--glass-border)',
            borderRadius: 8,
            boxShadow: '0 8px 30px rgba(0,0,0,0.35)',
            zIndex: 2000,
            minWidth: 180,
            padding: '4px 0',
            fontSize: '0.87rem'
          }}
          onClick={(e) => e.stopPropagation()}
          role="menu"
          ref={contextMenuRef}
          onKeyDown={onContextMenuKey}
        >
          {contextMenu.isDir && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 14px',
                  cursor: 'pointer',
                  color: 'var(--text-primary)'
                }}
                role="menuitem"
                tabIndex={-1}
                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-card-hover)')}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                onClick={() => {
                  setRenameModal({ path: contextMenu.path, name: baseName(contextMenu.path) })
                  setContextMenu(null)
                }}
              >
                <Edit3 size={15} /> Rename
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 14px',
                  cursor: 'pointer',
                  color: 'var(--text-primary)'
                }}
                role="menuitem"
                tabIndex={-1}
                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-card-hover)')}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                onClick={() => {
                  setMoveModal({ sourcePath: contextMenu.path })
                  setMoveDestination(null)
                  setContextMenu(null)
                }}
              >
                <Move size={15} /> Move to...
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 14px',
                  cursor: 'pointer',
                  color: 'var(--text-primary)'
                }}
                role="menuitem"
                tabIndex={-1}
                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-card-hover)')}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                onClick={() => {
                  setNewFolderModal(contextMenu.path)
                  setNewFolderName('')
                  setContextMenu(null)
                }}
              >
                <FolderPlus size={15} /> New Subfolder
              </div>
            </>
          )}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 14px',
              cursor: 'pointer',
              color: 'var(--text-primary)'
            }}
            role="menuitem"
            tabIndex={-1}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-card-hover)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            onClick={() => {
              handleOpenInExplorer(contextMenu.path)
              setContextMenu(null)
            }}
          >
            <ExternalLink size={15} /> Open in Explorer
          </div>
        </div>
      )}

      {/* ======================== Rename Modal ======================== */}
      {renameModal && (
        <Modal
          title="Rename"
          icon={<Edit3 size={18} />}
          onClose={() => setRenameModal(null)}
          width={480}
          closeOnOverlay={false}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setRenameModal(null)}>
                Cancel
              </button>
              <button className="btn-primary" onClick={handleRename}>
                Rename
              </button>
            </>
          }
        >
          <p
            style={{
              color: 'var(--text-secondary)',
              fontSize: '0.85rem',
              margin: '0 0 12px'
            }}
          >
            Enter a new name for <strong>{renameModal.name}</strong>
          </p>
          <input
            ref={renameInputRef}
            type="text"
            defaultValue={renameModal.name}
            style={{ width: '100%' }}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleRename()
              if (e.key === 'Escape') setRenameModal(null)
            }}
          />
          <p
            style={{
              color: 'var(--text-secondary)',
              fontSize: '0.8rem',
              margin: '8px 0 0',
              fontStyle: 'italic'
            }}
          >
            Any file links pointing to this folder will be automatically updated.
          </p>
        </Modal>
      )}

      {/* ======================== Move Modal ======================== */}
      {moveModal && (
        <Modal
          title="Move folder"
          icon={<Move size={18} />}
          onClose={() => setMoveModal(null)}
          width={520}
          closeOnOverlay={false}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setMoveModal(null)}>
                Cancel
              </button>
              <button
                className="btn-primary"
                onClick={handleMove}
                disabled={!moveDestination}
                title={!moveDestination ? 'Choose where to move it first' : undefined}
              >
                Move
              </button>
            </>
          }
        >
          <p
            style={{
              color: 'var(--text-secondary)',
              fontSize: '0.85rem',
              margin: '0 0 12px'
            }}
          >
            Moving <strong>{baseName(moveModal.sourcePath)}</strong>. Select a destination folder:
          </p>

          <div
            style={{
              border: '1px solid var(--input-border)',
              borderRadius: 8,
              maxHeight: 300,
              overflowY: 'auto',
              padding: '6px 4px',
              background: 'var(--input-bg)'
            }}
          >
            {tree ? (
              <MoveTreeNode
                node={tree}
                depth={0}
                sourcePath={moveModal.sourcePath}
                destination={moveDestination}
                onSelect={setMoveDestination}
              />
            ) : (
              <div
                style={{
                  padding: 16,
                  textAlign: 'center',
                  color: 'var(--text-secondary)'
                }}
              >
                Loading tree...
              </div>
            )}
          </div>

          {moveDestination && (
            <div
              style={{
                marginTop: 12,
                padding: '8px 12px',
                borderRadius: 8,
                background: 'rgba(var(--accent-primary-rgb), 0.08)',
                border: '1px solid rgba(var(--accent-primary-rgb), 0.2)',
                fontSize: '0.83rem',
                color: 'var(--text-primary)'
              }}
            >
              <strong>Destination:</strong> {moveDestination}
            </div>
          )}

          <p
            style={{
              color: 'var(--text-secondary)',
              fontSize: '0.8rem',
              margin: '8px 0 0',
              fontStyle: 'italic'
            }}
          >
            File links under this folder will be automatically remapped.
          </p>
        </Modal>
      )}

      {/* ======================== New Folder Modal ======================== */}
      {newFolderModal && (
        <Modal
          title="New folder"
          icon={<FolderPlus size={18} />}
          onClose={() => setNewFolderModal(null)}
          width={480}
          closeOnOverlay={false}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setNewFolderModal(null)}>
                Cancel
              </button>
              <button
                className="btn-primary"
                onClick={handleCreateFolder}
                disabled={!newFolderName.trim()}
                title={!newFolderName.trim() ? 'Type a name first' : undefined}
              >
                Create
              </button>
            </>
          }
        >
          <p
            style={{
              color: 'var(--text-secondary)',
              fontSize: '0.85rem',
              margin: '0 0 12px'
            }}
          >
            Create a new folder in <strong>{baseName(newFolderModal)}</strong>
          </p>
          <input
            ref={newFolderInputRef}
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Folder name"
            style={{ width: '100%' }}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreateFolder()
              if (e.key === 'Escape') setNewFolderModal(null)
            }}
          />
        </Modal>
      )}

      {/* ======================== Health Check Modal ======================== */}
      {healthCheckResults && (
        <Modal
          title="File link health check"
          icon={<Activity size={18} />}
          onClose={() => setHealthCheckResults(null)}
          width={640}
          footer={
            <button className="btn-secondary" onClick={() => setHealthCheckResults(null)}>
              Close
            </button>
          }
        >
          {/* Summary */}
          <div
            style={{
              display: 'flex',
              gap: 12,
              marginBottom: 16
            }}
          >
            <div
              style={{
                flex: 1,
                padding: '10px 14px',
                borderRadius: 8,
                background: 'rgba(0,255,136,0.08)',
                border: '1px solid rgba(0,255,136,0.2)',
                textAlign: 'center'
              }}
            >
              <div style={{ fontSize: '1.3rem', fontWeight: 700, color: 'var(--success)' }}>
                {healthOk}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>OK</div>
            </div>
            <div
              style={{
                flex: 1,
                padding: '10px 14px',
                borderRadius: 8,
                background: healthBroken > 0 ? 'rgba(255,77,77,0.08)' : 'rgba(0,255,136,0.08)',
                border: `1px solid ${healthBroken > 0 ? 'rgba(255,77,77,0.2)' : 'rgba(0,255,136,0.2)'}`,
                textAlign: 'center'
              }}
            >
              <div
                style={{
                  fontSize: '1.3rem',
                  fontWeight: 700,
                  color: healthBroken > 0 ? 'var(--danger)' : 'var(--success)'
                }}
              >
                {healthBroken}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Broken</div>
            </div>
            <div
              style={{
                flex: 1,
                padding: '10px 14px',
                borderRadius: 8,
                background: 'var(--bg-card)',
                border: 'var(--glass-border)',
                textAlign: 'center'
              }}
            >
              <div style={{ fontSize: '1.3rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {healthTotal}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Total</div>
            </div>
          </div>

          {/* Results list */}
          <div className="table-wrap">
            {healthTotal === 0 ? (
              <div
                style={{
                  padding: 24,
                  textAlign: 'center',
                  color: 'var(--text-secondary)'
                }}
              >
                No file links found in the database.
              </div>
            ) : (
              healthCheckResults.map((r, i) => (
                <div
                  key={`${r.table}-${r.id}-${r.column}-${i}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 12px',
                    borderBottom:
                      i < healthCheckResults.length - 1 ? '1px solid var(--table-border)' : 'none',
                    fontSize: '0.83rem'
                  }}
                >
                  {r.exists ? (
                    <CheckCircle size={15} style={{ color: 'var(--success)', flexShrink: 0 }} />
                  ) : (
                    <XCircle size={15} style={{ color: 'var(--danger)', flexShrink: 0 }} />
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        color: 'var(--text-primary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                      title={r.path}
                    >
                      {r.label || baseName(r.path)}
                    </div>
                    <div
                      style={{
                        fontSize: '0.76rem',
                        color: 'var(--text-secondary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                      title={r.path}
                    >
                      {r.path}
                    </div>
                  </div>
                  <div
                    style={{
                      fontSize: '0.72rem',
                      padding: '2px 6px',
                      borderRadius: 4,
                      background: r.exists ? 'rgba(0,255,136,0.1)' : 'rgba(255,77,77,0.1)',
                      color: r.exists ? 'var(--success)' : 'var(--danger)',
                      fontWeight: 600,
                      flexShrink: 0
                    }}
                  >
                    {r.exists ? 'OK' : 'MISSING'}
                  </div>
                </div>
              ))
            )}
          </div>
        </Modal>
      )}

      {/* ======================== Settings Modal ======================== */}
      {showSettings && (
        <Modal
          title="File Manager settings"
          icon={<Settings size={18} />}
          onClose={() => setShowSettings(false)}
          width={520}
          closeOnOverlay={false}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setShowSettings(false)}>
                Cancel
              </button>
              <button
                className="btn-primary"
                onClick={handleSaveRoot}
                disabled={!newRootInput.trim()}
                title={!newRootInput.trim() ? 'Type the folder first' : undefined}
              >
                Save
              </button>
            </>
          }
        >
          <p
            style={{
              color: 'var(--text-secondary)',
              fontSize: '0.85rem',
              margin: '0 0 16px'
            }}
          >
            Configure the root document folder. All files and folders will be displayed relative to
            this path.
          </p>

          <div className="form-grid">
            <Field
              label="Root folder path"
              span="all"
              hint={
                rootPath ? (
                  <>
                    Current: <code style={{ color: 'var(--accent-primary)' }}>{rootPath}</code>
                  </>
                ) : undefined
              }
            >
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  value={newRootInput}
                  onChange={(e) => setNewRootInput(e.target.value)}
                  style={{ flex: 1 }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveRoot()
                  }}
                />
                <button className="btn-secondary" onClick={handleBrowseRoot}>
                  Browse
                </button>
              </div>
            </Field>
          </div>
        </Modal>
      )}
    </div>
  )
}
