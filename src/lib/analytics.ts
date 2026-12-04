import { profitAndLoss } from '../../shared/domain';
import type { Row } from './data';

export const inRange = (from: string, to: string) => (r: Row) => r.date >= from && r.date <= to;

/** Profit and loss for a period from the raw records. */
export function pnlFor(d: { sales: Row[]; costs: Row[]; returns: Row[]; expenses: Row[]; payroll: Row[]; alterations: Row[] }, from: string, to: string) {
  const f = inRange(from, to);
  return profitAndLoss({
    sales: d.sales.filter(f) as any, saleCosts: d.costs.filter(f) as any, returns: d.returns.filter(f) as any, expenses: d.expenses.filter(f) as any,
    payrolls: d.payroll.filter((p) => ['approved', 'partial', 'paid'].includes(p.status) && p.approvedOn >= from && p.approvedOn <= to) as any,
    alterations: d.alterations.filter((a) => a.status === 'Delivered' && a.deliveredDate >= from && a.deliveredDate <= to) as any,
  });
}

export function group<T>(rows: T[], key: (r: T) => string, value: (r: T) => number) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + value(r));
  return [...m].map(([name, v]) => ({ name, value: Math.round(v * 100) / 100 }));
}
export const top = (data: { name: string; value: number }[], n = 8) => [...data].sort((a, b) => b.value - a.value).slice(0, n);

export interface SoldLine { id: string; variantId: string; name: string; color: string; size: string; designNumber: string; category: string; date: string; qty: number; revenue: number; cost: number }

/** Invoice lines net of returns, with cost and proportional revenue, for product-level reports. */
export function soldLines(sales: Row[], costs: Row[]): SoldLine[] {
  return sales.flatMap((s) => {
    const items = s.items as Record<string, any>[];
    const lineNet = items.reduce((t, i) => t + i.qty * i.unitPrice - i.discount, 0);
    const factor = lineNet ? (s.total - s.tax) / lineNet : 0;
    const unit = costs.find((c) => c.id === s.id)?.unitCosts ?? {};
    return items.map((i) => {
      const qty = i.qty - i.returnedQty;
      return {
        id: `${s.id}_${i.variantId}`, variantId: i.variantId, name: i.name, color: i.color, size: i.size, designNumber: i.designNumber, category: i.category, date: s.date, qty,
        revenue: ((i.qty * i.unitPrice - i.discount) / i.qty) * qty * factor, cost: (unit[i.variantId] ?? 0) * qty,
      };
    });
  });
}
