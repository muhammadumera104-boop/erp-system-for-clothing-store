// Alterations, expenses, accounting, employees, attendance, leave and payroll.
import { z } from 'zod';
import { db, fail, newId, now, type Doc, type Unit } from '../core';
import * as s from '../schemas';
import { addDays, computePayroll, lateMinutes, lateProposal, minutesOf, money, pkDate, pkTime, sum, weekday } from '../../../shared/domain';

type Handler = { schema: z.ZodTypeAny; handle: (u: Unit, data: any) => Promise<unknown> };
const h = <S extends z.ZodTypeAny>(schema: S, handle: (u: Unit, data: z.infer<S>) => Promise<unknown>): Handler => ({ schema, handle });

const distanceM = (a: number, b: number, c: number, d: number) => {
  const r = Math.PI / 180;
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return Math.round(12742000 * Math.asin(Math.sqrt(x)));
};

async function ownEmployee(u: Unit, employeeId?: string) {
  const empId = employeeId || u.actor.empId || fail('Your account is not linked to an employee profile');
  const emp = await u.need(`employees/${empId}`, 'Employee');
  if (emp.status !== 'active') fail('Employee is not active');
  return emp;
}

/** Self check-in/out. Admins and managers may do it for others (shop device). */
async function clock(u: Unit, d: { employeeId?: string; location?: { lat: number; lng: number } }, kind: 'in' | 'out') {
  const st = await u.settings();
  const forOther = !!d.employeeId && d.employeeId !== u.actor.empId;
  if (forOther && !['admin', 'manager'].includes(u.actor.role)) fail('You can only mark your own attendance', 'permission-denied');
  if (!forOther && st.attendanceMode === 'shop' && !['admin', 'manager'].includes(u.actor.role)) fail('Attendance is recorded on the shop device only', 'permission-denied');
  if (forOther && st.attendanceMode === 'self') fail('Employees mark their own attendance');
  const emp = await ownEmployee(u, d.employeeId);
  let geo: Doc = {};
  if (!forOther && st.geofence.enabled) {
    if (!d.location) fail('Location permission is required to mark attendance');
    const m = distanceM(d.location!.lat, d.location!.lng, st.geofence.lat, st.geofence.lng);
    if (m > st.geofence.radiusM) fail(`You are ${m} m away from the shop`);
    geo = { [`${kind}Verified`]: true, [`${kind}DistanceM`]: m }; // coordinates are not stored
  }
  const date = pkDate(), time = pkTime();
  const key = `attendance/${emp.id}_${date}`;
  const cur = await u.get(key);
  if (kind === 'in') {
    if (cur?.checkIn) fail('Already checked in today');
    const workday = st.workingDays.includes(weekday(date));
    const late = workday ? lateMinutes(time, emp.shiftStart || st.officeStart, st.graceMinutes) : 0;
    const proposed = lateProposal(late, st);
    u.set(key, {
      ...cur, employeeId: emp.id, employeeUid: emp.uid ?? '', employeeName: emp.name, date, checkIn: time, checkOut: '',
      status: late > 0 ? 'late' : 'present', lateMinutes: late, earlyMinutes: 0,
      deductionStatus: late > 0 ? 'pending' : 'none', proposedDeduction: proposed, approvedDeduction: 0, corrections: cur?.corrections ?? [], createdAt: now(), ...geo,
    });
    if (late > 0) u.notify('late', 'Late arrival', `${emp.name} arrived ${late} min after the grace period`, ['admin', 'manager'], '/app/attendance');
    return { time, lateMinutes: late };
  }
  if (!cur?.checkIn) fail('Check in first');
  if (cur!.checkOut) fail('Already checked out today');
  const early = Math.max(0, minutesOf(emp.shiftEnd || st.officeEnd) - minutesOf(time));
  u.set(key, { ...cur, checkOut: time, earlyMinutes: early, hours: money(Math.max(0, minutesOf(time) - minutesOf(cur!.checkIn)) / 60), ...geo });
  return { time, earlyMinutes: early };
}

