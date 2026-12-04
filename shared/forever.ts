/**
 * Tipos del tab P&L de WoW Forever (compartidos entre main, preload y renderer).
 *
 * Convención de montos (todo en cobre):
 * - `buyPriceCopper`, `sellPriceCopper`, `netReceivedPerUnitCopper`: por unidad.
 * - `ahCutCopper`, `depositLostCopper`, `netProfitCopper`: total de la fila.
 */
export interface ForeverSaleDto {
  id: string
  itemId: string
  blizzardId?: number
  itemName: string
  realm: string
  buyer: string
  quantity: number
  buyTimeTs?: number
  sellTimeTs: number
  /** Posteos promedio por venta (fallidos + vendidos) / vendidos. */
  postsBeforeSale: number
  /** Costo de compra por unidad (0 si no hay compra previa registrada). */
  buyPriceCopper: number
  /** Precio bruto por unidad (lo que pagó el comprador, antes del corte de AH). */
  sellPriceCopper: number
  /** Lo que realmente recibiste por unidad (lo que guarda TSM). */
  netReceivedPerUnitCopper: number
  /** Corte de AH total de la fila. */
  ahCutCopper: number
  /** Depósito perdido (estimado) por posteos vencidos/cancelados atribuidos a esta venta. */
  depositLostCopper: number
  /** (recibido − costo) × cantidad − depósito perdido. */
  netProfitCopper: number
}

export interface ForeverPnlResponse {
  ok: boolean
  error?: string
  sales?: ForeverSaleDto[]
  /** Ventas por subasta totales en el historial (puede ser mayor que `sales.length`). */
  totalSales?: number
  realms?: string[]
  sourcePath?: string
  fileModifiedAt?: string
  grossRevenueCopper?: number
  ahCutCopper?: number
  depositLostCopper?: number
  /** Depósito estimado perdido en items que nunca se vendieron (no aparece en ninguna fila). */
  unsoldDepositLostCopper?: number
  costCopper?: number
  netProfitCopper?: number
  /** Items con posteos fallidos para los que no se pudo obtener precio de vendor (depósito = 0). */
  missingVendorPrices?: number
  /** Lo que se asumió porque TSM no lo registra. */
  assumptions?: {
    /** TSM no guarda en qué casa de subastas se vendió. */
    ahType: 'faction' | 'neutral'
    ahCutPct: number
    /** Duración (h) usada para items sin operación de Auctioning (posteo manual). */
    defaultPostHours: number
  }
}
