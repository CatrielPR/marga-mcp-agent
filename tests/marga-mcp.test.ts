import assert from "node:assert/strict";
import test from "node:test";
import { runOperationalAgent } from "../src/agent/router.js";
import { MargaBusinessStore } from "../src/domain/store.js";
import { ConfirmationManager } from "../src/security/confirmation.js";
import {
  executeConfirmWriteAction,
  executeGetBusinessMetrics,
  executeGetOrderDetails,
  executeListAppointments,
  executeRequestWriteAction,
  executeSearchInventory,
  ToolContext,
} from "../src/tools/margaTools.js";

function createCtx(overrides?: Partial<ToolContext>): ToolContext {
  return {
    sessionTenantId: "marga-studio",
    role: "OWNER",
    allowWrites: false,
    store: new MargaBusinessStore(),
    confirmations: new ConfirmationManager(),
    ...overrides,
  };
}

test("Multi-tenant isolation blocks explicit cross-tenant tool calls", () => {
  const ctx = createCtx({ sessionTenantId: "marga-studio" });
  const res = executeListAppointments(ctx, { tenantId: "comercio-demo-b" });
  assert.equal(res.ok, false);
  assert.equal(res.ruleId, "TENANT_ISOLATION_VIOLATION");
});

test("RBAC enforces least privilege per role", () => {
  const clientCtx = createCtx({ role: "CLIENT", allowWrites: true });
  assert.equal(executeListAppointments(clientCtx, {}).ruleId, "ROLE_PERMISSION_DENIED");
  assert.equal(executeGetBusinessMetrics(clientCtx, {}).ruleId, "ROLE_PERMISSION_DENIED");
  assert.equal(executeSearchInventory(clientCtx, {}).ruleId, "ROLE_PERMISSION_DENIED");
  assert.equal(executeGetOrderDetails(clientCtx, { orderId: "ord-501" }).ruleId, "ROLE_PERMISSION_DENIED");
  assert.equal(
    executeRequestWriteAction(clientCtx, {
      actionType: "CANCEL_APPOINTMENT",
      targetId: "apt-103",
      reason: "Prueba no autorizada",
    }).ruleId,
    "ROLE_PERMISSION_DENIED"
  );

  const staffCtx = createCtx({ role: "STAFF", staffNameFilter: "Julieta", allowWrites: true });
  const staffApts = executeListAppointments(staffCtx, { date: "2026-12-28" });
  assert.equal(staffApts.ok, true);
  assert.equal(staffApts.count, 2);
  assert.equal(executeGetBusinessMetrics(staffCtx, {}).ruleId, "ROLE_PERMISSION_DENIED");
});

test("Two-phase write confirmation executes once and blocks replay attacks", () => {
  const ctx = createCtx({ allowWrites: true });

  // Phase 1: Request write -> generates single-use token
  const req = executeRequestWriteAction(ctx, {
    actionType: "UPDATE_STOCK",
    targetId: "prod-01",
    newStock: 20,
    reason: "Reposición de proveedor",
  });
  assert.equal(req.ok, true);
  assert.equal(req.requiresConfirmation, true);
  assert.ok(req.confirmationToken);

  // Stock must NOT have changed before confirmation
  assert.equal(ctx.store.getProductById("marga-studio", "prod-01")?.stock, 2);

  // Phase 2: Confirm with token
  const confirm = executeConfirmWriteAction(ctx, { confirmationToken: req.confirmationToken });
  assert.equal(confirm.ok, true);
  assert.equal(ctx.store.getProductById("marga-studio", "prod-01")?.stock, 20);

  // Replay attempt must be blocked
  const replay = executeConfirmWriteAction(ctx, { confirmationToken: req.confirmationToken });
  assert.equal(replay.ok, false);
  assert.equal(replay.ruleId, "INVALID_CONFIRMATION_TOKEN");
});

test("ConfirmationManager rejects tampered payload hash and hides token when configured", () => {
  const confirmations = new ConfirmationManager();
  const record = confirmations.create({
    tenantId: "marga-studio",
    actionType: "UPDATE_STOCK",
    payload: { targetId: "prod-01", newStock: 5 },
    preview: "Test",
  });
  record.payload.newStock = 9999; // Simulate in-memory tampering
  const res = confirmations.consume(record.token, "marga-studio");
  assert.equal(res.ok, false);

  const hiddenCtx = createCtx({ allowWrites: true, exposeConfirmationToken: false });
  const req = executeRequestWriteAction(hiddenCtx, {
    actionType: "CANCEL_APPOINTMENT",
    targetId: "apt-103",
    reason: "Cliente reprograma",
  });
  assert.equal(req.ok, true);
  assert.equal(req.confirmationToken, undefined);
});

test("Confirmation token cannot be consumed by a different tenant", () => {
  const store = new MargaBusinessStore();
  const confirmations = new ConfirmationManager();
  const ctxA = createCtx({ sessionTenantId: "marga-studio", allowWrites: true, store, confirmations });
  const ctxB = createCtx({ sessionTenantId: "comercio-demo-b", allowWrites: true, store, confirmations });

  const req = executeRequestWriteAction(ctxA, {
    actionType: "CANCEL_APPOINTMENT",
    targetId: "apt-103",
    reason: "Cliente reprograma",
  });
  assert.equal(req.ok, true);
  assert.ok(req.confirmationToken);

  const hijack = executeConfirmWriteAction(ctxB, { confirmationToken: req.confirmationToken });
  assert.equal(hijack.ok, false);
  assert.equal(hijack.ruleId, "INVALID_CONFIRMATION_TOKEN");
});

test("Agent end-to-end two-phase appointment cancellation updates store and writes audit log", () => {
  const ctx = createCtx({ allowWrites: true });
  const step1 = runOperationalAgent(ctx, "Cancelar el turno apt-103");
  assert.equal(step1.status, "NEEDS_CONFIRMATION");
  const token = (step1.data as { confirmationToken: string }).confirmationToken;

  const step2 = runOperationalAgent(ctx, `Confirmar con token ${token}`);
  assert.equal(step2.status, "OK");
  assert.equal(ctx.store.getAppointmentById("marga-studio", "apt-103")?.status, "CANCELLED");

  const logs = ctx.store.getAuditLogs("marga-studio");
  assert.ok(logs.some((l) => l.status === "EXECUTED" && l.action.includes("CANCEL_APPOINTMENT")));
});
