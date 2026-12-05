// Business templates. A new website is the same ERP with these words, categories and colours.
import { CATEGORIES, EXPENSE_CATEGORIES } from './domain';

export const TEMPLATE_KEYS = ['clothing', 'mobile', 'water'] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export interface Template {
  label: string; accent: string; tagline: string; headline: string; categories: string[]; expenseCategories: string[];
  /** Words used for the two fields that tell variants of one product apart. */
  variant: [string, string];
  /** Menu name of the job-card module. */
  jobs: string;
  productsMenu: string;
}

export const TEMPLATES: Record<TemplateKey, Template> = {
  clothing: {
    label: 'Clothing store', accent: '#c9a24b', tagline: 'For clothing shops in Pakistan', headline: 'Every suit, every rupee, accounted for.',
    categories: CATEGORIES, expenseCategories: EXPENSE_CATEGORIES,
    variant: ['Color', 'Size'], jobs: 'Alterations', productsMenu: 'Products & Designs',
  },
  mobile: {
    label: 'Mobile phone shop', accent: '#3b82f6', tagline: 'Mobile phones, accessories and repairs', headline: 'Every handset, every repair, accounted for.',
    categories: ['Smartphones', 'Keypad Phones', 'Tablets', 'Used Phones', 'Chargers & Cables', 'Handsfree & Earbuds', 'Covers & Protectors', 'Power Banks', 'SIM & Memory Cards', 'Spare Parts'],
    expenseCategories: EXPENSE_CATEGORIES.map((c) => (c === 'Alteration Work' ? 'Repair Parts' : c)),
    variant: ['Color', 'Storage / Model'], jobs: 'Repairs', productsMenu: 'Products & Models',
  },
  water: {
    label: 'Water filter shop', accent: '#14b8a6', tagline: 'Water filters, installation and service', headline: 'Every filter, every service visit, accounted for.',
    categories: ['RO Plants', 'Domestic Filters', 'Commercial Plants', 'Filter Cartridges', 'Membranes', 'UV Systems', 'Dispensers', 'Pumps & Motors', 'Fittings & Pipes', 'Spare Parts'],
    expenseCategories: EXPENSE_CATEGORIES.map((c) => (c === 'Alteration Work' ? 'Installation & Service' : c)),
    variant: ['Type', 'Capacity / Stages'], jobs: 'Installation & Service', productsMenu: 'Products & Models',
  },
};

export const templateOf = (key: unknown) => TEMPLATES[TEMPLATE_KEYS.includes(key as TemplateKey) ? (key as TemplateKey) : 'clothing'];

export const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
export const OWNER_EMAIL = 'muhammadumera104@gmail.com';
