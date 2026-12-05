import { z } from 'zod';
import { ALTERATION_STATUSES, PAYMENT_METHODS, STAFF_ROLES } from '../../shared/domain';

export const id = z.string().min(1).max(128).regex(/^[^/]+$/, 'Invalid id');
export const text = z.string().trim().max(500).default('');
export const req = z.string().trim().min(1, 'Required').max(200);
export const amount = z.coerce.number().finite().min(0).max(1e10);
export const positive = z.coerce.number().finite().positive().max(1e10);
export const qty = z.coerce.number().int().min(1).max(100000);
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');
export const optDate = z.union([date, z.literal('')]).default('');
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:MM');
export const method = z.enum(PAYMENT_METHODS).default('cash');
export const staffRole = z.enum(STAFF_ROLES);
export const email = z.string().trim().toLowerCase().email().max(200);
export const status = z.enum(ALTERATION_STATUSES);
export const payment = z.object({ method, amount: positive, reference: text });

export const variant = z.object({
  id: id.optional(), color: text, size: text, barcode: text,
  purchasePrice: amount, sellingPrice: amount, wholesalePrice: amount.default(0),
  minStock: amount.default(0), openingQty: z.coerce.number().int().min(0).default(0),
});
export const product = z.object({
  id: id.optional(), name: req, designNumber: text, designName: text, category: text, brand: text, fabric: text,
  collection: text, supplierId: text, supplierName: text, description: text,
  imageUrl: z.string().max(2000).default(''), status: z.enum(['active', 'archived']).default('active'),
  variants: z.array(variant).max(100),
});
export const saleItem = z.object({ variantId: id, qty, discount: amount.default(0) });
export const sale = z.object({
  customerId: z.string().max(128).default(''), customerName: text, customerPhone: text,
  items: z.array(saleItem).min(1).max(100), discount: amount.default(0), wholesale: z.boolean().default(false),
  payments: z.array(payment).max(6).default([]), useStoreCredit: amount.default(0), redeemPoints: z.coerce.number().int().min(0).default(0),
  notes: text,
});
export type SaleData = z.infer<typeof sale>;
