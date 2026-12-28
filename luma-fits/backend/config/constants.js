// Central place for role names and collection names so every
// controller/service refers to the same strings.

const ROLES = {
  SUPER_ADMIN: 'super_admin',
  MANAGER: 'manager',
  SALESPERSON: 'salesperson',
  ACCOUNTANT: 'accountant',
};

const COLLECTIONS = {
  USERS: 'users',
  BRANCHES: 'branches',
  PRODUCTS: 'products',
  INVENTORY_LOGS: 'inventoryLogs',
  SALES: 'sales',
  CUSTOMERS: 'customers',
  EXPENSES: 'expenses',
  COMMISSIONS: 'commissions',
  WITHDRAWALS: 'withdrawals',
  NOTIFICATIONS: 'notifications',
  AUDIT_LOGS: 'auditLogs',
  LOYALTY_TRANSACTIONS: 'loyaltyTransactions',
  COUNTERS: 'counters',
  SALE_IDEMPOTENCY: 'saleIdempotency',
  SETTINGS: 'settings',
  CATEGORIES: 'categories',
};

module.exports = { ROLES, COLLECTIONS };
