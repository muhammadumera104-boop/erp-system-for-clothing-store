// Report and document exports. Heavy libraries are loaded only when used.
import { rs, dmy } from './format';
import type { Row } from './data';

export type Cell = string | number;
export interface Sheet { title: string; head: string[]; rows: Cell[][] }

function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function toCsv({ title, head, rows }: Sheet) {
  // Leading =,+,-,@ would be run as a formula by spreadsheet apps.
  const esc = (v: Cell) => {
    let s = String(v ?? '');
    if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = "'" + s;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  download(new Blob(['﻿' + [head, ...rows].map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${slug(title)}.csv`);
}
export function toJson(name: string, data: unknown) {
  download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), name);
}
export async function toExcel({ title, head, rows }: Sheet) {
  const { default: write } = await import('write-excel-file/browser');
  const data = [head.map((h) => ({ value: h, fontWeight: 'bold' as const })), ...rows.map((r) => r.map((v) => (typeof v === 'number' ? { value: v, type: Number } : { value: String(v ?? ''), type: String })))];
  const result: any = write(data as any, { fileName: `${slug(title)}.xlsx` } as any);
  if (result?.toFile) await result.toFile(`${slug(title)}.xlsx`);
  else await result;
}
export async function toPdf({ title, head, rows }: Sheet, subtitle = '') {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF({ orientation: head.length > 6 ? 'landscape' : 'portrait' });
  pdf.setFontSize(14); pdf.text(title, 14, 16);
  if (subtitle) { pdf.setFontSize(9); pdf.text(subtitle, 14, 22); }
  autoTable(pdf, { startY: 26, head: [head], body: rows.map((r) => r.map(String)), styles: { fontSize: 8 }, headStyles: { fillColor: [18, 16, 28] } });
  pdf.save(`${slug(title)}.pdf`);
}

export interface Slip { title: string; number: string; shop: Row | Record<string, any>; meta: [string, string][]; head?: string[]; rows?: Cell[][]; totals: [string, string][]; footer?: string }

/** One layout for invoices, salary slips, return notes and alteration slips. */
export async function slipPdf(s: Slip) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pdf = new jsPDF({ format: 'a5' });
  pdf.setFontSize(15); pdf.text(s.shop.shopName || 'Clothing Shop', 10, 14);
  pdf.setFontSize(8); pdf.text([s.shop.address, s.shop.phone].filter(Boolean).join('  |  '), 10, 19);
  pdf.setFontSize(11); pdf.text(`${s.title}  ${s.number}`, 10, 28);
  pdf.setFontSize(9);
  s.meta.forEach(([k, v], i) => pdf.text(`${k}: ${v}`, 10, 35 + i * 5));
  let y = 37 + s.meta.length * 5;
  if (s.head && s.rows) {
    autoTable(pdf, { startY: y, margin: { left: 10, right: 10 }, head: [s.head], body: s.rows.map((r) => r.map(String)), styles: { fontSize: 8 }, headStyles: { fillColor: [18, 16, 28] } });
    y = (pdf as any).lastAutoTable.finalY + 6;
  }
  for (const [k, v] of s.totals) {
    if (y > 195) { pdf.addPage(); y = 15; }
    pdf.text(k, 90, y); pdf.text(v, 138, y, { align: 'right' }); y += 5;
  }
  if (s.footer) pdf.text(s.footer, 10, Math.min(y + 6, 203));
  pdf.save(`${slug(s.number || s.title)}.pdf`);
}

export const invoiceSlip = (sale: Row, shop: Record<string, any>): Slip => ({
  title: 'Invoice', number: sale.invoiceNo, shop,
  meta: [['Date', dmy(sale.date)], ['Customer', sale.customerName], ...(sale.customerPhone ? [['Phone', sale.customerPhone] as [string, string]] : [])],
  head: ['Item', 'Design', 'Qty', 'Price', 'Amount'],
  rows: sale.items.map((i: Row) => [`${i.name} ${i.color} ${i.size}`, i.designNumber, i.qty, i.unitPrice, i.qty * i.unitPrice - i.discount]),
  totals: [['Subtotal', rs(sale.gross)], ['Discount', rs(sale.discount)], ['Tax', rs(sale.tax)], ['Total', rs(sale.total)], ['Paid', rs(sale.paid)], ['Balance', rs(sale.balance)], ...(sale.returnedValue ? [['Returned', rs(sale.returnedValue)] as [string, string]] : [])],
  footer: shop.invoiceFooter,
});
export const salarySlip = (p: Row, shop: Record<string, any>): Slip => ({
  title: 'Salary Slip', number: `${p.employeeCode} ${p.from}`, shop,
  meta: [['Employee', `${p.employeeName} (${p.jobTitle})`], ['Period', `${dmy(p.from)} to ${dmy(p.to)}`], ['Status', p.status]],
  totals: [['Basic', rs(p.basic)], ['Bonus', rs(p.bonus)], ['Overtime', rs(p.overtime)], ['Late deduction', `- ${rs(p.lateDeduction)}`], ['Absence deduction', `- ${rs(p.absenceDeduction)}`], ['Other deduction', `- ${rs(p.otherDeduction)}`], ['Advance recovery', `- ${rs(p.advanceRecovery)}`], ['Net payable', rs(p.net)], ['Paid', rs(p.paid)], ['Pending', rs(p.net - p.paid)]],
});
