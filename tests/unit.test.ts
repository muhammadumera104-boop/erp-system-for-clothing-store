import { describe, expect, it } from 'vitest';
import { can, computePayroll, invoiceTotals, lateMinutes, lateProposal, pkDate, profitAndLoss, range } from '../shared/domain';

describe('business rules', () => {
  it('late minutes are counted beyond the grace period', () => {
    expect(lateMinutes('09:25', '09:00', 10)).toBe(15);
    expect(lateMinutes('09:10', '09:00', 10)).toBe(0);
    expect(lateProposal(15, { latePolicy: 'perMinute', latePerMinute: 5, lateFixedAmount: 0 })).toBe(75);
    expect(lateProposal(15, { latePolicy: 'manual', latePerMinute: 5, lateFixedAmount: 100 })).toBe(0);
  });
  it('invoice totals apply discount before tax', () => {
    expect(invoiceTotals([{ qty: 2, unitPrice: 1000, discount: 100 }], 100, 10)).toEqual({ gross: 2000, discount: 200, tax: 180, total: 1980 });
  });
  it('payroll recovers advances without going negative', () => {
    const base = { salaryType: 'monthly' as const, salary: 30000, daysPresent: 0, bonus: 1000, overtime: 500, lateDeduction: 200, absenceDeduction: 0, otherDeduction: 0, installment: 5000 };
    expect(computePayroll({ ...base, advanceOutstanding: 8000 })).toEqual({ basic: 30000, advanceRecovery: 5000, net: 26300 });
    expect(computePayroll({ ...base, installment: 0, advanceOutstanding: 99999 }).net).toBe(0);
    expect(computePayroll({ ...base, salaryType: 'daily', salary: 1000, daysPresent: 6, advanceOutstanding: 0 }).basic).toBe(6000);
  });
  it('profit and loss: purchases are not expenses, reversed expenses are ignored', () => {
    const p = profitAndLoss({ sales: [{ gross: 5000, discount: 500, total: 4500, tax: 0 }], saleCosts: [{ cost: 2500 }], returns: [{ value: 900, restockedCost: 500 }], expenses: [{ amount: 300 }, { amount: 999, status: 'reversed' }], payrolls: [], alterations: [{ charges: 200 }] });
    expect(p).toMatchObject({ netSales: 3600, cogs: 2000, grossProfit: 1600, operatingExpenses: 300, netProfit: 1500 });
  });
  it('uses Pakistan time and calendar ranges', () => {
    expect(pkDate(new Date('2026-12-04T20:00:00Z'))).toBe('2026-12-05');
    expect(range('week', '2026-12-05')).toEqual(['2026-11-30', '2026-12-05']);
    expect(range('year', '2026-12-05')[0]).toBe('2026-01-01');
  });
  it('role permissions', () => {
    expect(can('cashier', 'createSale')).toBe(true);
    expect(can('cashier', 'approvePayroll')).toBe(false);
    expect(can('customer', 'createSale')).toBe(false);
  });
});
