// Permission switches for the coal features (PRD section 8).
// Keep in step with ims_permission_keys() in migration 071; a test compares them.

export const PERMISSION_GROUPS = [
  { id: 'purchases', keys: ['purchases.view', 'purchases.log', 'purchases.approve', 'purchases.correct'] },
  { id: 'orders', keys: ['orders.view', 'orders.log', 'orders.approve', 'orders.correct'] },
  { id: 'dispatch', keys: ['dispatch.view', 'dispatch.log', 'dispatch.approve', 'dispatch.correct'] },
  { id: 'receipts', keys: ['receipts.view', 'receipts.log', 'receipts.approve', 'receipts.correct'] },
  { id: 'deliveries', keys: ['deliveries.view', 'deliveries.log', 'deliveries.approve', 'deliveries.correct'] },
  { id: 'stock', keys: ['stock.view', 'stock.adjust', 'stock.oversell'] },
  { id: 'prices', keys: ['prices.purchase', 'prices.sale'] },
  { id: 'money', keys: ['money.view', 'money.record_payment', 'money.override_credit'] },
  { id: 'parties', keys: ['parties.view', 'parties.edit'] },
  { id: 'reports', keys: ['reports.view', 'reports.export'] },
  { id: 'chats', keys: ['chats.view_all'] },
] as const;

export type PermissionGroupId = (typeof PERMISSION_GROUPS)[number]['id'];
export type Permission = (typeof PERMISSION_GROUPS)[number]['keys'][number];

export const PERMISSIONS: readonly Permission[] = PERMISSION_GROUPS.flatMap(
  (g): readonly Permission[] => g.keys,
);

export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && (PERMISSIONS as readonly string[]).includes(value);
}

/** next-intl reads "." as nesting, so "orders.view" is looked up as "orders_view". */
export function permissionMessageKey(permission: Permission): string {
  return permission.replace('.', '_');
}

export interface ImsAccess {
  staff_id: string;
  full_name: string;
  is_active: boolean;
  is_admin: boolean;
  permissions: Permission[];
  all_locations: boolean;
  location_ids: string[];
}

export function can(access: ImsAccess | null | undefined, permission: Permission): boolean {
  return !!access && access.permissions.includes(permission);
}
