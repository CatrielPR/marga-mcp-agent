export type AppointmentStatus = "PENDING" | "CONFIRMED" | "COMPLETED" | "CANCELLED";
export type OrderStatus = "PENDING" | "PAID" | "DELIVERED" | "CANCELLED";
export type UserRole = "OWNER" | "STAFF" | "CLIENT";

export interface Appointment {
  id: string;
  tenantId: string;
  clientName: string;
  clientPhone: string;
  serviceName: string;
  staffName: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  priceArs: number;
  status: AppointmentStatus;
}

export interface Product {
  id: string;
  tenantId: string;
  sku: string;
  name: string;
  category: string;
  priceArs: number;
  stock: number;
  minStock: number;
}

export interface Order {
  id: string;
  tenantId: string;
  customerName: string;
  date: string; // YYYY-MM-DD
  totalArs: number;
  status: OrderStatus;
  paymentProvider: "MERCADO_PAGO" | "CASH" | "TRANSFER";
  items: Array<{ productId: string; name: string; quantity: number; unitPriceArs: number }>;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  tenantId: string;
  action: string;
  status: "ALLOWED" | "BLOCKED" | "PENDING_CONFIRMATION" | "EXECUTED";
  details: string;
}

export type WriteActionType = "CANCEL_APPOINTMENT" | "UPDATE_STOCK";

export interface PendingConfirmation {
  token: string;
  tenantId: string;
  actionType: WriteActionType;
  payload: Record<string, unknown>;
  payloadHash: string;
  preview: string;
  expiresAt: number;
  used: boolean;
}
