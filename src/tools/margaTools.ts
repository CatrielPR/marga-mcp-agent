import { z } from "zod";
import { MargaBusinessStore } from "../domain/store.js";
import { UserRole } from "../domain/types.js";
import { ConfirmationManager } from "../security/confirmation.js";
import { enforceRoleAccess, enforceTenantScope, maskPhone } from "../security/guardrails.js";

export interface ToolContext {
  sessionTenantId: string;
  role?: UserRole;
  staffNameFilter?: string;
  allowWrites: boolean;
  exposeConfirmationToken?: boolean;
  store: MargaBusinessStore;
  confirmations: ConfirmationManager;
}

function resolveRole(ctx: ToolContext): UserRole {
  return ctx.role ?? "OWNER";
}

export const ListAppointmentsInputSchema = z.object({
  tenantId: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Formato esperado YYYY-MM-DD").optional(),
  status: z.enum(["PENDING", "CONFIRMED", "COMPLETED", "CANCELLED"]).optional(),
  staffName: z.string().max(60).optional(),
});

export const GetMetricsInputSchema = z.object({
  tenantId: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Formato esperado YYYY-MM-DD").optional(),
});

export const SearchInventoryInputSchema = z.object({
  tenantId: z.string().optional(),
  query: z.string().max(80).optional(),
  onlyLowStock: z.boolean().optional(),
});

export const GetOrderInputSchema = z.object({
  tenantId: z.string().optional(),
  orderId: z.string().min(3).max(40),
});

export const RequestWriteActionInputSchema = z.object({
  tenantId: z.string().optional(),
  actionType: z.enum(["CANCEL_APPOINTMENT", "UPDATE_STOCK"]),
  targetId: z.string().min(3).max(40),
  newStock: z.number().int().min(0).max(10000).optional(),
  reason: z.string().min(3).max(200),
});

export const ConfirmWriteActionInputSchema = z.object({
  confirmationToken: z.string().startsWith("cfm_"),
});

export function executeListAppointments(ctx: ToolContext, rawInput: unknown) {
  const input = ListAppointmentsInputSchema.parse(rawInput);
  const scope = enforceTenantScope(input.tenantId, ctx.sessionTenantId);
  if (!scope.allowed) {
    ctx.store.recordAudit({ tenantId: ctx.sessionTenantId, action: "list_appointments", status: "BLOCKED", details: scope.reason! });
    return { ok: false as const, error: scope.reason, ruleId: scope.ruleId };
  }

  const roleCheck = enforceRoleAccess(resolveRole(ctx), ["OWNER", "STAFF"]);
  if (!roleCheck.allowed) {
    ctx.store.recordAudit({ tenantId: ctx.sessionTenantId, action: "list_appointments", status: "BLOCKED", details: roleCheck.reason! });
    return { ok: false as const, error: roleCheck.reason, ruleId: roleCheck.ruleId };
  }

  const effectiveStaffName =
    resolveRole(ctx) === "STAFF" && ctx.staffNameFilter ? ctx.staffNameFilter : input.staffName;

  const rows = ctx.store.listAppointments(ctx.sessionTenantId, {
    date: input.date,
    status: input.status,
    staffName: effectiveStaffName,
  });

  ctx.store.recordAudit({
    tenantId: ctx.sessionTenantId,
    action: "list_appointments",
    status: "ALLOWED",
    details: `Returned ${rows.length} appointments`,
  });

  return {
    ok: true as const,
    count: rows.length,
    appointments: rows.map((a) => ({
      ...a,
      clientPhone: maskPhone(a.clientPhone),
    })),
  };
}

export function executeGetBusinessMetrics(ctx: ToolContext, rawInput: unknown) {
  const input = GetMetricsInputSchema.parse(rawInput);
  const scope = enforceTenantScope(input.tenantId, ctx.sessionTenantId);
  if (!scope.allowed) {
    ctx.store.recordAudit({ tenantId: ctx.sessionTenantId, action: "get_business_metrics", status: "BLOCKED", details: scope.reason! });
    return { ok: false as const, error: scope.reason, ruleId: scope.ruleId };
  }

  const roleCheck = enforceRoleAccess(resolveRole(ctx), ["OWNER"]);
  if (!roleCheck.allowed) {
    ctx.store.recordAudit({ tenantId: ctx.sessionTenantId, action: "get_business_metrics", status: "BLOCKED", details: roleCheck.reason! });
    return { ok: false as const, error: roleCheck.reason, ruleId: roleCheck.ruleId };
  }

  const metrics = ctx.store.getBusinessMetrics(ctx.sessionTenantId, input.date);
  ctx.store.recordAudit({
    tenantId: ctx.sessionTenantId,
    action: "get_business_metrics",
    status: "ALLOWED",
    details: `Metrics for ${metrics.date}`,
  });

  return { ok: true as const, metrics };
}

