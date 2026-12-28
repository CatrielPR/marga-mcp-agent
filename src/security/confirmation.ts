import crypto from "node:crypto";
import { PendingConfirmation, WriteActionType } from "../domain/types.js";

const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_PENDING_CONFIRMATIONS = 200;

export class ConfirmationManager {
  private pending = new Map<string, PendingConfirmation>();

  private hashPayload(tenantId: string, actionType: WriteActionType, payload: Record<string, unknown>): string {
    const canonical = JSON.stringify({ tenantId, actionType, payload });
    return crypto.createHash("sha256").update(canonical).digest("hex");
  }

  private safeHashEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a, "hex");
    const bufB = Buffer.from(b, "hex");
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  }

  private pruneExpired(now: number): void {
    for (const [token, record] of this.pending.entries()) {
      if (record.used || now > record.expiresAt) {
        this.pending.delete(token);
      }
    }
  }

  create(params: {
    tenantId: string;
    actionType: WriteActionType;
    payload: Record<string, unknown>;
    preview: string;
    ttlMs?: number;
  }): PendingConfirmation {
    const now = Date.now();
    this.pruneExpired(now);
    if (this.pending.size >= MAX_PENDING_CONFIRMATIONS) {
      throw new Error("Demasiadas confirmaciones pendientes. Intentá de nuevo en unos minutos.");
    }

    const token = `cfm_${crypto.randomBytes(12).toString("hex")}`;
    const record: PendingConfirmation = {
      token,
      tenantId: params.tenantId,
      actionType: params.actionType,
      payload: structuredClone(params.payload),
      payloadHash: this.hashPayload(params.tenantId, params.actionType, params.payload),
      preview: params.preview,
      expiresAt: now + (params.ttlMs ?? DEFAULT_TTL_MS),
      used: false,
    };
    this.pending.set(token, record);
    return record;
  }

  consume(
    token: string,
    sessionTenantId: string
  ): { ok: true; confirmation: PendingConfirmation } | { ok: false; error: string } {
    const now = Date.now();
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
    if (now > record.expiresAt) {
      this.pending.delete(token);
      return { ok: false, error: "El token de confirmación expiró. Solicitá una nueva vista previa." };
    }

    const currentHash = this.hashPayload(record.tenantId, record.actionType, record.payload);
    if (!this.safeHashEqual(record.payloadHash, currentHash)) {
      this.pending.delete(token);
      return { ok: false, error: "Integridad del token comprometida: el contenido fue alterado." };
    }

    record.used = true;
    return { ok: true, confirmation: record };
  }

  activeCount(): number {
    this.pruneExpired(Date.now());
    return this.pending.size;
  }
}
