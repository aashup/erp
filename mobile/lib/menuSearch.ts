import type { MenuItem } from '@/config/menuConfig';
import { tr } from '@/i18n';

/** Other words people look for, by menu id. */
const KEYWORDS: Record<string, string> = {
  pos: 'bill sale billing counter', items: 'product hsn price', batches: 'expiry', 'stock-summary': 'reorder',
  adjustment: 'write off', parties: 'customer vendor supplier', 'purchase-invoices': 'bill scan', 'sales-invoices': 'bill',
  payments: 'receive pay money', 'journal-entry': 'journal contra', 'profit-loss': 'profit and loss', 'ledger-book': 'statement',
  'audit-trail': 'history log', 'payroll-employees': 'staff salary', 'payroll-runs': 'salary payslip',
  'base-settings': 'gstin address logo', 'invoice-settings': 'printer paper template a4', 'thermal-templates': 'printer bill receipt',
  godowns: 'warehouse', 'financial-years': 'fy numbering lock', 'payroll-settings': 'department designation', utility: 'label barcode qr print',
  theme: 'dark mode light colour color appearance रंग', language: 'hindi english हिंदी हिन्दी अंग्रेज़ी bhasha', users: 'password staff', groups: 'role permission', profile: 'password photo account', sync: 'offline unsent waiting',
};

/** Menu groups with only the pages that contain every typed word in their name (in English or the app's language), group name or keywords. */
export function searchMenu(groups: MenuItem[], text: string): MenuItem[] {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return groups;
  return groups.flatMap((group) => {
    const pages = (group.children ?? [group]).filter((page) => {
      const about = `${group.label} ${page.label} ${tr(group.label)} ${tr(page.label)} ${KEYWORDS[page.id] ?? ''}`.toLowerCase();
      return words.every((word) => about.includes(word));
    });
    return pages.length ? [{ ...group, children: pages }] : [];
  });
}
