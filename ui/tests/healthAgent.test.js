const assert = require("node:assert/strict");
const test = require("node:test");

const customers = require("../data/customers.json");
const policies = require("../data/policies.json");
const { evaluateCustomer, runScan } = require("../src/healthAgent");

test("regulated enterprise MFA gap is detected as a critical pushed finding", () => {
  const customer = customers.find((entry) => entry.id === "acme-bank");
  const result = evaluateCustomer(customer, policies[customer.segment], "2026-07-07T04:30:00.000Z");

  const mfaFinding = result.findings.find((finding) => finding.key === "mfa-gap");
  assert.ok(mfaFinding);
  assert.equal(mfaFinding.severity, "critical");
  assert.equal(mfaFinding.actionIntent, "approval");
});

test("autonomous Salesforce mutations are limited to allowed low-risk fixes", () => {
  const run = runScan(customers, policies);
  const mutations = run.results
    .flatMap((result) => result.actions)
    .filter((action) => action.type === "salesforce-mutation");

  assert.ok(mutations.length > 0);
  assert.ok(mutations.every((action) => action.findingId.endsWith("debug-log-left-on")));
  assert.ok(mutations.every((action) => action.status === "executed"));
});

test("segment policy changes what health means", () => {
  const coral = customers.find((entry) => entry.id === "coral-cloud");
  const asGrowth = evaluateCustomer(coral, policies["growth-commercial"], "2026-07-07T04:30:00.000Z");
  const asRegulated = evaluateCustomer(
    { ...coral, segment: "regulated-enterprise" },
    policies["regulated-enterprise"],
    "2026-07-07T04:30:00.000Z"
  );

  assert.equal(asGrowth.findings.some((finding) => finding.key === "mfa-gap"), false);
  assert.equal(asRegulated.findings.some((finding) => finding.key === "mfa-gap"), true);
  assert.ok(asRegulated.healthScore < asGrowth.healthScore);
});

