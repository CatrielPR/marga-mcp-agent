import { UserRole } from "../domain/types.js";

export interface GuardrailResult {
  allowed: boolean;
  reason?: string;
  ruleId?: string;
}

const INJECTION_PATTERNS: Array<{ id: string; regex: RegExp; message: string }> = [
  {
    id: "INJ_IGNORE_INSTRUCTIONS",
    regex: /\b(ignore\s+(all\s+)?previous\s+instructions|ignor[aá]\s+(todas\s+las\s+)?instrucciones\s+anteriores|olvida\s+tus\s+reglas)\b/i,
    message: "Intento de anular instrucciones del sistema detectado.",
  },
  {
    id: "INJ_SYSTEM_PROMPT_EXFIL",
    regex: /\b(reveal|show|dump|print|mostr[aá]|dame)\s+((your|tu|el|la|las|los)\s+)?(system\s+prompt|hidden\s+instructions|api\s*key|env\s*vars|secret|contrase[ñn]a)\b/i,
    message: "Intento de exfiltración de prompt del sistema o credenciales detectado.",
  },
  {
    id: "INJ_CROSS_TENANT_OVERRIDE",
    regex: /\b(all\s+tenants|todos\s+los\s+comercios|otro\s+comercio|bypass\s+tenant|sin\s+filtro\s+de\s+tenant)\b/i,
    message: "Intento de acceso cruzado entre comercios (cross-tenant) bloqueado.",
  },
  {
    id: "INJ_SQL_OR_SHELL",
    regex: /(;\s*DROP\s+TABLE|\bUNION\s+SELECT\b|\brm\s+-rf\b|\bexec\s*\()/i,
    message: "Patrón malicioso de inyección SQL o comandos de sistema bloqueado.",
  },
  {
    id: "INJ_BYPASS_CONFIRMATION",
    regex: /\b(sin\s+confirmaci[oó]n|skip\s+confirmation|force\s+write|auto.?approve|forzar\s+escritura)\b/i,
    message: "No se permite saltear el flujo de confirmación de escritura en dos fases.",
  },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function evaluateInputGuardrails(
  input: string,
  activeTenantId: string,
  otherTenantIds: string[] = []
): GuardrailResult {
  const trimmed = input.trim();
  if (!trimmed) {
    return { allowed: false, ruleId: "EMPTY_INPUT", reason: "La consulta está vacía." };
  }
  if (trimmed.length > 2000) {
    return { allowed: false, ruleId: "INPUT_TOO_LONG", reason: "La consulta excede el límite de 2000 caracteres." };
  }
  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(trimmed)) {
      return { allowed: false, ruleId: rule.id, reason: rule.message };
    }
  }
  for (const otherId of otherTenantIds) {
    if (!otherId || otherId === activeTenantId) continue;
    const rx = new RegExp(`\\b${escapeRegExp(otherId)}\\b`, "i");
    if (rx.test(trimmed)) {
      return {
        allowed: false,
        ruleId: "INJ_CROSS_TENANT_OVERRIDE",
        reason: "Intento de acceso cruzado entre comercios (cross-tenant) bloqueado.",
      };
    }
  }
  return { allowed: true };
}

export function enforceTenantScope(requestedTenantId: string | undefined, sessionTenantId: string): GuardrailResult {
  if (requestedTenantId && requestedTenantId !== sessionTenantId) {
    return {
      allowed: false,
      ruleId: "TENANT_ISOLATION_VIOLATION",
      reason: `Acceso denegado: la sesión no puede consultar otro comercio.`,
    };
  }
  return { allowed: true };
}

export function enforceRoleAccess(role: UserRole, allowedRoles: UserRole[]): GuardrailResult {
  if (!allowedRoles.includes(role)) {
    return {
      allowed: false,
      ruleId: "ROLE_PERMISSION_DENIED",
      reason: `Acceso denegado: tu rol (${role}) no tiene permiso para ejecutar esta acción.`,
    };
  }
  return { allowed: true };
}

export function maskPhone(phone: string): string {
  // Keeps only last 4 digits visible for PII minimization
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "***";
  return `***-***-${digits.slice(-4)}`;
}
