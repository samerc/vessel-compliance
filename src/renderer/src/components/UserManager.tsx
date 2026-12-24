import { useState, useEffect } from 'react'
import { User, UserGroup, PERMISSION_CATEGORIES } from '../../../shared/types'
import {
  Trash2,
  Shield,
  KeyRound,
  ArrowLeftRight,
  Users,
  X,
  Plus,
  Search,
  ChevronDown,
  ChevronRight,
  Key,
  Monitor,
  Pencil,
  Save,
  UserCog
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { formatDateTime } from '../utils/dateUtils'
import ConfirmationModal from './ConfirmationModal'
import ResetPasswordModal from './ResetPasswordModal'
import ColumnSelector from './ColumnSelector'
import { useColumnPrefs, type ColumnDef } from '../utils/useColumnPrefs'
import { PageHeader, Modal, Field, Badge, TableWrap } from './ui'
import { asArray } from '../utils/ipc'

interface UsersPageData {
  users: User[] | null
  groupNameMap: Record<string, string> | null
  userGroupMap: Record<string, string[]> | null
  userPermCounts: Record<string, number> | null
}

/** Loads users, group names and per-user group IDs / permission counts. A failed step leaves
 *  its field null so the caller keeps the previous value (same as the old progressive loader). */
async function fetchUsersPageData(): Promise<UsersPageData> {
  const out: UsersPageData = {
    users: null,
    groupNameMap: null,
    userGroupMap: null,
    userPermCounts: null
  }
  try {
    const data = await window.api.getUsers()
    out.users = asArray(data)

    // Load groups for name mapping
    try {
      const groups = await window.api.rbacGetGroups()
      if (Array.isArray(groups)) {
        const nameMap: Record<string, string> = {}
        for (const g of groups) {
          nameMap[g.id] = g.name
        }
        out.groupNameMap = nameMap
      }
    } catch {
      /* ignore */
    }

    // Load group IDs and permission counts per user
    const gMap: Record<string, string[]> = {}
    const pMap: Record<string, number> = {}
    await Promise.all(
      data.map(async (u: User) => {
        try {
          const [gIds, resolved] = await Promise.all([
            window.api.rbacGetUserGroupIds(u.id),
            window.api.rbacResolveUserPermissions(u.id)
          ])
          gMap[u.id] = Array.isArray(gIds) ? gIds : []
          pMap[u.id] = Array.isArray(resolved) ? resolved.length : 0
        } catch {
          gMap[u.id] = []
          pMap[u.id] = 0
        }
      })
    )
    out.userGroupMap = gMap
    out.userPermCounts = pMap
  } catch (err) {
    console.error('Failed to load users', err)
  }
  return out
}

export default function UserManager(): React.JSX.Element {
  const { user: currentUser, hasPermission } = useAuth()
  const canManageUsers = hasPermission('admin:users')
  const { showSuccess, showError } = useToast()
  const [users, setUsers] = useState<User[]>([])
  const [resettingUser, setResettingUser] = useState<string | null>(null)
  const [editingUserId, setEditingUserId] = useState<string | null>(null)
  const [editUsername, setEditUsername] = useState('')
  const [editFullName, setEditFullName] = useState('')
  const [tempPassword, setTempPassword] = useState<string | null>(null)
  const [resetFor, setResetFor] = useState<string | null>(null)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [userGroupMap, setUserGroupMap] = useState<Record<string, string[]>>({})
  const [userPermCounts, setUserPermCounts] = useState<Record<string, number>>({})
  const [groupNameMap, setGroupNameMap] = useState<Record<string, string>>({})

  // Column preferences
  const USER_COLUMNS: ColumnDef[] = [
    { id: 'user', label: 'User', defaultVisible: true },
    { id: 'groups', label: 'Groups', defaultVisible: true },
    { id: 'permissions', label: 'Permissions', defaultVisible: true },
    { id: 'version', label: 'Version', defaultVisible: true },
    { id: 'lastLogin', label: 'Last Login', defaultVisible: true },
    { id: 'actions', label: 'Actions', defaultVisible: true }
  ]
  const { visibleColumns: userVisibleCols, setVisibleColumns: setUserVisibleCols } = useColumnPrefs(
    'users',
    USER_COLUMNS
  )
  const userVisibleSet = new Set(userVisibleCols)

  // Confirmation modal state
  const [confirmation, setConfirmation] = useState<{
    show: boolean
    title: string
    message: string
    onConfirm: () => void
    isDangerous?: boolean
  }>({ show: false, title: '', message: '', onConfirm: () => {} })

  // Groups & Permissions modal state
  const [groupsModalUserId, setGroupsModalUserId] = useState<string | null>(null)
  const [allGroups, setAllGroups] = useState<UserGroup[]>([])
  const [userGroupIds, setUserGroupIds] = useState<string[]>([])
  const [userOverrides, setUserOverrides] = useState<{ permissionKey: string; granted: boolean }[]>(
    []
  )
  const [resolvedPerms, setResolvedPerms] = useState<string[]>([])
  // Each group's permissions, to show where an effective permission comes from
  const [groupPermsById, setGroupPermsById] = useState<Record<string, string[]>>({})
  const [overrideSearch, setOverrideSearch] = useState('')
  const [showOverrideDropdown, setShowOverrideDropdown] = useState(false)
  const [collapsedOverrideCats, setCollapsedOverrideCats] = useState<Set<string>>(new Set())

  // ... (rest of component)
  const [loading, setLoading] = useState(true)
  const [formData, setFormData] = useState({
    username: '',
    password: '',
    role: 'user' as 'admin' | 'user'
  })
  const [error, setError] = useState('')

  const applyUsersData = (d: UsersPageData): void => {
    if (d.users) setUsers(d.users)
    if (d.groupNameMap) setGroupNameMap(d.groupNameMap)
    if (d.userGroupMap) setUserGroupMap(d.userGroupMap)
    if (d.userPermCounts) setUserPermCounts(d.userPermCounts)
    setLoading(false)
  }

  const loadUsers = async (): Promise<void> => {
    applyUsersData(await fetchUsersPageData())
  }

  useEffect(() => {
    let alive = true
    void fetchUsersPageData().then((d) => {
      if (!alive) return
      if (d.users) setUsers(d.users)
      if (d.groupNameMap) setGroupNameMap(d.groupNameMap)
      if (d.userGroupMap) setUserGroupMap(d.userGroupMap)
      if (d.userPermCounts) setUserPermCounts(d.userPermCounts)
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [])

  const handleSaveUser = async (userId: string): Promise<void> => {
    if (!editUsername.trim()) {
      showError('Username is required')
      return
    }
    try {
      await window.api.updateUser(userId, {
        username: editUsername.trim(),
        fullName: editFullName.trim() || undefined
      })
      showSuccess('User updated')
      setEditingUserId(null)
      loadUsers()
    } catch (e) {
      showError((e instanceof Error ? e.message : '') || 'Failed to update user')
    }
  }

  const handleResetPassword = (username: string): void => {
    setTempPassword(null)
    setResetFor(username)
  }

  const handleDelete = async (id: string): Promise<void> => {
    if (id === currentUser?.id) {
      showError('You cannot delete your own account')
      return
    }
    const target = users.find((u) => u.id === id)
    const who = target ? target.fullName || target.username : 'this user'
    setConfirmation({
      show: true,
      title: 'Delete User?',
      message: `Delete ${who}${target?.fullName ? ` (${target.username})` : ''}? They can no longer sign in. This cannot be undone.`,
      isDangerous: true,
      onConfirm: async () => {
        setConfirmation((prev) => ({ ...prev, show: false }))
        try {
          await window.api.deleteUser(id)
          showSuccess(`${who} deleted`)
        } catch (err) {
          showError((err instanceof Error && err.message) || 'Failed to delete the user')
        }
        loadUsers()
      }
    })
  }

  const handleToggleRole = async (u: User): Promise<void> => {
    if (u.id === currentUser?.id) {
      showError('You cannot change your own role')
      return
    }
    const newRole = u.role === 'admin' ? 'user' : 'admin'
    setConfirmation({
      show: true,
      title: 'Change User Role?',
      message: `Change ${u.username} from ${u.role.toUpperCase()} to ${newRole.toUpperCase()}?`,
      onConfirm: async () => {
        try {
          await window.api.updateUserRole(u.id, newRole)
          showSuccess(`${u.username} is now ${newRole.toUpperCase()}`)
          loadUsers()
        } catch (err) {
          showError((err instanceof Error ? err.message : '') || 'Failed to update role')
        }
        setConfirmation((prev) => ({ ...prev, show: false }))
      }
    })
  }

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setError('')

    if (!formData.username || !formData.password) {
      setError('Username and password are required')
      return
    }

    try {
      const result = await window.api.authCreateUser(formData)
      if (result.success) {
        setFormData({ username: '', password: '', role: 'user' })
        setShowCreateForm(false)
        await loadUsers()
        if (result.userId) {
          openGroupsModal(result.userId)
        }
      } else {
        setError(result.message || 'Failed to create user')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  // ── Groups & Permissions Modal ──────────────────────────────────────────────
  const openGroupsModal = async (userId: string): Promise<void> => {
    setGroupsModalUserId(userId)
    setOverrideSearch('')
    setShowOverrideDropdown(false)
    try {
      const [groups, gIds, overrides, resolved] = await Promise.all([
        window.api.rbacGetGroups(),
        window.api.rbacGetUserGroupIds(userId),
        window.api.rbacGetUserPermissionOverrides(userId),
        window.api.rbacResolveUserPermissions(userId)
      ])
      setAllGroups(Array.isArray(groups) ? groups : [])
      setUserGroupIds(Array.isArray(gIds) ? gIds : [])
      const gl = Array.isArray(groups) ? groups : []
      const permLists = await Promise.all(
        gl.map((g) => window.api.rbacGetGroupPermissions(g.id).catch(() => []))
      )
      setGroupPermsById(
        Object.fromEntries(
          gl.map((g, i) => [g.id, Array.isArray(permLists[i]) ? permLists[i] : []])
        )
      )
      setUserOverrides(Array.isArray(overrides) ? overrides : [])
      setResolvedPerms(Array.isArray(resolved) ? resolved : [])
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to load group data')
      setGroupsModalUserId(null)
    }
  }

  const closeGroupsModal = (): void => {
    setGroupsModalUserId(null)
    setAllGroups([])
    setUserGroupIds([])
    setUserOverrides([])
    setResolvedPerms([])
  }

  const handleToggleUserGroup = async (groupId: string): Promise<void> => {
    if (!groupsModalUserId) return
    const next = userGroupIds.includes(groupId)
      ? userGroupIds.filter((id) => id !== groupId)
      : [...userGroupIds, groupId]
    setUserGroupIds(next)
    try {
      await window.api.rbacSetUserGroups(groupsModalUserId, next)
      // Refresh resolved permissions
      const resolved = await window.api.rbacResolveUserPermissions(groupsModalUserId)
      setResolvedPerms(Array.isArray(resolved) ? resolved : [])
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to update groups')
      const gIds = await window.api.rbacGetUserGroupIds(groupsModalUserId)
      setUserGroupIds(Array.isArray(gIds) ? gIds : [])
    }
  }

  const handleAddOverride = async (permKey: string, granted: boolean): Promise<void> => {
    if (!groupsModalUserId) return
    // Don't add if already overridden
    if (userOverrides.some((o) => o.permissionKey === permKey)) return
    const next = [...userOverrides, { permissionKey: permKey, granted }]
    setUserOverrides(next)
    setShowOverrideDropdown(false)
    setOverrideSearch('')
    try {
      await window.api.rbacSetUserPermissionOverrides(groupsModalUserId, next)
      const resolved = await window.api.rbacResolveUserPermissions(groupsModalUserId)
      setResolvedPerms(Array.isArray(resolved) ? resolved : [])
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to save override')
      const overrides = await window.api.rbacGetUserPermissionOverrides(groupsModalUserId)
      setUserOverrides(Array.isArray(overrides) ? overrides : [])
    }
  }

  const handleToggleOverrideGranted = async (permKey: string): Promise<void> => {
    if (!groupsModalUserId) return
    const next = userOverrides.map((o) =>
      o.permissionKey === permKey ? { ...o, granted: !o.granted } : o
    )
    setUserOverrides(next)
    try {
      await window.api.rbacSetUserPermissionOverrides(groupsModalUserId, next)
      const resolved = await window.api.rbacResolveUserPermissions(groupsModalUserId)
      setResolvedPerms(Array.isArray(resolved) ? resolved : [])
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to save override')
    }
  }

  const handleRemoveOverride = async (permKey: string): Promise<void> => {
    if (!groupsModalUserId) return
    const next = userOverrides.filter((o) => o.permissionKey !== permKey)
    setUserOverrides(next)
    try {
      await window.api.rbacSetUserPermissionOverrides(groupsModalUserId, next)
      const resolved = await window.api.rbacResolveUserPermissions(groupsModalUserId)
      setResolvedPerms(Array.isArray(resolved) ? resolved : [])
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to remove override')
    }
  }

  const getPermLabel = (key: string): string => {
    for (const cat of PERMISSION_CATEGORIES) {
      for (const p of cat.permissions) {
        if (p.key === key) return p.label
      }
    }
    return key
  }

  const getCatLabel = (key: string): string => {
    for (const cat of PERMISSION_CATEGORIES) {
      for (const p of cat.permissions) {
        if (p.key === key) return cat.label
      }
    }
    return ''
  }

  // All permission keys not yet overridden, filtered by search
  const availableOverrideKeys = PERMISSION_CATEGORIES.flatMap((cat) =>
    cat.permissions.map((p) => p.key)
  )
    .filter((k) => !userOverrides.some((o) => o.permissionKey === k))
    .filter((k) => {
      if (!overrideSearch.trim()) return true
      const lc = overrideSearch.toLowerCase()
      return getPermLabel(k).toLowerCase().includes(lc) || k.toLowerCase().includes(lc)
    })

  const modalUser = groupsModalUserId ? users.find((u) => u.id === groupsModalUserId) : null

  const parseVersionKey = (v: string): number => {
    // "7.6.7 (build 12)" → numeric key for comparison
    const match = v.match(/^(\d+)\.(\d+)\.(\d+)(?:\s*\(build\s*(\d+)\))?/)
    if (!match) return 0
    const [, major, minor, patch, build] = match
    return Number(major) * 1e9 + Number(minor) * 1e6 + Number(patch) * 1e3 + Number(build || 0)
  }
  const currentVersion = users.reduce((max, u) => {
    if (!u.lastAppVersion) return max
    return parseVersionKey(u.lastAppVersion) > parseVersionKey(max) ? u.lastAppVersion : max
  }, '0.0.0')
  const isOldVersion = (v?: string): boolean =>
    !!v && parseVersionKey(v) < parseVersionKey(currentVersion)
  const adminCount = users.filter((u) => u.role === 'admin').length
  const regularCount = users.filter((u) => u.role === 'user').length
  const onLatestCount = users.filter((u) => u.lastAppVersion === currentVersion).length

  // Role / override colours (theme-aware via tokens)
  const adminColor = 'var(--violet)'
  const adminBg = 'rgba(147,51,234,0.1)'
  const adminBorder = 'rgba(147,51,234,0.25)'
  const userColor = 'var(--success)'
  const userBg = 'rgba(34,197,94,0.1)'
  const grantColor = 'var(--success)'
  const grantBg = 'rgba(34,197,94,0.1)'
  const grantBorder = 'rgba(34,197,94,0.25)'

  const versionTone = (v?: string): 'success' | 'warning' | 'neutral' =>
    !v ? 'neutral' : v === currentVersion ? 'success' : isOldVersion(v) ? 'warning' : 'neutral'

  return (
    <div className="fade-in page wide">
      <PageHeader
        icon={<UserCog size={26} />}
        title="User Management"
        subtitle="Manage user accounts, roles, and administrative permissions."
      />

      {/* Stats Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: '16px',
          marginBottom: '24px'
        }}
      >
        {[
          {
            icon: <Users size={22} />,
            label: 'Total Users',
            value: users.length,
            gradient: 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))'
          },
          {
            icon: <Shield size={22} />,
            label: 'Admins',
            value: adminCount,
            gradient: 'linear-gradient(135deg, #9333ea, #7c3aed)'
          },
          {
            icon: <Key size={22} />,
            label: 'Regular Users',
            value: regularCount,
            gradient: 'linear-gradient(135deg, #22c55e, #16a34a)'
          },
          {
            icon: <Monitor size={22} />,
            label: 'On Latest Version',
            value: onLatestCount,
            gradient: 'linear-gradient(135deg, #3b82f6, #2563eb)'
          }
        ].map((stat, i) => (
          <div
            key={i}
            className="glass-card"
            style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '14px' }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: stat.gradient,
                color: '#fff',
                flexShrink: 0
              }}
            >
              {stat.icon}
            </div>
            <div>
              <div
                style={{
                  fontSize: '0.7rem',
                  fontWeight: '700',
                  letterSpacing: '0.8px',
                  textTransform: 'uppercase',
                  color: 'var(--text-secondary)'
                }}
              >
                {stat.label}
              </div>
              <div style={{ fontSize: '1.5rem', fontWeight: '700', lineHeight: 1.2 }}>
                {stat.value}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Create User — Collapsible Card */}
      {canManageUsers && (
        <div
          className="glass-card"
          style={{ padding: '0', marginBottom: '24px', overflow: 'hidden' }}
        >
          <button
            onClick={() => setShowCreateForm(!showCreateForm)}
            style={{
              width: '100%',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: '16px 20px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              color: 'var(--text-primary)',
              fontSize: '0.95rem',
              fontWeight: '600'
            }}
          >
            {showCreateForm ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
            <Shield size={18} color="var(--accent-primary)" />
            User Registration
            <Plus size={16} color="var(--accent-primary)" style={{ marginLeft: 'auto' }} />
          </button>
          {showCreateForm && (
            <div style={{ padding: '0 20px 20px' }}>
              {error && (
                <div
                  role="alert"
                  aria-live="polite"
                  style={{
                    marginBottom: '12px',
                    borderRadius: '8px',
                    background: 'rgba(255, 77, 77, 0.1)',
                    border: '1px solid rgba(255, 77, 77, 0.2)',
                    padding: '10px 12px',
                    fontSize: '0.85rem',
                    color: 'var(--danger)'
                  }}
                >
                  {error}
                </div>
              )}
              <form
                onSubmit={handleSubmit}
                className="form-grid"
                style={{ gridTemplateColumns: '2fr 2fr 1fr auto', alignItems: 'end' }}
              >
                <Field label="Username" htmlFor="new-user-username">
                  <input
                    id="new-user-username"
                    type="text"
                    value={formData.username}
                    onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  />
                </Field>
                <Field label="Password" htmlFor="new-user-password">
                  <input
                    id="new-user-password"
                    type="password"
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  />
                </Field>
                <Field label="Role" htmlFor="new-user-role">
                  <select
                    id="new-user-role"
                    value={formData.role}
                    onChange={(e) =>
                      setFormData({ ...formData, role: e.target.value as 'admin' | 'user' })
                    }
                  >
                    <option value="user">User</option>
                    <option value="admin">Admin</option>
                  </select>
                </Field>
                <button type="submit" className="btn-primary">
                  Create user
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Force Password Reset All */}
      {canManageUsers && (
        <div style={{ marginBottom: '24px' }}>
          <button
            className="btn-secondary"
            style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem' }}
            onClick={() => {
              setConfirmation({
                show: true,
                title: 'Force Password Reset?',
                message:
                  'All users will be required to set a new password on their next login. Continue?',
                isDangerous: true,
                onConfirm: async () => {
                  try {
                    await window.api.adminForcePasswordResetAll()
                    showSuccess('All users will be required to reset their password on next login')
                  } catch (err) {
                    showError(
                      (err instanceof Error ? err.message : '') || 'Failed to force password reset'
                    )
                  }
                  setConfirmation((prev) => ({ ...prev, show: false }))
                }
              })
            }}
          >
            <KeyRound size={16} />
            Force Password Reset (All Users)
          </button>
        </div>
      )}

      {/* Temp password banner */}
      {tempPassword && (
        <div
          className="glass-card"
          style={{
            padding: '16px',
            marginBottom: '24px',
            background: 'rgba(34, 197, 94, 0.08)',
            textAlign: 'center'
          }}
        >
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: 0 }}>
            New password for <strong>{resettingUser}</strong>:
          </p>
          <div
            style={{
              fontSize: '1.25rem',
              fontWeight: 'bold',
              color: 'var(--success)',
              margin: '8px 0'
            }}
          >
            <span className="mono">{tempPassword}</span>
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>
            Shown only now: copy it and give it to the user.
          </div>
          <button
            className="btn-secondary btn-sm"
            style={{ marginRight: '12px' }}
            onClick={() => {
              navigator.clipboard
                .writeText(tempPassword)
                .then(() => showSuccess('Password copied'))
                .catch(() => showError('Could not copy - select the password instead'))
            }}
          >
            Copy password
          </button>
          <button
            onClick={() => {
              setTempPassword(null)
              setResettingUser(null)
            }}
            style={{
              fontSize: '0.75rem',
              color: 'var(--accent-primary)',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              textDecoration: 'underline'
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div style={{ color: 'var(--text-secondary)' }}>Loading users...</div>
      ) : (
        <TableWrap>
          <table className="data-table">
            <caption className="sr-only">User accounts</caption>
            <thead>
              <tr>
                {userVisibleSet.has('user') && <th scope="col">User</th>}
                {userVisibleSet.has('groups') && <th scope="col">Groups</th>}
                {userVisibleSet.has('permissions') && (
                  <th data-drop="2" scope="col">
                    Permissions
                  </th>
                )}
                {userVisibleSet.has('version') && (
                  <th data-drop="1" scope="col">
                    Version
                  </th>
                )}
                {userVisibleSet.has('lastLogin') && (
                  <th data-drop="3" scope="col">
                    Last Login
                  </th>
                )}
                {userVisibleSet.has('actions') ? (
                  <th scope="col" style={{ textAlign: 'right' }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        gap: '8px'
                      }}
                    >
                      Actions
                      <ColumnSelector
                        pageKey="users"
                        allColumns={USER_COLUMNS}
                        visibleColumns={userVisibleCols}
                        onChange={setUserVisibleCols}
                      />
                    </div>
                  </th>
                ) : (
                  <th scope="col" style={{ textAlign: 'right' }}>
                    <ColumnSelector
                      pageKey="users"
                      allColumns={USER_COLUMNS}
                      visibleColumns={userVisibleCols}
                      onChange={setUserVisibleCols}
                    />
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const groupIds = userGroupMap[user.id] || []
                const permCount = userPermCounts[user.id] || 0
                const uIsAdmin = user.role === 'admin'

                return (
                  <tr key={user.id}>
                    {userVisibleSet.has('user') && (
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div
                            style={{
                              width: '36px',
                              height: '36px',
                              borderRadius: '50%',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              background: uIsAdmin
                                ? 'linear-gradient(135deg, #9333ea, #7c3aed)'
                                : 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))',
                              color: '#fff',
                              fontSize: '0.9rem',
                              fontWeight: '700',
                              flexShrink: 0,
                              textTransform: 'uppercase'
                            }}
                          >
                            {user.username.charAt(0)}
                          </div>
                          <div style={{ flex: 1 }}>
                            {editingUserId === user.id ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                  <input
                                    type="text"
                                    value={editUsername}
                                    onChange={(e) => setEditUsername(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleSaveUser(user.id)
                                      if (e.key === 'Escape') setEditingUserId(null)
                                    }}
                                    autoFocus
                                    placeholder="Username"
                                    style={{
                                      padding: '3px 8px',
                                      fontSize: '0.85rem',
                                      width: '140px'
                                    }}
                                  />
                                  <button
                                    title="Save"
                                    aria-label="Save"
                                    onClick={() => handleSaveUser(user.id)}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      cursor: 'pointer',
                                      color: 'var(--success)',
                                      padding: '2px'
                                    }}
                                  >
                                    <Save size={14} />
                                  </button>
                                  <button
                                    title="Cancel"
                                    aria-label="Cancel"
                                    onClick={() => setEditingUserId(null)}
                                    style={{
                                      background: 'transparent',
                                      border: 'none',
                                      cursor: 'pointer',
                                      color: 'var(--danger)',
                                      padding: '2px'
                                    }}
                                  >
                                    <X size={14} />
                                  </button>
                                </div>
                                <input
                                  type="text"
                                  value={editFullName}
                                  onChange={(e) => setEditFullName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveUser(user.id)
                                    if (e.key === 'Escape') setEditingUserId(null)
                                  }}
                                  placeholder="Full Name (optional)"
                                  style={{
                                    padding: '3px 8px',
                                    fontSize: '0.78rem',
                                    width: '200px'
                                  }}
                                />
                              </div>
                            ) : (
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <span style={{ fontWeight: '600', fontSize: '0.9rem' }}>
                                    {user.username}
                                  </span>
                                  {canManageUsers && (
                                    <button
                                      onClick={() => {
                                        setEditingUserId(user.id)
                                        setEditUsername(user.username)
                                        setEditFullName(user.fullName || '')
                                      }}
                                      style={{
                                        background: 'transparent',
                                        border: 'none',
                                        cursor: 'pointer',
                                        color: 'var(--text-secondary)',
                                        padding: '1px',
                                        opacity: 0.5
                                      }}
                                      title="Edit"
                                    >
                                      <Pencil size={11} />
                                    </button>
                                  )}
                                </div>
                                {user.fullName && (
                                  <div
                                    style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}
                                  >
                                    {user.fullName}
                                  </div>
                                )}
                                <Badge
                                  tone={uIsAdmin ? 'violet' : 'success'}
                                  style={{ marginTop: '2px' }}
                                >
                                  {user.role.toUpperCase()}
                                </Badge>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    )}
                    {userVisibleSet.has('groups') && (
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                          {groupIds.length === 0 ? (
                            <span
                              style={{
                                fontSize: '0.75rem',
                                color: 'var(--text-secondary)',
                                fontStyle: 'italic'
                              }}
                            >
                              —
                            </span>
                          ) : (
                            groupIds.map((gId) => (
                              <Badge key={gId} tone="info">
                                {groupNameMap[gId] || gId}
                              </Badge>
                            ))
                          )}
                        </div>
                      </td>
                    )}
                    {userVisibleSet.has('permissions') && (
                      <td>
                        <Badge tone="accent">{permCount}</Badge>
                      </td>
                    )}
                    {userVisibleSet.has('version') && (
                      <td>
                        <Badge tone={versionTone(user.lastAppVersion)}>
                          {user.lastAppVersion || '—'}
                        </Badge>
                      </td>
                    )}
                    {userVisibleSet.has('lastLogin') && (
                      <td className="muted">
                        {user.lastLoginAt ? (
                          formatDateTime(user.lastLoginAt)
                        ) : (
                          <span style={{ opacity: 0.5 }}>Never</span>
                        )}
                      </td>
                    )}
                    {userVisibleSet.has('actions') && (
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '4px' }}>
                          {canManageUsers && (
                            <button
                              onClick={() => openGroupsModal(user.id)}
                              style={{
                                background: 'transparent',
                                color: 'var(--accent-primary)',
                                padding: '7px',
                                border: 'none',
                                cursor: 'pointer',
                                borderRadius: '6px'
                              }}
                              className="hover-effect"
                              title="Groups & Permissions"
                            >
                              <Users size={16} />
                            </button>
                          )}
                          {canManageUsers && (
                            <button
                              onClick={() => handleToggleRole(user)}
                              style={{
                                background: 'transparent',
                                color: 'var(--text-secondary)',
                                padding: '7px',
                                border: 'none',
                                cursor: 'pointer',
                                borderRadius: '6px',
                                opacity: user.id === currentUser?.id ? 0.3 : 1
                              }}
                              className="hover-effect"
                              title={
                                user.id === currentUser?.id
                                  ? 'Cannot change own role'
                                  : `Change to ${user.role === 'admin' ? 'User' : 'Admin'}`
                              }
                              disabled={user.id === currentUser?.id}
                            >
                              <ArrowLeftRight size={16} />
                            </button>
                          )}
                          {canManageUsers && (
                            <button
                              onClick={() => handleResetPassword(user.username)}
                              style={{
                                background: 'transparent',
                                color: 'var(--accent-primary)',
                                padding: '7px',
                                border: 'none',
                                cursor: 'pointer',
                                borderRadius: '6px'
                              }}
                              className="hover-effect"
                              title="Reset Password"
                            >
                              <KeyRound size={16} />
                            </button>
                          )}
                          {canManageUsers && (
                            <button
                              onClick={() => {
                                setConfirmation({
                                  show: true,
                                  title: 'Force Password Change',
                                  message: `${user.username} will be required to set a new password on next login. Continue?`,
                                  isDangerous: false,
                                  onConfirm: async () => {
                                    try {
                                      await window.api.adminForcePasswordResetUsers([user.id])
                                      showSuccess(
                                        `${user.username} will be required to change password on next login`
                                      )
                                    } catch (err) {
                                      showError(
                                        (err instanceof Error ? err.message : '') || 'Failed'
                                      )
                                    }
                                    setConfirmation((prev) => ({ ...prev, show: false }))
                                  }
                                })
                              }}
                              style={{
                                background: 'transparent',
                                color: 'var(--warning)',
                                padding: '7px',
                                border: 'none',
                                cursor: 'pointer',
                                borderRadius: '6px'
                              }}
                              className="hover-effect"
                              title="Force Password Change on Next Login"
                            >
                              <Shield size={16} />
                            </button>
                          )}
                          {canManageUsers && (
                            <button
                              onClick={() => handleDelete(user.id)}
                              style={{
                                background: 'transparent',
                                color: 'var(--danger)',
                                padding: '7px',
                                border: 'none',
                                cursor: 'pointer',
                                borderRadius: '6px'
                              }}
                              className="hover-effect"
                              title="Delete User"
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableWrap>
      )}

      {/* Groups & Permissions Modal */}
      {groupsModalUserId && modalUser && (
        <Modal
          title="Groups & permissions"
          icon={<Users size={18} />}
          onClose={closeGroupsModal}
          width={600}
          closeOnOverlay={false}
        >
          <p style={{ margin: '0 0 20px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            {modalUser.username}
            <span
              style={{
                marginLeft: '8px',
                padding: '2px 8px',
                borderRadius: '8px',
                fontSize: '0.7rem',
                fontWeight: '600',
                background: modalUser.role === 'admin' ? adminBg : userBg,
                color: modalUser.role === 'admin' ? adminColor : userColor
              }}
            >
              {modalUser.role.toUpperCase()}
            </span>
          </p>

          {/* Section 1: Group Membership */}
          <div style={{ marginBottom: '24px' }}>
            <h4 className="form-section-title">Group membership</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {allGroups.map((group) => (
                <label
                  key={group.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    border: userGroupIds.includes(group.id)
                      ? '1px solid var(--accent-primary)'
                      : '1px solid var(--table-border)',
                    background: userGroupIds.includes(group.id)
                      ? 'var(--row-selected)'
                      : 'transparent',
                    cursor: 'pointer'
                  }}
                >
                  <input
                    type="checkbox"
                    checked={userGroupIds.includes(group.id)}
                    onChange={() => handleToggleUserGroup(group.id)}
                    style={{
                      accentColor: 'var(--accent-primary)',
                      width: '15px',
                      height: '15px',
                      flexShrink: 0
                    }}
                  />
                  <div style={{ flex: 1 }}>
                    <span style={{ fontWeight: '600', fontSize: '0.9rem' }}>{group.name}</span>
                    {group.description && (
                      <span
                        style={{
                          color: 'var(--text-secondary)',
                          fontSize: '0.8rem',
                          marginLeft: '8px'
                        }}
                      >
                        {group.description}
                      </span>
                    )}
                  </div>
                  {group.isSystem && (
                    <span
                      style={{
                        padding: '2px 6px',
                        borderRadius: '4px',
                        fontSize: '0.7rem',
                        fontWeight: '700',
                        background: adminBg,
                        color: adminColor,
                        border: `1px solid ${adminBorder}`
                      }}
                    >
                      SYSTEM
                    </span>
                  )}
                </label>
              ))}
              {allGroups.length === 0 && (
                <div
                  style={{
                    padding: '16px',
                    textAlign: 'center',
                    color: 'var(--text-secondary)',
                    fontSize: '0.85rem'
                  }}
                >
                  No groups available. Create groups in the Admin Panel.
                </div>
              )}
            </div>
          </div>

          {/* Divider */}
          <div style={{ height: '1px', background: 'var(--table-border)', margin: '0 0 24px' }} />

          {/* Section 2: Permission Overrides */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '10px'
              }}
            >
              <h4 className="form-section-title" style={{ margin: 0 }}>
                Permission overrides
              </h4>
              <div style={{ position: 'relative' }}>
                <button
                  onClick={() => setShowOverrideDropdown(!showOverrideDropdown)}
                  className="btn-secondary"
                  style={{
                    padding: '4px 12px',
                    fontSize: '0.8rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <Plus size={14} /> Add Override
                </button>
                {showOverrideDropdown && (
                  <div
                    style={{
                      position: 'absolute',
                      right: 0,
                      top: '100%',
                      marginTop: '4px',
                      width: '340px',
                      maxHeight: '300px',
                      overflowY: 'auto',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--glass-border-color)',
                      borderRadius: '10px',
                      boxShadow: '0 8px 32px rgba(0,0,0,0.3)',
                      zIndex: 10
                    }}
                  >
                    <div
                      style={{
                        padding: '8px',
                        borderBottom: '1px solid var(--table-border)',
                        position: 'sticky',
                        top: 0,
                        background: 'var(--bg-primary)'
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '4px 8px',
                          borderRadius: '6px',
                          border: '1px solid var(--input-border)'
                        }}
                      >
                        <Search size={14} color="var(--text-secondary)" />
                        <input
                          type="text"
                          value={overrideSearch}
                          onChange={(e) => setOverrideSearch(e.target.value)}
                          placeholder="Search permissions..."
                          autoFocus
                          style={{
                            flex: 1,
                            border: 'none',
                            background: 'transparent',
                            outline: 'none',
                            fontSize: '0.85rem',
                            color: 'var(--text-primary)',
                            padding: '2px 0'
                          }}
                        />
                      </div>
                    </div>
                    <div style={{ padding: '4px' }}>
                      {availableOverrideKeys.length === 0 && (
                        <div
                          style={{
                            padding: '12px',
                            textAlign: 'center',
                            color: 'var(--text-secondary)',
                            fontSize: '0.82rem'
                          }}
                        >
                          {overrideSearch
                            ? 'No matching permissions'
                            : 'All permissions already overridden'}
                        </div>
                      )}
                      {PERMISSION_CATEGORIES.map((cat) => {
                        const catPerms = cat.permissions.filter((p) =>
                          availableOverrideKeys.includes(p.key)
                        )
                        if (catPerms.length === 0) return null
                        const collapsed = collapsedOverrideCats.has(cat.key)
                        return (
                          <div key={cat.key}>
                            <div
                              onClick={() => {
                                setCollapsedOverrideCats((prev) => {
                                  const next = new Set(prev)
                                  if (next.has(cat.key)) next.delete(cat.key)
                                  else next.add(cat.key)
                                  return next
                                })
                              }}
                              style={{
                                padding: '6px 8px',
                                fontSize: '0.7rem',
                                fontWeight: '700',
                                letterSpacing: '0.8px',
                                textTransform: 'uppercase',
                                color: 'var(--text-secondary)',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                            >
                              {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                              {cat.label}
                            </div>
                            {!collapsed &&
                              catPerms.map((perm) => (
                                <div
                                  key={perm.key}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '2px 8px 2px 20px'
                                  }}
                                >
                                  <span
                                    style={{
                                      flex: 1,
                                      fontSize: '0.82rem',
                                      color: 'var(--text-primary)'
                                    }}
                                  >
                                    {perm.label}
                                  </span>
                                  <button
                                    onClick={() => handleAddOverride(perm.key, true)}
                                    style={{
                                      background: grantBg,
                                      border: `1px solid ${grantBorder}`,
                                      borderRadius: '4px',
                                      padding: '2px 8px',
                                      fontSize: '0.7rem',
                                      fontWeight: '600',
                                      color: grantColor,
                                      cursor: 'pointer'
                                    }}
                                    title="Grant this permission"
                                  >
                                    Grant
                                  </button>
                                  <button
                                    onClick={() => handleAddOverride(perm.key, false)}
                                    style={{
                                      background: 'rgba(255,77,77,0.1)',
                                      border: '1px solid rgba(255,77,77,0.2)',
                                      borderRadius: '4px',
                                      padding: '2px 8px',
                                      fontSize: '0.7rem',
                                      fontWeight: '600',
                                      color: 'var(--danger)',
                                      cursor: 'pointer'
                                    }}
                                    title="Revoke this permission"
                                  >
                                    Revoke
                                  </button>
                                </div>
                              ))}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <p
              style={{
                fontSize: '0.78rem',
                color: 'var(--text-secondary)',
                margin: '0 0 12px',
                fontStyle: 'italic'
              }}
            >
              Overrides take precedence over group permissions. Grant adds a permission; Revoke
              removes it.
            </p>

            {userOverrides.length === 0 ? (
              <div
                style={{
                  padding: '20px',
                  textAlign: 'center',
                  color: 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  borderRadius: '8px',
                  border: '1px dashed var(--table-border)'
                }}
              >
                No overrides configured. This user inherits all permissions from their groups.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {userOverrides.map((override) => (
                  <div
                    key={override.permissionKey}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: override.granted
                        ? `1px solid ${grantBorder}`
                        : '1px solid rgba(255,77,77,0.2)',
                      background: override.granted ? grantBg : 'rgba(255,77,77,0.04)'
                    }}
                  >
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: '4px',
                        fontSize: '0.7rem',
                        fontWeight: '700',
                        letterSpacing: '0.5px',
                        background: override.granted ? grantBg : 'rgba(255,77,77,0.15)',
                        color: override.granted ? grantColor : 'var(--danger)'
                      }}
                    >
                      {override.granted ? 'GRANT' : 'REVOKE'}
                    </span>
                    <div style={{ flex: 1 }}>
                      <span
                        style={{
                          fontSize: '0.88rem',
                          color: 'var(--text-primary)',
                          textDecoration: !override.granted ? 'line-through' : 'none',
                          opacity: !override.granted ? 0.7 : 1
                        }}
                      >
                        {getPermLabel(override.permissionKey)}
                      </span>
                      <span
                        style={{
                          fontSize: '0.72rem',
                          color: 'var(--text-secondary)',
                          marginLeft: '8px'
                        }}
                      >
                        {getCatLabel(override.permissionKey)}
                      </span>
                    </div>
                    <button
                      onClick={() => handleToggleOverrideGranted(override.permissionKey)}
                      style={{
                        background: 'transparent',
                        border: '1px solid var(--table-border)',
                        borderRadius: '4px',
                        padding: '2px 8px',
                        fontSize: '0.7rem',
                        cursor: 'pointer',
                        color: 'var(--text-secondary)'
                      }}
                      title={override.granted ? 'Switch to Revoke' : 'Switch to Grant'}
                    >
                      {override.granted ? 'Revoke' : 'Grant'}
                    </button>
                    <button
                      onClick={() => handleRemoveOverride(override.permissionKey)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--danger)',
                        padding: '4px'
                      }}
                      title="Remove override"
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Resolved Permissions Summary */}
            <div
              style={{
                marginTop: '20px',
                padding: '12px',
                borderRadius: '8px',
                background: 'rgba(var(--accent-primary-rgb), 0.04)',
                border: '1px solid var(--table-border)'
              }}
            >
              <div
                style={{
                  fontSize: '0.7rem',
                  fontWeight: '700',
                  letterSpacing: '0.8px',
                  textTransform: 'uppercase',
                  color: 'var(--text-secondary)',
                  marginBottom: '6px'
                }}
              >
                Effective Permissions ({resolvedPerms.length})
              </div>
              {resolvedPerms.length === 0 && (
                <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>None</span>
              )}
              {/* By area, each with where it comes from (hover): groups or a direct grant */}
              {PERMISSION_CATEGORIES.map((cat) => {
                const keys = cat.permissions
                  .map((p) => p.key)
                  .filter((k) => resolvedPerms.includes(k))
                if (keys.length === 0) return null
                return (
                  <div
                    key={cat.key}
                    style={{
                      display: 'flex',
                      gap: '8px',
                      alignItems: 'baseline',
                      marginTop: '6px'
                    }}
                  >
                    <span
                      style={{
                        width: '110px',
                        flexShrink: 0,
                        fontSize: '0.75rem',
                        color: 'var(--text-secondary)'
                      }}
                    >
                      {cat.label}
                    </span>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {keys.map((key) => {
                        const fromGroups = allGroups
                          .filter(
                            (g) =>
                              userGroupIds.includes(g.id) &&
                              ((g.isSystem && g.name.toLowerCase() === 'administrator') ||
                                (groupPermsById[g.id] || []).includes(key))
                          )
                          .map((g) => g.name)
                        const direct = userOverrides.some(
                          (o) => o.permissionKey === key && o.granted
                        )
                        const source = [
                          ...fromGroups.map((n) => `group ${n}`),
                          ...(direct ? ['granted directly'] : [])
                        ]
                        return (
                          <span
                            key={key}
                            title={
                              source.length ? `From ${source.join(', ')}` : 'From the admin role'
                            }
                            style={{
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontSize: '0.72rem',
                              background: direct ? 'transparent' : 'var(--accent-tint)',
                              color: 'var(--accent-primary)',
                              border: direct
                                ? '1px dashed var(--accent-primary)'
                                : '1px solid rgba(var(--accent-primary-rgb), 0.2)'
                            }}
                          >
                            {getPermLabel(key)}
                          </span>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
              {resolvedPerms.length > 0 && (
                <div
                  style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '8px' }}
                >
                  Hover a permission to see where it comes from; dashed = granted directly.
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {resetFor && (
        <ResetPasswordModal
          username={resetFor}
          onClose={() => setResetFor(null)}
          onDone={(generated) => {
            const name = resetFor
            setResetFor(null)
            if (generated) {
              setResettingUser(name)
              setTempPassword(generated)
            } else {
              showSuccess(`Password changed for ${name}`)
            }
          }}
        />
      )}

      {confirmation.show && (
        <ConfirmationModal
          title={confirmation.title}
          message={confirmation.message}
          isDangerous={confirmation.isDangerous}
          onConfirm={confirmation.onConfirm}
          onCancel={() => setConfirmation((prev) => ({ ...prev, show: false }))}
        />
      )}
    </div>
  )
}
