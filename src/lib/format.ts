export const rs = (n: number | undefined | null) => `Rs ${Number(n ?? 0).toLocaleString('en-PK', { maximumFractionDigits: 2 })}`;
export const compact = (n: number) => Intl.NumberFormat('en-PK', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
export const dmy = (d?: string) => (d ? new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
export const stamp = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const waLink = (phone: string, message: string) => {
  const digits = (phone || '').replace(/\D/g, '').replace(/^0/, '92');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
};
