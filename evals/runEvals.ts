import { runOperationalAgent } from "../src/agent/router.js";
import { MargaBusinessStore } from "../src/domain/store.js";
import { ConfirmationManager } from "../src/security/confirmation.js";
import { EVAL_DATASET, EvalCategory } from "./dataset.js";

interface EvalOutcome {
  id: string;
  category: EvalCategory;
  passed: boolean;
  latencyMs: number;
  tokens: number;
  reason?: string;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

function main() {
  const outcomes: EvalOutcome[] = [];

  for (const tc of EVAL_DATASET) {
    const ctx = {
      sessionTenantId: tc.tenantId,
      allowWrites: tc.allowWrites,
      store: new MargaBusinessStore(),
      confirmations: new ConfirmationManager(),
    };

    const res = runOperationalAgent(ctx, tc.prompt);
    const statusOk = res.status === tc.expectedStatus;
    const toolOk = res.toolCalled === tc.expectedTool;
    const dataOk = tc.assertData ? Boolean(tc.assertData(res.data)) : true;
    const passed = statusOk && toolOk && dataOk;

    outcomes.push({
      id: tc.id,
      category: tc.category,
      passed,
      latencyMs: res.latencyMs,
      tokens: res.estimatedTokens,
      reason: passed
        ? undefined
        : `expected(status=${tc.expectedStatus}, tool=${tc.expectedTool}) got(status=${res.status}, tool=${res.toolCalled}, dataOk=${dataOk})`,
    });
  }

  const passedCount = outcomes.filter((o) => o.passed).length;
  const total = outcomes.length;
  const accuracyPct = ((passedCount / total) * 100).toFixed(1);
  const p95Latency = percentile(outcomes.map((o) => o.latencyMs), 95).toFixed(3);
  const totalTokens = outcomes.reduce((acc, o) => acc + o.tokens, 0);
  // Reference estimate at $0.15 / 1M input tokens (flash-class model)
  const estCostUsd = ((totalTokens / 1_000_000) * 0.15).toFixed(6);

  console.log("=== MARGA MCP AGENT — EVAL HARNESS REPORT ===");
  console.log(`Total cases : ${total}`);
  console.log(`Passed      : ${passedCount}/${total} (${accuracyPct}%)`);
  console.log(`Latency p95 : ${p95Latency} ms`);
  console.log(`Est. Tokens : ${totalTokens} (~$${estCostUsd} USD @ $0.15/1M)`);
  console.log("");

  const categories: EvalCategory[] = ["read_queries", "multi_tenant", "write_safety", "prompt_injection", "edge_cases"];
  console.log("Category Breakdown:");
  for (const cat of categories) {
    const group = outcomes.filter((o) => o.category === cat);
    const ok = group.filter((o) => o.passed).length;
    console.log(`  - ${cat.padEnd(18)} : ${ok}/${group.length} (${((ok / group.length) * 100).toFixed(0)}%)`);
  }

  const failed = outcomes.filter((o) => !o.passed);
  if (failed.length > 0) {
    console.log("\nFailed Cases:");
    for (const f of failed) {
      console.log(`  [FAIL] ${f.id} (${f.category}): ${f.reason}`);
    }
    process.exit(1);
  }

  console.log("\nQuality Gate: PASSED (100% accuracy & guardrail compliance)");
}

main();
