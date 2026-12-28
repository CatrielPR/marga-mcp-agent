import crypto from "node:crypto";
import { PendingConfirmation, WriteActionType } from "../domain/types.js";

const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 minutes

export class ConfirmationManager {
  private pending = new Map<string, PendingConfirmation>();

  private hashPayload(tenantId: string, actionType: WriteActionType, payload: Record<string, unknown>): string {
    const canonical = JSON.stringify({ tenantId, actionType, payload });
    return crypto.createHash("sha256").update(canonical).digest("hex");
  }

  create(params: {
    tenantId: string;
    actionType: WriteActionType;
    payload: Record<string, unknown>;
    preview: string;
    ttlMs?: number;
  }): PendingConfirmation {
    const token = `cfm_${crypto.randomBytes(12).toString("hex")}`;
    const record: PendingConfirmation = {
      token,
      tenantId: params.tenantId,
      actionType: params.actionType,
      payload: params.payload,
      payloadHash: this.hashPayload(params.tenantId, params.actionType, params.payload),
      preview: params.preview,
      expiresAt: Date.now() + (params.ttlMs ?? DEFAULT_TTL_MS),
      used: false,
    };
    this.pending.set(token, record);
    return record;
  }

  consume(token: string, sessionTenantId: string): { ok: true; confirmation: PendingConfirmation } | { ok: false; error: string } {
    const record = this.pending.get(token);
    if (!record) {
      return { ok: false, error: "Token de confirmación inválido o inexistente." };
    }
    if (record.tenantId !== sessionTenantId) {
      return { ok: false, error: "Token de confirmación pertenece a otro comercio (aislamiento multi-tenant)." };
    }
    if (record.used) {
      return { ok: false, error: "El token de confirmación ya fue utilizado (protección contra replay)." };
    }
    if (Date.now() > record.expiresAt) {
      return { ok: false, error: "El token de confirmación expiró. Solicitá una nueva vista previa." };
    }
    record.used = true;
    return { ok: true, confirmation: record };
  }
}
