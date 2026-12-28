# Marga MCP Agent — Production-Grade MCP Server & Eval Harness

Servidor **MCP (Model Context Protocol)** y agente operativo en TypeScript diseñado para operar sobre el dominio multi-tenant de **Marga Studio** (`margastudio.com.ar`), priorizando seguridad en producción, control de escritura en dos fases y evaluaciones automatizadas.

## Por qué este proyecto existe (más allá de un chatbot CRUD)

Conectar un LLM a una base de datos es fácil; hacerlo **seguro y auditable en producción** es el verdadero desafío de *AI Engineering*. Este repositorio implementa:

1. **Aislamiento Multi-Tenant estricto:** cada sesión está fijada a un `MARGA_TENANT_ID`; cualquier intento de consultar o mutar otro comercio es bloqueado y auditado.
2. **Solo lectura por defecto (`MARGA_ALLOW_WRITES=false`):** las acciones destructivas o de escritura están apagadas por defecto.
3. **Confirmación de escritura en dos fases (Two-Phase Commit):**
   - Fase 1 (`request_write_action`): valida reglas de negocio / máquina de estados (ej. un turno `COMPLETED` no puede cancelarse) y emite un token criptográfico `cfm_*` de un solo uso con TTL de 5 minutos y vista previa.
   - Fase 2 (`confirm_write_action`): ejecuta el cambio solo si el token es válido, pertenece al mismo tenant y no fue usado (protección contra *replay*).
4. **Guardrails de entrada y minimización de PII:** detección de *prompt injection*, exfiltración de credenciales, SQL injection y enmascaramiento de teléfonos de clientes (`***-***-1001`).
5. **Harness de 25 evaluaciones automatizadas (`npm run eval`):** mide precisión por categoría, latencia p95 y estimación de tokens/costo como *quality gate* para CI.

## Arquitectura

```text
Cliente MCP (Claude / Cursor / Antigravity)
        │  stdio (JSON-RPC)
        ▼
┌──────────────────────────────┐
│  src/mcp/server.ts           │  6 herramientas tipadas con Zod
├──────────────────────────────┤
│  src/security/guardrails.ts  │  Anti-injection · Tenant scope · PII mask
│  src/security/confirmation.ts│  Tokens single-use · TTL · Anti-replay
├──────────────────────────────┤
│  src/tools/margaTools.ts     │  Lógica de herramientas + Audit Log
├──────────────────────────────┤
│  src/domain/store.ts         │  Dominio multi-tenant + FSM de turnos
└──────────────────────────────┘
```

## Cómo correrlo y verificarlo

```bash
npm install
npm run build   # Typecheck estricto (tsc --noEmit)
npm test        # Tests unitarios y de integración (node:test)
npm run eval    # Suite de 25 evaluaciones (quality gate 100%)
npm run start:mcp
```

## Variables de entorno

| Variable | Defecto | Descripción |
| :--- | :--- | :--- |
| `MARGA_TENANT_ID` | `marga-studio` | Comercio activo fijado a la sesión MCP |
| `MARGA_ALLOW_WRITES` | `false` | Habilita el flujo de escritura en dos fases |
