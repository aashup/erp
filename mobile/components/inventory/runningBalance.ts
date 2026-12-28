import { apiDateToLocalDate } from '@/lib/utils';
import { movementDate, type Movement } from './movements';

const round = (n: number) => Number(n.toFixed(3));

/** Stock before the period, movements in it with the balance after each, and totals. Dates are local YYYY-MM-DD. */
export function runningBalance(movements: Movement[], { from = '', to = '', godownId = '' }: { from?: string; to?: string; godownId?: string } = {}) {
  const sorted = movements.filter((m) => !godownId || m.godown_id === godownId)
    .sort((a, b) => movementDate(a).localeCompare(movementDate(b)) || a.created_at.localeCompare(b.created_at));
  const rows: { movement: Movement; balance: number }[] = [];
  let opening = 0, balance = 0, totalIn = 0, totalOut = 0;
  for (const movement of sorted) {
    const day = apiDateToLocalDate(movementDate(movement));
    if (to && day > to) continue;
    const quantity = Number(movement.quantity);
    balance = round(balance + quantity);
    if (from && day < from) { opening = balance; continue; }
    if (quantity > 0) totalIn = round(totalIn + quantity); else totalOut = round(totalOut - quantity);
    rows.push({ movement, balance });
  }
  return { opening, rows, totalIn, totalOut, closing: balance };
}