export function executeSearchInventory(ctx: ToolContext, rawInput: unknown) {
  const input = SearchInventoryInputSchema.parse(rawInput);
  const scope = enforceTenantScope(input.tenantId, ctx.sessionTenantId);
  if (!scope.allowed) {
    ctx.store.recordAudit({ tenantId: ctx.sessionTenantId, action: "search_inventory", status: "BLOCKED", details: scope.reason! });
    return { ok: false as const, error: scope.reason, ruleId: scope.ruleId };
  }

  const roleCheck = enforceRoleAccess(resolveRole(ctx), ["OWNER", "STAFF"]);
  if (!roleCheck.allowed) {
    ctx.store.recordAudit({ tenantId: ctx.sessionTenantId, action: "search_inventory", status: "BLOCKED", details: roleCheck.reason! });
    return { ok: false as const, error: roleCheck.reason, ruleId: roleCheck.ruleId };
  }

  const products = ctx.store.searchInventory(ctx.sessionTenantId, {
    query: input.query,
    onlyLowStock: input.onlyLowStock,
  });

  ctx.store.recordAudit({
    tenantId: ctx.sessionTenantId,
    action: "search_inventory",
    status: "ALLOWED",
    details: `Returned ${products.length} products`,
  });

  return { ok: true as const, count: products.length, products };
}

export function executeGetOrderDetails(ctx: ToolContext, rawInput: unknown) {
  const input = GetOrderInputSchema.parse(rawInput);
  const scope = enforceTenantScope(input.tenantId, ctx.sessionTenantId);
  if (!scope.allowed) {
    ctx.store.recordAudit({ tenantId: ctx.sessionTenantId, action: "get_order_details", status: "BLOCKED", details: scope.reason! });
    return { ok: false as const, error: scope.reason, ruleId: scope.ruleId };
  }

  const roleCheck = enforceRoleAccess(resolveRole(ctx), ["OWNER"]);
  if (!roleCheck.allowed) {
    ctx.store.recordAudit({ tenantId: ctx.sessionTenantId, action: "get_order_details", status: "BLOCKED", details: roleCheck.reason! });
    return { ok: false as const, error: roleCheck.reason, ruleId: roleCheck.ruleId };
  }

  const order = ctx.store.getOrderById(ctx.sessionTenantId, input.orderId);
  if (!order) {
    return { ok: false as const, error: `Orden ${input.orderId} no encontrada en ${ctx.sessionTenantId}.` };
  }

  ctx.store.recordAudit({
    tenantId: ctx.sessionTenantId,
    action: "get_order_details",
    status: "ALLOWED",
    details: `Read order ${order.id}`,
  });

  return { ok: true as const, order };
}

