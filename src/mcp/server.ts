import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { MargaBusinessStore } from "../domain/store.js";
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

const sessionTenantId = process.env.MARGA_TENANT_ID ?? "marga-studio";
const allowWrites = process.env.MARGA_ALLOW_WRITES === "true";

const ctx: ToolContext = {
  sessionTenantId,
  allowWrites,
  store: new MargaBusinessStore(),
  confirmations: new ConfirmationManager(),
};

const server = new McpServer({
  name: "marga-mcp-agent",
  version: "1.0.0",
});

server.tool(
  "list_appointments",
  "Lista los turnos del comercio activo filtrados por fecha, estado o profesional (solo lectura, teléfonos enmascarados).",
  ListAppointmentsInputSchema.shape,
  async (args) => ({
    content: [{ type: "text", text: JSON.stringify(executeListAppointments(ctx, args), null, 2) }],
  })
);

server.tool(
  "get_business_metrics",
  "Devuelve métricas clave del comercio activo: facturación de turnos y órdenes, ocupación y alertas de stock bajo.",
  GetMetricsInputSchema.shape,
  async (args) => ({
    content: [{ type: "text", text: JSON.stringify(executeGetBusinessMetrics(ctx, args), null, 2) }],
  })
);

server.tool(
  "search_inventory",
  "Busca productos en el inventario del comercio activo, con opción de filtrar solo stock bajo o sin stock.",
  SearchInventoryInputSchema.shape,
  async (args) => ({
    content: [{ type: "text", text: JSON.stringify(executeSearchInventory(ctx, args), null, 2) }],
  })
);

server.tool(
  "get_order_details",
  "Obtiene el detalle de una orden de compra por ID dentro del comercio activo.",
  GetOrderInputSchema.shape,
  async (args) => ({
    content: [{ type: "text", text: JSON.stringify(executeGetOrderDetails(ctx, args), null, 2) }],
  })
);

server.tool(
  "request_write_action",
  "Fase 1 de escritura segura: valida la operación (cancelar turno o actualizar stock) y genera un token de confirmación de un solo uso con vista previa.",
  RequestWriteActionInputSchema.shape,
  async (args) => ({
    content: [{ type: "text", text: JSON.stringify(executeRequestWriteAction(ctx, args), null, 2) }],
  })
);

server.tool(
  "confirm_write_action",
  "Fase 2 de escritura segura: ejecuta una operación previamente aprobada consumiendo su token de confirmación de un solo uso.",
  ConfirmWriteActionInputSchema.shape,
  async (args) => ({
    content: [{ type: "text", text: JSON.stringify(executeConfirmWriteAction(ctx, args), null, 2) }],
  })
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal MCP server error:", err);
  process.exit(1);
});