const clockSchema = z.object({ employeeId: s.id.optional(), location: z.object({ lat: z.number(), lng: z.number() }).optional() });

export const ops: Record<string, Handler> = {
  saveAlteration: h(z.object({
    id: s.id.optional(), customerId: z.string().max(128).default(''), customerName: s.req, phone: s.req, invoiceNo: s.text, designNumber: s.text,
    productDetails: s.text, alterationType: s.req, measurements: s.text, instructions: s.text, workerId: z.string().max(128).default(''),
    charges: s.amount, receivedDate: s.date, expectedDate: s.date,
  }), async (u, d) => {
    const { id, ...info } = d;
    const worker = info.workerId ? await u.need(`employees/${info.workerId}`, 'Worker') : null;
    const customer = info.customerId ? await u.need(`customers/${info.customerId}`, 'Customer') : null;
    const assign = { workerName: worker?.name ?? '', assignedUid: worker?.uid ?? '', customerUid: customer?.uid ?? '' };
    if (!id) {
      const alterationNo = await u.nextNo('alteration', 'ALT');
      const altId = u.create('alterations', { ...info, ...assign, alterationNo, date: info.receivedDate, status: 'Received', paid: 0, deliveredDate: '', history: [{ status: 'Received', at: now(), by: u.actor.name }] });
      if (customer && info.charges > 0) await u.ledger('customer', info.customerId, info.charges, 0, `Alteration ${alterationNo}`, altId);
      u.audit('saveAlteration', altId, { alterationNo });
      return { id: altId, alterationNo };
    }
    const old = await u.need(`alterations/${id}`, 'Alteration');
    if (old.status === 'Cancelled' || old.status === 'Delivered') fail(`A ${old.status.toLowerCase()} alteration cannot be edited`);
    if (info.customerId !== old.customerId) fail('Customer cannot be changed; cancel and create a new job');
    if (info.charges < old.paid) fail('Charges cannot be less than the amount already paid');
    const diff = money(info.charges - old.charges);
    if (customer && diff) await u.ledger('customer', info.customerId, Math.max(0, diff), Math.max(0, -diff), `Charges revised ${old.alterationNo}`, id);
    await u.update(`alterations/${id}`, { ...info, ...assign });
    u.audit('saveAlteration', id, { charges: [old.charges, info.charges] });
    return { id };
  }),
  setAlterationStatus: h(z.object({ id: s.id, status: s.status }), async (u, d) => {
    const a = await u.need(`alterations/${d.id}`, 'Alteration');
    if (u.actor.role === 'tailor') {
      if (a.assignedUid !== u.actor.uid) fail('This job is not assigned to you', 'permission-denied');
      if (!['Pending', 'In Progress', 'Completed'].includes(d.status)) fail('Tailors can set Pending, In Progress or Completed only', 'permission-denied');
    }
    if (a.status === 'Cancelled' || a.status === 'Delivered') fail(`This job is already ${a.status.toLowerCase()}`);
    if (d.status === 'Delivered' && !a.customerId && a.paid < a.charges) fail('Collect full payment from a walk-in customer before delivery');
    if (d.status === 'Cancelled') {
      if (a.paid > 0) fail('Payment was already collected. Record a refund before cancelling.');
      if (a.customerId && a.charges > 0) await u.ledger('customer', a.customerId, 0, a.charges, `Cancelled ${a.alterationNo}`, d.id);
    }
    await u.update(`alterations/${d.id}`, {
      status: d.status, history: [...a.history, { status: d.status, at: now(), by: u.actor.name }],
      ...(d.status === 'Delivered' ? { deliveredDate: pkDate() } : {}), ...(d.status === 'Completed' ? { completedDate: pkDate() } : {}),
    });
    if (d.status === 'Completed' || d.status === 'Ready for Pickup') u.notify('alteration_done', `Alteration ${d.status}`, `${a.alterationNo} for ${a.customerName} (${a.phone})`, ['admin', 'manager', 'cashier', 'salesperson'], '/app/alterations');
    u.audit('setAlterationStatus', d.id, { from: a.status, to: d.status });
  }),
  alterationPayment: h(z.object({ id: s.id, amount: s.positive, method: s.method }), async (u, d) => {
    const a = await u.need(`alterations/${d.id}`, 'Alteration');
    if (a.status === 'Cancelled') fail('Job is cancelled');
    if (d.amount > a.charges - a.paid + 0.001) fail(`Only Rs ${money(a.charges - a.paid)} is due`);
    await u.update(`alterations/${d.id}`, { paid: money(a.paid + d.amount) });
    u.create('payments', { date: pkDate(), direction: 'in', amount: d.amount, method: d.method, reference: '', sourceType: 'alteration', sourceId: d.id, sourceNo: a.alterationNo, customerId: a.customerId, customerUid: a.customerUid ?? '' });
    await u.moveMoney({ amount: d.amount, method: d.method, type: 'alteration', description: `Alteration ${a.alterationNo}`, refType: 'alteration', refId: d.id });
    if (a.customerId) await u.ledger('customer', a.customerId, 0, d.amount, `Payment for ${a.alterationNo}`, d.id);
  }),

  addExpense: h(z.object({ name: s.req, category: s.req, amount: s.positive, date: s.date, method: s.method, paidTo: s.text, description: s.text, receiptUrl: z.string().max(2000).default('') }), async (u, d) => {
    if (d.date > pkDate()) fail('Expense date cannot be in the future', 'invalid-argument');
    const expenseId = newId();
    const expenseNo = await u.nextNo('expense', 'EXP');
    const txId = await u.moveMoney({ amount: -d.amount, method: d.method, type: 'expense', description: `${expenseNo} ${d.name}`, refType: 'expense', refId: expenseId });
    u.create('expenses', { ...d, expenseNo, status: 'posted', transactionId: txId }, expenseId);
    u.audit('addExpense', expenseId, { amount: d.amount });
    return { id: expenseId };
  }),
  reverseExpense: h(z.object({ id: s.id, reason: s.req }), async (u, d) => {
    const e = await u.need(`expenses/${d.id}`, 'Expense');
    if (e.status === 'reversed') fail('Already reversed');
    await u.moveMoney({ amount: e.amount, method: e.method, type: 'reversal', description: `Reversal of ${e.expenseNo}: ${d.reason}`, refType: 'expense', refId: d.id, reversalOf: e.transactionId });
    await u.update(`financial_transactions/${e.transactionId}`, { reversed: true });
    await u.update(`expenses/${d.id}`, { status: 'reversed', reversalReason: d.reason });
    u.audit('reverseExpense', d.id, { reason: d.reason });
  }),

  cashMovement: h(z.object({ type: z.enum(['opening_balance', 'owner_investment', 'owner_withdrawal', 'loan_received', 'loan_repaid', 'other_income']), accountId: s.id, amount: s.positive, description: s.req }), async (u, d) => {
    const out = d.type === 'owner_withdrawal' || d.type === 'loan_repaid';
    if (d.type === 'loan_received' || d.type === 'loan_repaid') {
      const cur = (await u.get('balances/liabilities'))?.amount ?? 0;
      const next = money(cur + (d.type === 'loan_received' ? d.amount : -d.amount));
      if (next < 0) fail(`Outstanding liability is only Rs ${cur}`);
      u.set('balances/liabilities', { amount: next });
    }
    if (d.type === 'owner_investment' || d.type === 'owner_withdrawal' || d.type === 'opening_balance') {
      const cur = (await u.get('balances/capital'))?.amount ?? 0;
      u.set('balances/capital', { amount: money(cur + (out ? -d.amount : d.amount)) });
    }
    await u.moveMoney({ amount: out ? -d.amount : d.amount, accountId: d.accountId, type: d.type, description: d.description, refType: 'manual' });
    u.audit('cashMovement', d.accountId, d);
  }),
  transfer: h(z.object({ from: s.id, to: s.id, amount: s.positive, description: s.text }), async (u, d) => {
    if (d.from === d.to) fail('Choose two different accounts', 'invalid-argument');
    const from = await u.need(`accounts/${d.from}`, 'Account');
    if (from.balance < d.amount) fail(`${from.name} only has Rs ${from.balance}`);
    const refId = newId();
    await u.moveMoney({ amount: -d.amount, accountId: d.from, type: 'transfer', description: d.description || 'Transfer out', refType: 'transfer', refId });
    await u.moveMoney({ amount: d.amount, accountId: d.to, type: 'transfer', description: d.description || 'Transfer in', refType: 'transfer', refId });
    u.audit('transfer', refId, d);
  }),
  reverseTransaction: h(z.object({ id: s.id, reason: s.req }), async (u, d) => {
    const t = await u.need(`financial_transactions/${d.id}`, 'Transaction');
    if (t.refType !== 'manual' && t.refType !== 'transfer') fail('This entry belongs to a document. Reverse it from that module (return, expense, etc.).');
    if (t.reversed || t.reversalOf) fail('Already reversed');
    const group = t.refType === 'transfer' ? await u.query(db().collection('financial_transactions').where('refId', '==', t.refId)) : [t];
    for (const row of group.filter((r) => !r.reversed && !r.reversalOf)) {
      await u.moveMoney({ amount: -row.amount, accountId: row.accountId, type: 'reversal', description: `Reversal: ${d.reason}`, refType: row.refType, refId: row.refId, reversalOf: row.id });
      await u.update(`financial_transactions/${row.id}`, { reversed: true });
      const bucket = row.type.startsWith('loan') ? 'liabilities' : row.type.startsWith('owner') || row.type === 'opening_balance' ? 'capital' : '';
      if (bucket) {
        const cur = (await u.get(`balances/${bucket}`))?.amount ?? 0;
        u.set(`balances/${bucket}`, { amount: money(cur - row.amount) });
      }
    }
    u.audit('reverseTransaction', d.id, { reason: d.reason });
  }),
  closeCash: h(z.object({ counted: s.amount, note: s.text }), async (u, d) => {
    const account = await u.need('accounts/cash');
    const date = pkDate();
    const today = await u.query(db().collection('financial_transactions').where('date', '==', date));
    const cash = today.filter((t) => t.accountId === 'cash');
    const received = sum(cash.filter((t) => t.amount > 0), (t) => t.amount);
    const paidOut = sum(cash.filter((t) => t.amount < 0), (t) => -t.amount);
    const difference = money(d.counted - account.balance);
    if (difference !== 0 && !d.note) fail('Explain the difference between counted and expected cash', 'invalid-argument');
    u.create('cash_closings', { date, opening: money(account.balance - received + paidOut), received, paidOut, expected: account.balance, counted: d.counted, difference, note: d.note });
    u.audit('closeCash', date, { difference });
    return { expected: account.balance, difference };
  }),

  saveEmployee: h(z.object({
    id: s.id.optional(), name: s.req, phone: s.req, email: z.union([s.email, z.literal('')]).default(''), address: s.text, jobTitle: s.req, joiningDate: s.date,
    salary: s.amount, salaryType: z.enum(['monthly', 'weekly', 'daily']), shiftStart: z.union([s.time, z.literal('')]).default(''), shiftEnd: z.union([s.time, z.literal('')]).default(''),
    status: z.enum(['active', 'inactive']).default('active'), emergencyContact: s.text, advanceInstallment: s.amount.default(0),
  }), async (u, d) => {
    const { id, salary, salaryType, advanceInstallment, ...info } = d;
    const empId = id || newId();
    const old = id ? await u.need(`employees/${id}`, 'Employee') : null;
    const comp = await u.get(`compensation/${empId}`);
    u.set(`employees/${empId}`, { ...(old ?? { createdAt: now(), uid: '', role: '', code: await u.nextNo('employee', 'EMP') }), ...info, updatedAt: now() });
    u.set(`compensation/${empId}`, { employeeUid: old?.uid ?? '', salary, salaryType, advanceInstallment, advanceOutstanding: comp?.advanceOutstanding ?? 0 });
    u.audit('saveEmployee', empId, { salary: [comp?.salary ?? null, salary] });
    return { id: empId };
  }),
  checkIn: h(clockSchema, (u, d) => clock(u, d, 'in')),
  checkOut: h(clockSchema, (u, d) => clock(u, d, 'out')),
  markAttendance: h(z.object({ employeeId: s.id, date: s.date, status: z.enum(['present', 'late', 'absent', 'leave', 'holiday']), checkIn: z.union([s.time, z.literal('')]).default(''), checkOut: z.union([s.time, z.literal('')]).default(''), reason: s.req }), async (u, d) => {
    if (d.date > pkDate()) fail('Cannot mark a future date', 'invalid-argument');
    const emp = await u.need(`employees/${d.employeeId}`, 'Employee');
    if (emp.uid === u.actor.uid && u.actor.role !== 'admin') fail('You cannot correct your own attendance', 'permission-denied');
    const st = await u.settings();
    const key = `attendance/${d.employeeId}_${d.date}`;
    const cur = await u.get(key);
    if (cur?.payrollId) fail('This day is already included in an approved payroll');
    const worked = d.status === 'present' || d.status === 'late';
    const late = worked && d.checkIn ? lateMinutes(d.checkIn, emp.shiftStart || st.officeStart, st.graceMinutes) : 0;
    const status = worked && late > 0 ? 'late' : d.status;
    const proposed = status === 'absent' ? st.absenceDeductionPerDay : lateProposal(late, st);
    const { corrections = [], ...before } = cur ?? {};
    u.set(key, {
      employeeId: emp.id, employeeUid: emp.uid ?? '', employeeName: emp.name, date: d.date, checkIn: worked ? d.checkIn : '', checkOut: worked ? d.checkOut : '',
      status, lateMinutes: late, earlyMinutes: worked && d.checkOut ? Math.max(0, minutesOf(emp.shiftEnd || st.officeEnd) - minutesOf(d.checkOut)) : 0,
      deductionStatus: status === 'late' || status === 'absent' ? 'pending' : 'none', proposedDeduction: proposed, approvedDeduction: 0, createdAt: cur?.createdAt ?? now(),
      corrections: [...corrections, { at: now(), by: u.actor.name, reason: d.reason, before: { status: before.status ?? null, checkIn: before.checkIn ?? null, checkOut: before.checkOut ?? null, approvedDeduction: before.approvedDeduction ?? null } }],
    });
    u.audit('markAttendance', key, { status, reason: d.reason });
  }),
  decideDeduction: h(z.object({ id: s.id, approve: z.boolean(), amount: s.amount.default(0), reason: s.req }), async (u, d) => {
    const a = await u.need(`attendance/${d.id}`, 'Attendance');
    if (a.payrollId) fail('Already included in an approved payroll');
    if (a.status !== 'late' && a.status !== 'absent') fail('No deduction applies to this record');
    await u.update(`attendance/${d.id}`, {
      deductionStatus: d.approve ? 'approved' : 'waived', approvedDeduction: d.approve ? d.amount : 0,
      corrections: [...(a.corrections ?? []), { at: now(), by: u.actor.name, reason: d.reason, before: { deductionStatus: a.deductionStatus, approvedDeduction: a.approvedDeduction } }],
    });
    u.audit('decideDeduction', d.id, { approve: d.approve, amount: d.amount, reason: d.reason });
  }),
  requestLeave: h(z.object({ from: s.date, to: s.date, type: z.enum(['casual', 'sick', 'annual', 'unpaid']), reason: s.req }), async (u, d) => {
    if (d.to < d.from || d.to > addDays(d.from, 60)) fail('Choose a valid date range (max 60 days)', 'invalid-argument');
    const emp = await ownEmployee(u);
    u.create('leave_requests', { ...d, date: pkDate(), employeeId: emp.id, employeeUid: emp.uid, employeeName: emp.name, status: 'pending' });
    u.notify('leave', 'Leave request', `${emp.name}: ${d.from} to ${d.to}`, ['admin', 'manager'], '/app/attendance');
  }),
  decideLeave: h(z.object({ id: s.id, approve: z.boolean() }), async (u, d) => {
    const leave = await u.need(`leave_requests/${d.id}`, 'Leave request');
    if (leave.status !== 'pending') fail('Already decided');
    if (leave.employeeUid === u.actor.uid && u.actor.role !== 'admin') fail('You cannot approve your own leave', 'permission-denied');
    await u.update(`leave_requests/${d.id}`, { status: d.approve ? 'approved' : 'rejected', decidedBy: u.actor.name });
    if (d.approve) {
      const st = await u.settings();
      for (let day = leave.from; day <= leave.to; day = addDays(day, 1)) {
        const key = `attendance/${leave.employeeId}_${day}`;
        if (!st.workingDays.includes(weekday(day)) || (await u.get(key))) continue;
        u.set(key, { employeeId: leave.employeeId, employeeUid: leave.employeeUid, employeeName: leave.employeeName, date: day, status: 'leave', leaveType: leave.type, checkIn: '', checkOut: '', lateMinutes: 0, earlyMinutes: 0, deductionStatus: 'none', proposedDeduction: 0, approvedDeduction: 0, corrections: [], createdAt: now() });
      }
    }
    u.audit('decideLeave', d.id, { approve: d.approve });
  }),

  addAdvance: h(z.object({ employeeId: s.id, amount: s.positive, method: s.method, note: s.text }), async (u, d) => {
    const emp = await u.need(`employees/${d.employeeId}`, 'Employee');
    const comp = await u.need(`compensation/${d.employeeId}`);
    const advId = u.create('salary_advances', { date: pkDate(), employeeId: emp.id, employeeUid: emp.uid, employeeName: emp.name, amount: d.amount, method: d.method, note: d.note });
    await u.update(`compensation/${d.employeeId}`, { advanceOutstanding: money(comp.advanceOutstanding + d.amount) });
    await u.moveMoney({ amount: -d.amount, method: d.method, type: 'salary_advance', description: `Advance to ${emp.name}`, refType: 'advance', refId: advId });
    u.audit('addAdvance', advId, { amount: d.amount });
  }),
  addAdjustment: h(z.object({ employeeId: s.id, month: z.string().regex(/^\d{4}-\d{2}$/), type: z.enum(['bonus', 'overtime', 'deduction']), amount: s.positive, reason: s.req }), async (u, d) => {
    const emp = await u.need(`employees/${d.employeeId}`, 'Employee');
    u.create('salary_adjustments', { ...d, date: pkDate(), employeeUid: emp.uid, employeeName: emp.name, payrollId: '' });
    u.audit('addAdjustment', d.employeeId, d);
  }),
  generatePayroll: h(z.object({ employeeId: s.id, from: s.date, to: s.date }), async (u, d) => {
    if (d.to < d.from) fail('Invalid period', 'invalid-argument');
    const emp = await u.need(`employees/${d.employeeId}`, 'Employee');
    const comp = await u.need(`compensation/${d.employeeId}`);
    const existing = await u.query(db().collection('payroll').where('employeeId', '==', d.employeeId));
    const clash = existing.find((p) => p.from <= d.to && p.to >= d.from);
    if (clash) fail(`Payroll already exists for ${clash.from} to ${clash.to}`, 'already-exists');
    const attendance = (await u.query(db().collection('attendance').where('employeeId', '==', d.employeeId))).filter((a) => a.date >= d.from && a.date <= d.to);
    // Adjustments belong to a month; they are picked up by the first payroll that covers it.
    const adjustments = (await u.query(db().collection('salary_adjustments').where('employeeId', '==', d.employeeId))).filter((a) => !a.payrollId && a.month >= d.from.slice(0, 7) && a.month <= d.to.slice(0, 7));
    const approved = attendance.filter((a) => a.deductionStatus === 'approved');
    const input = {
      salaryType: comp.salaryType, salary: comp.salary, daysPresent: attendance.filter((a) => a.status === 'present' || a.status === 'late').length,
      bonus: sum(adjustments.filter((a) => a.type === 'bonus'), (a) => a.amount), overtime: sum(adjustments.filter((a) => a.type === 'overtime'), (a) => a.amount),
      lateDeduction: sum(approved.filter((a) => a.status === 'late'), (a) => a.approvedDeduction),
      absenceDeduction: sum(approved.filter((a) => a.status === 'absent'), (a) => a.approvedDeduction),
      otherDeduction: sum(adjustments.filter((a) => a.type === 'deduction'), (a) => a.amount),
      advanceOutstanding: comp.advanceOutstanding, installment: comp.advanceInstallment,
    };
    const payrollId = `${d.employeeId}_${d.from}_${d.to}`;
    u.create('payroll', {
      ...d, date: pkDate(), employeeUid: emp.uid, employeeName: emp.name, employeeCode: emp.code, jobTitle: emp.jobTitle, ...input, ...computePayroll(input),
      lateCount: attendance.filter((a) => a.status === 'late').length, pendingDeductions: attendance.filter((a) => a.deductionStatus === 'pending').length,
      paid: 0, status: 'draft', adjustmentIds: adjustments.map((a) => a.id), attendanceIds: approved.map((a) => a.id),
    }, payrollId);
    for (const a of adjustments) await u.update(`salary_adjustments/${a.id}`, { payrollId });
    u.notify('payroll_approval', 'Payroll waiting for approval', `${emp.name}: ${d.from} to ${d.to}`, ['admin'], '/app/salaries');
    u.audit('generatePayroll', payrollId);
    return { id: payrollId };
  }),
  discardPayroll: h(z.object({ id: s.id }), async (u, d) => {
    const p = await u.need(`payroll/${d.id}`, 'Payroll');
    if (p.status !== 'draft') fail('Only draft payroll can be discarded');
    for (const adj of p.adjustmentIds) await u.update(`salary_adjustments/${adj}`, { payrollId: '' });
    // A discarded draft keeps its history under a new id so the period can be generated again.
    u.audit('discardPayroll', d.id, { net: p.net });
    u.set(`payroll/${d.id}`, { ...p, status: 'discarded', from: '', to: '', discardedFrom: p.from, discardedTo: p.to });
  }),
  approvePayroll: h(z.object({ id: s.id }), async (u, d) => {
    const p = await u.need(`payroll/${d.id}`, 'Payroll');
    if (p.status !== 'draft') fail('Payroll is not a draft');
    const comp = await u.need(`compensation/${p.employeeId}`);
    if (p.advanceRecovery > comp.advanceOutstanding) fail('Advance balance changed. Discard and generate again.');
    await u.update(`compensation/${p.employeeId}`, { advanceOutstanding: money(comp.advanceOutstanding - p.advanceRecovery) });
    for (const a of p.attendanceIds) await u.update(`attendance/${a}`, { payrollId: d.id });
    await u.update(`payroll/${d.id}`, { status: p.net === 0 ? 'paid' : 'approved', approvedOn: pkDate(), approvedBy: u.actor.name });
    u.audit('approvePayroll', d.id, { net: p.net });
  }),
  paySalary: h(z.object({ id: s.id, amount: s.positive, method: s.method }), async (u, d) => {
    const p = await u.need(`payroll/${d.id}`, 'Payroll');
    if (p.status !== 'approved' && p.status !== 'partial') fail('Approve the payroll before paying');
    if (d.amount > p.net - p.paid + 0.001) fail(`Only Rs ${money(p.net - p.paid)} is pending`);
    const paid = money(p.paid + d.amount);
    const payId = u.create('salary_payments', { date: pkDate(), payrollId: d.id, employeeId: p.employeeId, employeeUid: p.employeeUid, employeeName: p.employeeName, amount: d.amount, method: d.method });
    await u.moveMoney({ amount: -d.amount, method: d.method, type: 'salary', description: `Salary ${p.employeeName} (${p.from} to ${p.to})`, refType: 'salary', refId: payId });
    await u.update(`payroll/${d.id}`, { paid, status: paid >= p.net ? 'paid' : 'partial' });
    u.audit('paySalary', d.id, { amount: d.amount });
  }),
};
