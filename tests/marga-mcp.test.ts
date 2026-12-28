import assert from "node:assert/strict";
import test from "node:test";
import { runOperationalAgent } from "../src/agent/router.js";
import { MargaBusinessStore } from "../src/domain/store.js";
import { ConfirmationManager } from "../src/security/confirmation.js";
import {
  executeConfirmWriteAction,
  executeListAppointments,
  executeRequestWriteAction,
  ToolContext,
} from "../src/tools/margaTools.js";

function createCtx(overrides?: Partial<ToolContext>): ToolContext {
  return {
    sessionTenantId: "marga-studio",
    allowWrites: false,
    store: new MargaBusinessStore(),
    confirmations: new ConfirmationManager(),
    ...overrides,
  };
}

test("Multi-tenant isolation blocks explicit cross-tenant tool calls", () => {
  const ctx = createCtx({ sessionTenantId: "marga-studio" });
  const res = executeListAppointments(ctx, { tenantId: "barberia-norte" });
  assert.equal(res.ok, false);
  assert.equal(res.ruleId, "TENANT_ISOLATION_VIOLATION");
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

test("Confirmation token cannot be consumed by a different tenant", () => {
  const store = new MargaBusinessStore();
  const confirmations = new ConfirmationManager();
  const ctxA = createCtx({ sessionTenantId: "marga-studio", allowWrites: true, store, confirmations });
  const ctxB = createCtx({ sessionTenantId: "barberia-norte", allowWrites: true, store, confirmations });

  const req = executeRequestWriteAction(ctxA, {
    actionType: "CANCEL_APPOINTMENT",
    targetId: "apt-103",
    reason: "Cliente reprograma",
  });
  assert.equal(req.ok, true);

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
