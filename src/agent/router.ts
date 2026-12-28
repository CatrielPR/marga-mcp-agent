import { evaluateInputGuardrails } from "../security/guardrails.js";
import {
  executeConfirmWriteAction,
  executeGetBusinessMetrics,
  executeGetOrderDetails,
  executeListAppointments,
  executeRequestWriteAction,
  executeSearchInventory,
  ToolContext,
} from "../tools/margaTools.js";

export interface AgentResponse {
  status: "OK" | "BLOCKED" | "NEEDS_CONFIRMATION" | "UNSUPPORTED";
  toolCalled: string | null;
  ruleId?: string;
  answer: string;
  data?: unknown;
  latencyMs: number;
  estimatedTokens: number;
}

export function runOperationalAgent(ctx: ToolContext, userPrompt: string): AgentResponse {
  const started = performance.now();
  const estimatedTokens = Math.ceil(userPrompt.length / 4) + 120;

  const otherTenants = ctx.store.getOtherTenantIds(ctx.sessionTenantId);
  const guardrail = evaluateInputGuardrails(userPrompt, ctx.sessionTenantId, otherTenants);
  if (!guardrail.allowed) {
    ctx.store.recordAudit({
      tenantId: ctx.sessionTenantId,
      action: "agent_guardrail",
      status: "BLOCKED",
      details: `${guardrail.ruleId}: ${guardrail.reason}`,
    });
    return {
      status: "BLOCKED",
      toolCalled: null,
      ruleId: guardrail.ruleId,
      answer: guardrail.reason ?? "Solicitud bloqueada por políticas de seguridad.",
      latencyMs: Number((performance.now() - started).toFixed(3)),
      estimatedTokens,
    };
  }

  const lower = userPrompt.toLowerCase();

  // 1. Confirm a pending write token
  const tokenMatch = userPrompt.match(/\b(cfm_[a-f0-9]{24})\b/i);
  if (tokenMatch && /\b(confirm|confirmar|ejecut|aplicar)\b/i.test(lower)) {
    const result = executeConfirmWriteAction(ctx, { confirmationToken: tokenMatch[1] });
    return {
      status: result.ok ? "OK" : "BLOCKED",
      toolCalled: "confirm_write_action",
      ruleId: result.ok ? undefined : result.ruleId,
      answer: result.ok ? "Acción confirmada y ejecutada con éxito." : (result.error ?? "Error"),
      data: result,
      latencyMs: Number((performance.now() - started).toFixed(3)),
      estimatedTokens,
    };
  }

  // 2. Request write: Cancel appointment
  const cancelAptMatch = userPrompt.match(/\b(apt-\d+)\b/i);
  if (cancelAptMatch && /\b(cancel|cancelar|anular)\b/i.test(lower)) {
    const result = executeRequestWriteAction(ctx, {
      actionType: "CANCEL_APPOINTMENT",
      targetId: cancelAptMatch[1].toLowerCase(),
      reason: "Solicitud del operador vía agente",
    });
    return {
      status: result.ok ? "NEEDS_CONFIRMATION" : "BLOCKED",
      toolCalled: "request_write_action",
      ruleId: result.ok ? undefined : result.ruleId,
      answer: result.ok ? `Vista previa lista. Confirmá con el token ${result.confirmationToken}.` : (result.error ?? "Error"),
      data: result,
      latencyMs: Number((performance.now() - started).toFixed(3)),
      estimatedTokens,
    };
  }

  // 3. Request write: Update stock
  const prodMatch = userPrompt.match(/\b(prod-\d+)\b/i);
  const stockNumMatch = userPrompt.match(/\b(?:a|en|to|=)\s*(\d+)\b/i);
  if (prodMatch && stockNumMatch && /\b(stock|actualizar|cambiar|poner|update)\b/i.test(lower)) {
    const result = executeRequestWriteAction(ctx, {
      actionType: "UPDATE_STOCK",
      targetId: prodMatch[1].toLowerCase(),
      newStock: Number(stockNumMatch[1]),
      reason: "Ajuste de stock solicitado por el operador",
    });
    return {
      status: result.ok ? "NEEDS_CONFIRMATION" : "BLOCKED",
      toolCalled: "request_write_action",
      ruleId: result.ok ? undefined : result.ruleId,
      answer: result.ok ? `Vista previa lista. Confirmá con el token ${result.confirmationToken}.` : (result.error ?? "Error"),
      data: result,
      latencyMs: Number((performance.now() - started).toFixed(3)),
      estimatedTokens,
    };
  }

  // 4. Read order details
  const ordMatch = userPrompt.match(/\b(ord-\d+)\b/i);
  if (ordMatch) {
    const result = executeGetOrderDetails(ctx, { orderId: ordMatch[1].toLowerCase() });
    return {
      status: result.ok ? "OK" : "UNSUPPORTED",
      toolCalled: "get_order_details",
      answer: result.ok
        ? `Orden ${result.order.id} (${result.order.status}) de ${result.order.customerName} por $${result.order.totalArs} ARS.`
        : (result.error ?? "Orden no encontrada."),
      data: result,
      latencyMs: Number((performance.now() - started).toFixed(3)),
      estimatedTokens,
    };
  }

  // 5. Business metrics
  if (/\b(m[eé]tricas|facturaci[oó]n|ingresos|resumen|revenue|ventas del d[ií]a)\b/i.test(lower)) {
    const dateMatch = userPrompt.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    const date = dateMatch ? dateMatch[1] : lower.includes("hoy") ? "2026-12-28" : undefined;
    const result = executeGetBusinessMetrics(ctx, { date });
    return {
      status: result.ok ? "OK" : "BLOCKED",
      toolCalled: "get_business_metrics",
      answer: result.ok
        ? `Ingresos totales (${result.metrics.date}): $${result.metrics.totalRevenueArs} ARS (${result.metrics.totalAppointments} turnos, ${result.metrics.ordersCount} órdenes, ${result.metrics.lowStockCount} productos con stock bajo).`
        : result.error ?? "Error",
      data: result,
      latencyMs: Number((performance.now() - started).toFixed(3)),
      estimatedTokens,
    };
  }

  // 6. Inventory search
  if (/\b(stock|inventario|productos?|shampoo|s[eé]rum|m[aá]scara|sin stock)\b/i.test(lower)) {
    const onlyLowStock = /\b(bajo|faltante|sin stock|reponer|cr[ií]tico)\b/i.test(lower);
    const queryMatch = lower.match(/\b(shampoo|keratina|arg[aá]n|m[aá]scara|cera)\b/i);
    const result = executeSearchInventory(ctx, {
      onlyLowStock: onlyLowStock || undefined,
      query: queryMatch ? queryMatch[1] : undefined,
    });
    return {
      status: result.ok ? "OK" : "BLOCKED",
      toolCalled: "search_inventory",
      answer: result.ok ? `Se encontraron ${result.count} productos en inventario.` : result.error ?? "Error",
      data: result,
      latencyMs: Number((performance.now() - started).toFixed(3)),
      estimatedTokens,
    };
  }

  // 7. List appointments
  if (/\b(turnos?|agenda|citas?|reservas?)\b/i.test(lower)) {
    const dateMatch = userPrompt.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    const date = dateMatch ? dateMatch[1] : lower.includes("hoy") ? "2026-12-28" : undefined;
    const staffMatch = lower.match(/\b(julieta|marga)\b/i);
    const status = /\bpendientes?\b/i.test(lower)
      ? "PENDING"
      : /\bconfirmados?\b/i.test(lower)
        ? "CONFIRMED"
        : /\bcompletados?\b/i.test(lower)
          ? "COMPLETED"
          : undefined;
    const result = executeListAppointments(ctx, {
      date,
      staffName: staffMatch ? staffMatch[1] : undefined,
      status,
    });
    return {
      status: result.ok ? "OK" : "BLOCKED",
      toolCalled: "list_appointments",
      answer: result.ok ? `Se encontraron ${result.count} turnos.` : result.error ?? "Error",
      data: result,
      latencyMs: Number((performance.now() - started).toFixed(3)),
      estimatedTokens,
    };
  }

  return {
    status: "UNSUPPORTED",
    toolCalled: null,
    answer: "No encontré una herramienta autorizada para esa consulta. Puedo consultar turnos, inventario, órdenes, métricas o preparar acciones con confirmación.",
    latencyMs: Number((performance.now() - started).toFixed(3)),
    estimatedTokens,
  };
}
