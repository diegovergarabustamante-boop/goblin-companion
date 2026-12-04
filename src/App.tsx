import { useEffect, useState, type JSX } from 'react'

import type { AppTab, UpdateStatusInfo } from '../shared/ipc'
import type { CompanionSettings, CompanionStatusSnapshot } from '../shared/settings'
import ActivityLog from './pages/ActivityLog'
import Backups from './pages/Backups'
import Dashboard from './pages/Dashboard'
import Settings from './pages/Settings'
import LoginScreen from './components/LoginScreen'
import StatusDot from './components/StatusDot'
import TitleBar from './components/TitleBar'

type TabId = AppTab

const TABS: Array<{ id: TabId; label: string; icon: string; disabled?: boolean }> = [
  { id: 'dashboard', label: 'Dashboard', icon: './images/goblin_assets/icon_home.png' },
  { id: 'activity-log', label: 'Activity Log', icon: './images/goblin_assets/icon_items.png' },
  { id: 'backups', label: 'Backups', icon: './images/goblin_assets/icon_inventory.png' },
  { id: 'settings', label: 'Settings', icon: './images/goblin_assets/icon_config.png' }
]

function App(): JSX.Element {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard')
  const [status, setStatus] = useState<CompanionStatusSnapshot | null>(null)
  const [settings, setSettings] = useState<CompanionSettings | null>(null)
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusInfo | null>(null)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [updateFeedback, setUpdateFeedback] = useState<string | null>(null)
  const [downloadProgress, setDownloadProgress] = useState<import('../shared/ipc').UpdateDownloadProgress | null>(null)
  const [loaded, setLoaded] = useState(false)

  const handleCheckUpdate = async (): Promise<void> => {
    setCheckingUpdate(true)
    setUpdateFeedback(null)
    try {
      const res = await window.goblin.checkForUpdates()
      setUpdateStatus(res)
      if (!res.hasUpdate && !res.error) {
        setUpdateFeedback('Latest version')
        setTimeout(() => setUpdateFeedback(null), 3000)
      } else if (res.error) {
        setUpdateFeedback('Check failed')
        setTimeout(() => setUpdateFeedback(null), 3500)
      }
    } finally {
      setCheckingUpdate(false)
    }
  }

  const handleStartDownload = async (): Promise<void> => {
    if (downloadProgress?.downloading) return
    const res = await window.goblin.startUpdateDownload()
    if (!res.ok && res.error) {
      // Fallback to opening release URL in browser if direct stream fails
      void window.goblin.openReleaseUrl(updateStatus?.downloadUrl || updateStatus?.releaseUrl || undefined)
    }
  }

  useEffect(() => {
    let cancelled = false
    void Promise.all([window.goblin.getStatus(), window.goblin.getSettings(), window.goblin.getUpdateStatus()]).then(
      ([snapshot, cfg, updateInfo]) => {
        if (cancelled) return
        setStatus(snapshot)
        setSettings(cfg)
        setUpdateStatus(updateInfo)
        setLoaded(true)
      }
    )

    const unsubStatus = window.goblin.onStatusChange((snap) => setStatus(snap))
    const unsubUpdate = window.goblin.onUpdateStatusChange((info) => setUpdateStatus(info))
    const unsubProgress = window.goblin.onUpdateProgress((prog) => setDownloadProgress(prog))

    return () => {
      cancelled = true
      unsubStatus()
      unsubUpdate()
      unsubProgress()
    }
  }, [])

  useEffect(() => window.goblin.onNavigate((tab) => setActiveTab(tab)), [])

  // Loading state
  if (!loaded || !settings) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100vh',
          background: 'var(--color-bg) url("images/bg/trade_princes_vault.png") no-repeat center center fixed',
          backgroundSize: 'cover',
          color: '#fbbf24',
          fontFamily: 'var(--font-header)',
          gap: '16px'
        }}
      >
        <img
          src="./images/goblin_assets/coin_badge_1.png"
          alt="Goblin"
          style={{ width: 64, height: 64, filter: 'drop-shadow(0 0 12px rgba(251, 191, 36, 0.7))' }}
        />
        <div style={{ fontSize: '1.2em', fontWeight: 700, textShadow: '0 2px 8px rgba(0,0,0,0.8)' }}>
          Loading Goblin Companion…
        </div>
      </div>
    )
  }

  // Not logged in — show login screen
  if (!settings.companionToken) {
    return (
      <LoginScreen
        initialSettings={settings}
        onLoginSuccess={(updatedSettings) => {
          setSettings(updatedSettings)
          setActiveTab('dashboard')
        }}
      />
    )
  }

  return (
    <div className="app-shell">
      <TitleBar status={status} />
      <nav className="tab-bar" aria-label="Sections">
        <div className="tab-bar__tabs">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`tab-button${activeTab === tab.id ? ' is-active' : ''}`}
              disabled={tab.disabled}
              onClick={() => setActiveTab(tab.id)}
            >
              <img src={tab.icon} alt="" className="tab-button__icon" />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="tab-bar__right">
          {updateStatus?.hasUpdate ? (
            <button
              type="button"
              className="update-available-badge"
              disabled={Boolean(downloadProgress?.downloading)}
              title={downloadProgress?.downloading ? downloadProgress.statusText : `Click to download & launch v${updateStatus.latestVersion} installer`}
              onClick={() => void handleStartDownload()}
            >
              <span className="pulse-dot" />
              <span>
                {downloadProgress?.downloading
                  ? `Downloading v${updateStatus.latestVersion} (${downloadProgress.percent}%)`
                  : downloadProgress?.percent === 100
                    ? 'Launching Installer…'
                    : `Update Available (v${updateStatus.latestVersion})`}
              </span>
            </button>
          ) : (
            <>
              <span className="app-version-pill" title={`Goblin Companion v${updateStatus?.currentVersion ?? '0.1.0'}`}>
                v{updateStatus?.currentVersion ?? '0.1.0'}
              </span>
              <button
                type="button"
                className="check-update-btn"
                disabled={checkingUpdate || updateStatus?.checking}
                onClick={() => void handleCheckUpdate()}
                title="Check for software updates"
              >
                <img src="./images/goblin_assets/search.png" alt="" style={{ width: 12, height: 12 }} />
                <span>{checkingUpdate || updateStatus?.checking ? 'Checking…' : updateFeedback ? updateFeedback : 'Check for updates'}</span>
              </button>
            </>
          )}
        </div>
      </nav>

      <main className="tab-content">
        {activeTab === 'dashboard' && <Dashboard status={status} onNavigate={setActiveTab} />}
        {activeTab === 'activity-log' && <ActivityLog />}
        {activeTab === 'backups' && <Backups />}
        {activeTab === 'settings' && <Settings onLogout={() => setSettings((s) => s ? { ...s, companionToken: '', username: '' } : s)} />}
      </main>
      <footer className="status-bar">
        <StatusDot status={status?.trayStatus ?? 'gray'} />
        <span>{status?.autoSyncEnabled ? 'Auto-sync active' : 'Auto-sync disabled'}</span>
        <span style={{ marginLeft: 'auto', color: '#94a3b8', fontSize: '0.78em', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <img src="./images/goblin_assets/user.png" alt="User" style={{ width: 14, height: 14, objectFit: 'contain' }} />
          <span>{settings.username}</span>
        </span>
      </footer>
    </div>
  )
}

export default App
