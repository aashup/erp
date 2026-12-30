/**
 * Menu Configuration with Permission-based Rendering
 *
 * Each menu item can have a requiredPermission field.
 * If a user lacks that permission, the item will be hidden.
 *
 * Permission format: 'module.action' (e.g., 'inventory.view', 'sales.create')
 */

import { tr } from '@/i18n';

export interface MenuItem {
  id: string;
  label: string;
  href?: string;
  icon?: string;
  requiredPermission?: string; // e.g., 'inventory.view'
  children?: MenuItem[];
}

export const MENU_CONFIG: MenuItem[] = [
  {
    id: "dashboard",
    label: tr('Dashboard'),
    href: "/",
    icon: "grid",
  },
  {
    id: "pos",
    label: tr('POS'),
    href: "/pos",
    icon: "shopping-cart",
    requiredPermission: "pos.view",
  },
  {
    id: "pos2",
    label: tr('POS-2'),
    href: "/pos2",
    icon: "shopping-cart",
    requiredPermission: "pos.view",
  },
  {
    id: "inventory",
    label: tr('Inventory'),
    icon: "box",
    requiredPermission: "inventory.view",
    children: [
      {
        id: "stock-summary",
        label: tr('Stock Summary'),
        href: "/inventory/stock-summary",
        requiredPermission: "inventory.view",
      },
      {
        id: "stock-ledger",
        label: tr('Stock Ledger'),
        href: "/inventory/stock-ledger",
        requiredPermission: "inventory.view",
      },
      {
        id: "item-groups",
        label: tr('Item Groups'),
        href: "/inventory/item-groups",
        requiredPermission: "inventory.view",
      },
      {
        id: "items",
        label: tr('Items'),
        href: "/inventory/items",
        requiredPermission: "inventory.view",
      },
      {
        id: "batches",
        label: tr('Item Batches'),
        href: "/inventory/batches",
        requiredPermission: "inventory.view",
      },
      {
        id: "adjustment",
        label: tr('Stock Adjustment'),
        href: "/inventory/stock-adjustment",
        requiredPermission: "inventory.view",
      },
    ],
  },
  {
    id: "parties",
    label: tr('Parties'),
    href: "/parties",
    icon: "users",
    requiredPermission: "party.view",
  },
  {
    id: "purchase",
    label: tr('Purchase'),
    icon: "shopping-cart",
    requiredPermission: "purchase.view",
    children: [
      {
        id: "purchase-orders",
        label: tr('Orders'),
        href: "/purchase/orders",
        requiredPermission: "purchase.view",
      },
      {
        id: "purchase-invoices",
        label: tr('Invoices'),
        href: "/purchase/invoices",
        requiredPermission: "purchase.view",
      },
    ],
  },
  {
    id: "sales",
    label: tr('Sales'),
    icon: "trending-up",
    requiredPermission: "sales.view",
    children: [
      {
        id: "sales-orders",
        label: tr('Orders'),
        href: "/sales/orders",
        requiredPermission: "sales.view",
      },
      {
        id: "sales-invoices",
        label: tr('Invoices'),
        href: "/sales/invoices",
        requiredPermission: "sales.view",
      },
    ],
  },
  {
    id: "reports",
    label: tr('Reports'),
    icon: "file-text",
    requiredPermission: "accounting.view",
    children: [
      {
        id: "cash-book",
        label: tr('Cash Book'),
        href: "/reports/account-books/cash-book",
        requiredPermission: "accounting.view",
      },
      {
        id: "bank-book",
        label: tr('Bank Book'),
        href: "/reports/account-books/bank-book",
        requiredPermission: "accounting.view",
      },
      {
        id: "ledger-book",
        label: tr('Ledger'),
        href: "/reports/account-books/ledger",
        requiredPermission: "accounting.view",
      },
      {
        id: "day-book",
        label: tr('Day Book'),
        href: "/reports/account-books/day-book",
        requiredPermission: "accounting.view",
      },
    ],
  },
  {
    id: "accounting",
    label: tr('Accounting'),
    icon: "book-open",
    requiredPermission: "accounting.view",
    children: [
      {
        id: "chart-of-accounts",
        label: tr('Chart of Accounts'),
        href: "/accounting/accounts",
        requiredPermission: "accounting.view",
      },
      {
        id: "ledgers",
        label: tr('Ledgers'),
        href: "/accounting/ledgers",
        requiredPermission: "accounting.view",
      },
      {
        id: "journal-entry",
        label: tr('Vouchers'),
        href: "/accounting/vouchers",
        requiredPermission: "accounting.view",
      },
      {
        id: "trial-balance",
        label: tr('Trial Balance'),
        href: "/accounting/trial-balance",
        requiredPermission: "accounting.view",
      },
      {
        id: "profit-loss",
        label: "P&L",
        href: "/accounting/profit-and-loss",
        requiredPermission: "accounting.view",
      },
      {
        id: "balance-sheet",
        label: tr('Balance Sheet'),
        href: "/accounting/balance-sheet",
        requiredPermission: "accounting.view",
      },
      {
        id: "audit-trail",
        label: tr('Audit Trail'),
        href: "/accounting/audit-trail",
        requiredPermission: "audit.view",
      },
      // {
      //   id: "payments",
      //   label: "Payments",
      //   href: "/accounting/payments",
      //   requiredPermission: "accounting.view",
      // },
    ],
  },
  {
    id: "payroll",
    label: tr('Payroll'),
    icon: "users",
    requiredPermission: "payroll.view",
    children: [
      {
        id: "payroll-employees",
        label: tr('Employees'),
        href: "/payroll/employees",
        requiredPermission: "payroll.view",
      },
      // {
      //   id: "payroll-departments",
      //   label: "Departments",
      //   href: "/payroll/departments",
      //   requiredPermission: "payroll.view",
      // },
      {
        id: "payroll-runs",
        label: tr('Payroll Runs'),
        href: "/payroll/runs",
        requiredPermission: "payroll.view",
      },
    ],
  },
  {
    id: "settings",
    label: tr('Settings'),
    icon: "settings",
    requiredPermission: "branch.view",
    children: [
      {
        id: "base-settings",
        label: tr('Company'),
        href: "/settings/base",
        requiredPermission: "branch.view",
      },
      {
        id: "theme",
        label: tr('Theme'),
        href: "/settings/theme",
        requiredPermission: "branch.view",
      },
      {
        id: "invoice-settings",
        label: tr('Invoice'),
        href: "/settings/invoice",
        requiredPermission: "branch.view",
      },
      {
        id: "thermal-templates",
        label: tr('Thermal Templates'),
        href: "/settings/thermal-templates",
        requiredPermission: "branch.view",
      },
      {
        id: "branches",
        label: tr('Branches'),
        href: "/branches",
        requiredPermission: "branch.view",
      },
      {
        id: "godowns",
        label: tr('Godowns'),
        href: "/inventory/godowns",
        requiredPermission: "inventory.view",
      },
      {
        id: "inventory-settings",
        label: tr('Inventory'),
        href: "/settings/inventory",
        requiredPermission: "branch.view",
      },
      {
        id: "units",
        label: tr('Units'),
        href: "/settings/units",
        requiredPermission: "branch.view",
      },
      {
        id: "financial-years",
        label: tr('Financial Years'),
        href: "/settings/financial-years",
        requiredPermission: "branch.view",
      },
      {
        id: "payroll-settings",
        label: tr('Payroll'),
        href: "/settings/payroll",
        requiredPermission: "payroll.view",
      },
      {
        id: "tally-import",
        label: tr('Tally Import'),
        href: "/settings/tally-import",
        requiredPermission: "accounting.create",
      },
      {
        id: "utility",
        label: tr('Utility'),
        href: "/settings/utility",
        requiredPermission: "branch.view",
      },
    ],
  },
  {
    id: "users-groups",
    label: tr('Users & Groups'),
    icon: "user-cog",
    requiredPermission: "user.view",
    children: [
      {
        id: "users",
        label: tr('Users'),
        href: "/users",
        requiredPermission: "user.view",
      },
      {
        id: "groups",
        label: tr('Groups'),
        href: "/groups",
        requiredPermission: "role.view",
      },
    ],
  },
];
