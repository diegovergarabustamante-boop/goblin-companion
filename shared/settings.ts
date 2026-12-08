/**
 * Forma de la configuración persistida (electron-store).
 * Mantenida en `shared/` porque la necesitan tanto el proceso principal
 * (electron/main/settings.ts) como el renderer (src/pages/Settings.tsx)
 * a través del preload.
 */
import type { ForeverAuctionHouse } from './forever'

export interface CompanionSettings {
  djangoUrl: string
  companionToken: string
  username: string
  autoSyncEnabled: boolean
  backupCount: number
  wowSavedVariablesPath: string
  /** Carpeta Interface\AddOns. Vacío = se deriva de wowSavedVariablesPath. */
  wowAddonsPath: string
  /** Escribir la buy list por reino al addon in-game (GoblinCompanion_Data). */
  addonSyncEnabled: boolean
  /** Carpeta SavedVariables de WoW Forever (…\_forever_\WTF\Account\<cuenta>\SavedVariables). Solo para el tab P&L de Forever. */
  foreverSavedVariablesPath: string
  /** Casa de subastas donde vendes en Forever: define el corte y el depósito del P&L. */
  foreverAuctionHouse: ForeverAuctionHouse
  /** Primer día de la semana para el profit semanal (0 = domingo … 6 = sábado). */
  weekStartDay: number
  /** Hora (0-23) a la que empieza el "día" para el profit por periodo. */
  dayStartHour: number
  /** Día del mes (1-28) en que empieza el "mes" para el profit por periodo. */
  monthStartDay: number
  localServerPort: number
  firstRunCompleted: boolean
  notificationsEnabled: boolean
  notifyOnSync: boolean
  notifyOnWrite: boolean
  notifyOnError: boolean
  startWithWindows: boolean
}

export const DEFAULT_SETTINGS: CompanionSettings = {
  djangoUrl: 'http://127.0.0.1:8000',
  companionToken: '',
  username: '',
  autoSyncEnabled: false,
  backupCount: 3,
  wowSavedVariablesPath: '',
  wowAddonsPath: '',
  addonSyncEnabled: true,
  foreverSavedVariablesPath: '',
  foreverAuctionHouse: 'alliance',
  weekStartDay: 1,
  dayStartHour: 0,
  monthStartDay: 1,
  localServerPort: 8765,
  firstRunCompleted: false,
  notificationsEnabled: true,
  notifyOnSync: true,
  notifyOnWrite: true,
  notifyOnError: true,
  startWithWindows: false
}

/** Estados de color del tray, ver plan sección 8. */
export type TrayStatus = 'green' | 'yellow' | 'gray' | 'red'

export interface CompanionStatusSnapshot {
  trayStatus: TrayStatus
  autoSyncEnabled: boolean
  djangoReachable: boolean | null
  lastSyncAt: string | null
  lastInventorySyncAt: string | null
  lastAccountingSyncAt: string | null
  queueLength: number
  syncing: boolean
  syncStep?: string | null
  lastTsmWrite?: {
    at: string
    writeId: number
    status: 'processing' | 'done' | 'failed'
    detail: string
    stats?: Record<string, number>
    error?: string
  } | null
}

/** Estado del sync de la buy list hacia el addon in-game. */
export interface AddonSyncStatus {
  enabled: boolean
  addonsPath: string | null
  /** El addon principal (repo aparte) existe en AddOns/GoblinCompanion */
  mainAddonInstalled: boolean
  lastWriteAt: string | null
  lastCheckAt: string | null
  hash: string | null
  generatedAt: string | null
  realms: number
  items: number
  lastError: string | null
}

/** Resultado de golpear `GET /api/companion/ping/` (botón "Probar conexión"). */
export interface DjangoPingResult {
  ok: boolean
  serverTime?: string
  user?: string | null
  /** Idioma de los nombres de items elegido en la web (Config), p. ej. "es_MX". */
  itemLocale?: string
  error?: string
}

export type ActivityLevel = 'info' | 'success' | 'warn' | 'error'

export interface ActivityEvent {
  id: string
  at: string
  level: ActivityLevel
  message: string
  detail?: string
}
