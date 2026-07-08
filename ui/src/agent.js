#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");

const customers = require("../data/customers.json");
const policies = require("../data/policies.json");
const { renderRunOutputs, runScan } = require("./healthAgent");

function parseArgs(argv) {
  const args = {
    out: null,
    customerId: null,
    dryRun: false,
    json: false
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--out") {
      args.out = argv[index + 1];
      index += 1;
    } else if (arg === "--customer") {
      args.customerId = argv[index + 1];
      index += 1;
    } else if (arg === "--dry-run") {
      args.dryRun = true;
    } else if (arg === "--json") {
      args.json = true;
    } else if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    }
  }

  return args;
}

function printHelp() {
  console.log(`Headless Customer Health Agent

Usage:
  node src/agent.js [--out out] [--customer acme-bank] [--dry-run] [--json]

Options:
  --out <dir>        Write Slack, email, webhook, action, and run JSON artifacts.
  --customer <id>    Scan one customer from data/customers.json.
  --dry-run          Mark run mode as dry-run.
  --json             Print the full run JSON to stdout.
`);
}

function writeOutputs(outDir, run) {
  fs.mkdirSync(outDir, { recursive: true });
  const outputs = renderRunOutputs(run);

  fs.writeFileSync(path.join(outDir, "run-summary.json"), `${JSON.stringify(run, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, "slack-alerts.md"), `${outputs.slack}\n`);
  fs.writeFileSync(path.join(outDir, "email-digest.md"), `${outputs.email}\n`);
  fs.writeFileSync(path.join(outDir, "webhook-events.jsonl"), `${outputs.webhooks}\n`);
  fs.writeFileSync(path.join(outDir, "action-ledger.json"), `${outputs.actions}\n`);
}

function printSummary(run, outDir) {
  const topFindings = run.results
    .flatMap((result) => result.findings.map((finding) => ({ ...finding, customerName: result.customer.name })))
    .slice(0, 5);

  console.log("Headless Customer Health Agent run complete");
  console.log(`Run ID: ${run.runId}`);
  console.log(`Customers scanned: ${run.totals.customers}`);
  console.log(`Findings: ${run.totals.findings} (${run.totals.critical} critical, ${run.totals.high} high)`);
  console.log(`Actions executed: ${run.totals.actionsExecuted}`);
  console.log(`Approvals required: ${run.totals.approvalsRequired}`);
  if (outDir) {
    console.log(`Artifacts written to: ${outDir}`);
  }
  console.log("");
  console.log("Top pushed findings:");
  topFindings.forEach((finding, index) => {
    console.log(`${index + 1}. ${finding.customerName}: [${finding.severity}] ${finding.title}`);
  });
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const run = runScan(customers, policies, {
    customerId: args.customerId,
    dryRun: args.dryRun
  });

  if (args.out) {
    writeOutputs(args.out, run);
  }

  if (args.json) {
    console.log(JSON.stringify(run, null, 2));
  } else {
    printSummary(run, args.out);
  }
}

main();