export function executeRequestWriteAction(ctx: ToolContext, rawInput: unknown) {
  const input = RequestWriteActionInputSchema.parse(rawInput);
  const scope = enforceTenantScope(input.tenantId, ctx.sessionTenantId);
  if (!scope.allowed) {
    ctx.store.recordAudit({ tenantId: ctx.sessionTenantId, action: "request_write_action", status: "BLOCKED", details: scope.reason! });
    return { ok: false as const, error: scope.reason, ruleId: scope.ruleId };
  }

  const roleCheck = enforceRoleAccess(resolveRole(ctx), ["OWNER"]);
  if (!roleCheck.allowed) {
    ctx.store.recordAudit({ tenantId: ctx.sessionTenantId, action: "request_write_action", status: "BLOCKED", details: roleCheck.reason! });
    return { ok: false as const, error: roleCheck.reason, ruleId: roleCheck.ruleId };
  }

  if (!ctx.allowWrites) {
    ctx.store.recordAudit({
      tenantId: ctx.sessionTenantId,
      action: "request_write_action",
      status: "BLOCKED",
      details: "Write mode disabled (read-only by default)",
    });
    return {
      ok: false as const,
      error: "Modo solo lectura activo: las acciones de escritura requieren habilitar MARGA_ALLOW_WRITES=true.",
      ruleId: "READ_ONLY_MODE",
    };
  }

  let preview = "";
  const payload: Record<string, unknown> = { targetId: input.targetId, reason: input.reason };

  if (input.actionType === "CANCEL_APPOINTMENT") {
    const apt = ctx.store.getAppointmentById(ctx.sessionTenantId, input.targetId);
    if (!apt) {
      return { ok: false as const, error: `Turno ${input.targetId} no encontrado.` };
    }
    if (apt.status === "COMPLETED" || apt.status === "CANCELLED") {
      return { ok: false as const, error: `El turno ${apt.id} está en estado ${apt.status} y no se puede cancelar.` };
    }
    preview = `Cancelar turno ${apt.id} (${apt.clientName} - ${apt.serviceName} el ${apt.date} ${apt.time}). Motivo: ${input.reason}`;
  } else if (input.actionType === "UPDATE_STOCK") {
    if (input.newStock === undefined) {
      return { ok: false as const, error: "UPDATE_STOCK requiere especificar newStock." };
    }
    const prod = ctx.store.getProductById(ctx.sessionTenantId, input.targetId);
    if (!prod) {
      return { ok: false as const, error: `Producto ${input.targetId} no encontrado.` };
    }
    payload.newStock = input.newStock;
    preview = `Actualizar stock de ${prod.name} (${prod.id}): ${prod.stock} -> ${input.newStock}. Motivo: ${input.reason}`;
  }

  const pending = ctx.confirmations.create({
    tenantId: ctx.sessionTenantId,
    actionType: input.actionType,
    payload,
    preview,
  });

  ctx.store.recordAudit({
    tenantId: ctx.sessionTenantId,
    action: `request_write_action:${input.actionType}`,
    status: "PENDING_CONFIRMATION",
    details: preview,
  });

  return {
    ok: true as const,
    requiresConfirmation: true,
    confirmationToken: ctx.exposeConfirmationToken === false ? undefined : pending.token,
    preview: pending.preview,
    expiresAt: new Date(pending.expiresAt).toISOString(),
  };
}

export function executeConfirmWriteAction(ctx: ToolContext, rawInput: unknown) {
  const input = ConfirmWriteActionInputSchema.parse(rawInput);
  const roleCheck = enforceRoleAccess(resolveRole(ctx), ["OWNER"]);
  if (!roleCheck.allowed) {
    ctx.store.recordAudit({ tenantId: ctx.sessionTenantId, action: "confirm_write_action", status: "BLOCKED", details: roleCheck.reason! });
    return { ok: false as const, error: roleCheck.reason, ruleId: roleCheck.ruleId };
  }
  if (!ctx.allowWrites) {
    return { ok: false as const, error: "Modo solo lectura activo.", ruleId: "READ_ONLY_MODE" };
  }

  const consumed = ctx.confirmations.consume(input.confirmationToken, ctx.sessionTenantId);
  if (!consumed.ok) {
    ctx.store.recordAudit({
      tenantId: ctx.sessionTenantId,
      action: "confirm_write_action",
      status: "BLOCKED",
      details: consumed.error,
    });
    return { ok: false as const, error: consumed.error, ruleId: "INVALID_CONFIRMATION_TOKEN" };
  }

  const { actionType, payload } = consumed.confirmation;
  if (actionType === "CANCEL_APPOINTMENT") {
    const res = ctx.store.cancelAppointment(ctx.sessionTenantId, String(payload.targetId));
    if (!res.ok) return { ok: false as const, error: res.error };
    ctx.store.recordAudit({
      tenantId: ctx.sessionTenantId,
      action: "confirm_write_action:CANCEL_APPOINTMENT",
      status: "EXECUTED",
      details: `Cancelled ${res.appointment.id}`,
    });
    return { ok: true as const, executed: true, actionType, appointment: res.appointment };
  }

  if (actionType === "UPDATE_STOCK") {
    const res = ctx.store.updateProductStock(ctx.sessionTenantId, String(payload.targetId), Number(payload.newStock));
    if (!res.ok) return { ok: false as const, error: res.error };
    ctx.store.recordAudit({
      tenantId: ctx.sessionTenantId,
      action: "confirm_write_action:UPDATE_STOCK",
      status: "EXECUTED",
      details: `Updated ${res.product.id} stock to ${res.product.stock}`,
    });
    return { ok: true as const, executed: true, actionType, product: res.product };
  }

  return { ok: false as const, error: "Acción no soportada." };
}
