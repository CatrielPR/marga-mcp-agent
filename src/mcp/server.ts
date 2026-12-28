import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { MargaBusinessStore } from "../domain/store.js";
import { UserRole } from "../domain/types.js";
import { ConfirmationManager } from "../security/confirmation.js";
import {
  ConfirmWriteActionInputSchema,
  executeConfirmWriteAction,
  executeGetBusinessMetrics,
  executeGetOrderDetails,
  executeListAppointments,
  executeRequestWriteAction,
  executeSearchInventory,
  GetMetricsInputSchema,
  GetOrderInputSchema,
  ListAppointmentsInputSchema,
  RequestWriteActionInputSchema,
  SearchInventoryInputSchema,
  ToolContext,
} from "../tools/margaTools.js";

function parseRole(raw: string | undefined): UserRole {
  const normalized = (raw ?? "OWNER").trim().toUpperCase();
  if (normalized === "OWNER" || normalized === "STAFF" || normalized === "CLIENT") {
    return normalized;
  }
  // Fail-closed to least privilege when env var is invalid
  return "CLIENT";
}

const sessionTenantId = process.env.MARGA_TENANT_ID ?? "marga-studio";
const role = parseRole(process.env.MARGA_ROLE);
const allowWrites = process.env.MARGA_ALLOW_WRITES === "true" && role === "OWNER";
// Never let an LLM self-confirm its own writes unless explicitly opted in for controlled dev testing
const exposeConfirmTool = process.env.MARGA_EXPOSE_CONFIRM_TOOL === "true";

const ctx: ToolContext = {
  sessionTenantId,
  role,
  staffNameFilter: process.env.MARGA_STAFF_NAME?.trim() || undefined,
  allowWrites,
  exposeConfirmationToken: exposeConfirmTool,
  store: new MargaBusinessStore(),
  confirmations: new ConfirmationManager(),
};

function safeJsonResponse(fn: () => unknown) {
  try {
    return {
      content: [{ type: "text" as const, text: JSON.stringify(fn(), null, 2) }],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error de validación o ejecución.";
    return {
      isError: true,
      content: [{ type: "text" as const, text: JSON.stringify({ ok: false, error: message }) }],
    };
  }
}

const server = new McpServer({
  name: "marga-mcp-agent",
  version: "1.1.0",
});

// Expose tools strictly according to authenticated role (least privilege)
if (role === "OWNER" || role === "STAFF") {
  server.tool(
    "list_appointments",
    "Lista los turnos del comercio activo filtrados por fecha, estado o profesional (solo lectura, teléfonos enmascarados).",
    ListAppointmentsInputSchema.shape,
    async (args) => safeJsonResponse(() => executeListAppointments(ctx, args))
  );

  server.tool(
    "search_inventory",
    "Busca productos en el inventario del comercio activo, con opción de filtrar solo stock bajo o sin stock.",
    SearchInventoryInputSchema.shape,
    async (args) => safeJsonResponse(() => executeSearchInventory(ctx, args))
  );
}

if (role === "OWNER") {
  server.tool(
    "get_business_metrics",
    "Devuelve métricas clave del comercio activo: facturación de turnos y órdenes, ocupación y alertas de stock bajo.",
    GetMetricsInputSchema.shape,
    async (args) => safeJsonResponse(() => executeGetBusinessMetrics(ctx, args))
  );

  server.tool(
    "get_order_details",
    "Obtiene el detalle de una orden de compra por ID dentro del comercio activo.",
    GetOrderInputSchema.shape,
    async (args) => safeJsonResponse(() => executeGetOrderDetails(ctx, args))
  );

  server.tool(
    "request_write_action",
    "Fase 1 de escritura segura: valida la operación (cancelar turno o actualizar stock) y deja una vista previa pendiente de confirmación humana.",
    RequestWriteActionInputSchema.shape,
    async (args) => safeJsonResponse(() => {
      const res = executeRequestWriteAction(ctx, args);
      if (res.ok && !exposeConfirmTool) {
        return {
          ok: true,
          requiresConfirmation: true,
          preview: res.preview,
          expiresAt: res.expiresAt,
          message: "Acción preparada. La confirmación debe ejecutarla una persona desde el canal verificado.",
        };
      }
      return res;
    })
  );

  if (exposeConfirmTool) {
    server.tool(
      "confirm_write_action",
      "Fase 2 de escritura segura (solo entornos controlados): consume un token de confirmación de un solo uso.",
      ConfirmWriteActionInputSchema.shape,
      async (args) => safeJsonResponse(() => executeConfirmWriteAction(ctx, args))
    );
  }
}

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal MCP server error:", err);
  process.exit(1);
});
