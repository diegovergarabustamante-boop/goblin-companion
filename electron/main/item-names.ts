import type { CompanionSettings } from '../../shared/settings'

/**
 * Nombres de items en el idioma que el usuario eligió en la web (Config > Item name language).
 * El servidor es la única fuente: la companion solo lo pregunta y lo recuerda.
 * Sin dependencias de Electron para poder probarlo con `npm run test:item-names`.
 */

type NamesSettings = Pick<CompanionSettings, 'djangoUrl' | 'companionToken'>

/** Last language the server reported ("en_US" until the first ping/names answer). */
let serverItemLocale = 'en_US'
const localizedNames = new Map<string, string>() // "es_MX:2589" -> "Paño de lino" ('' = no translation)
const pendingNames = new Map<number, Array<(name: string) => void>>()
let namesTimer: NodeJS.Timeout | null = null

export function getItemLocale(): string {
  return serverItemLocale
}

/** Records the server's language; names cached for another language stay valid under their own key. */
export function setItemLocale(locale: string): void {
  if (locale) serverItemLocale = locale
}

async function flushNames(settings: NamesSettings): Promise<void> {
  namesTimer = null
  const batch = [...pendingNames.entries()]
  pendingNames.clear()
  const ids = batch.map(([id]) => id)
  let names: Record<string, string> = {}
  let locale = serverItemLocale
  try {
    const url = new URL('/api/companion/item-names/', settings.djangoUrl)
    url.searchParams.set('ids', ids.join(','))
    const response = await fetch(url.toString(), { headers: { 'X-Companion-Token': settings.companionToken, 'Content-Type': 'application/json' } })
    const body = (await response.json().catch(() => null)) as { success?: boolean; locale?: string; names?: Record<string, string> } | null
    if (response.ok && body?.success) {
      names = body.names ?? {}
      if (body.locale) {
        locale = body.locale
        setItemLocale(body.locale)
      }
      for (const id of ids) localizedNames.set(`${locale}:${id}`, names[String(id)] ?? '')
    }
  } catch {
    // Servidor inaccesible: se queda el nombre que ya había (sin cachear el fallo)
  }
  for (const [id, waiters] of batch) {
    const name = names[String(id)] ?? ''
    waiters.forEach((resolve) => resolve(name))
  }
}

/**
 * Nombre del item en el idioma del usuario ('' si el servidor no tiene traducción o no responde).
 * Las peticiones de unos milisegundos se agrupan en una sola llamada al servidor.
 */
export function fetchLocalizedItemName(
  settings: NamesSettings,
  blizzardId: number
): Promise<string> {
  const cached = localizedNames.get(`${serverItemLocale}:${blizzardId}`)
  if (cached !== undefined) return Promise.resolve(cached)
  return new Promise((resolve) => {
    const waiters = pendingNames.get(blizzardId) ?? []
    waiters.push(resolve)
    pendingNames.set(blizzardId, waiters)
    if (!namesTimer) namesTimer = setTimeout(() => void flushNames(settings), 60)
  })
}

/** Copia de `base` con el nombre en el idioma del usuario (o `base` tal cual si no hay traducción). */
export async function withLocalizedName<T extends { name: string }>(
  base: T,
  blizzardId: number,
  settings?: NamesSettings
): Promise<T> {
  if (!settings || !settings.companionToken) return base
  const localized = await fetchLocalizedItemName(settings, blizzardId)
  return localized ? { ...base, name: localized } : base
}
