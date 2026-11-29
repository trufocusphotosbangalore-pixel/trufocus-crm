import type { PostProductionItem } from '@/types/postProduction'
import { getLocalWorkOrders } from '@/services/supabase/workOrders'
import { getTodayISODate, getWorkOrderComputedStatus } from '@/utils/workOrderStatusEngine'

const DONE_STATUSES = new Set(['completed', 'delivered', 'done'])
const CLOSED_WORK_ORDER_STATUSES = new Set(['completed', 'delivered', 'cancelled', 'deleted', 'archived'])

/** Local-time YYYY-MM-DD for today + offsetDays (never UTC, which is a day behind in IST before 05:30). */
export function getLocalISODate(offsetDays = 0): string {
  if (offsetDays === 0) return getTodayISODate()
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${day}`
}

/** Ids and numbers of work orders that are completed, delivered, cancelled or archived. */
export function getClosedWorkOrderKeys(): Set<string> {
  const keys = new Set<string>()
  try {
    getLocalWorkOrders().forEach((wo) => {
      if (CLOSED_WORK_ORDER_STATUSES.has(String(getWorkOrderComputedStatus(wo)))) {
        if (wo.id) keys.add(wo.id)
        if (wo.work_order_number) keys.add(wo.work_order_number)
      }
    })
  } catch {
    // Missing/corrupt local data: treat no work order as closed.
  }
  return keys
}

export function isDeliverableDone(item: Pick<PostProductionItem, 'status'>): boolean {
  return DONE_STATUSES.has(String(item.status))
}

/** True when the task's parent work order is already completed/cancelled. */
export function belongsToClosedWorkOrder(
  item: Pick<PostProductionItem, 'work_order_id' | 'work_order_number'>,
  closedKeys: Set<string>
): boolean {
  return closedKeys.has(item.work_order_id) || closedKeys.has(item.work_order_number)
}

/** A task still needs attention: not done itself and its work order is not closed. */
export function isDeliverableOpen(item: PostProductionItem, closedKeys: Set<string>): boolean {
  return !isDeliverableDone(item) && !belongsToClosedWorkOrder(item, closedKeys)
}

export function isDeliverableOverdue(item: PostProductionItem, closedKeys: Set<string>, todayStr = getLocalISODate()): boolean {
  return Boolean(item.due_date) && item.due_date! < todayStr && isDeliverableOpen(item, closedKeys)
}
