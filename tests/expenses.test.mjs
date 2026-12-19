import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const require = createRequire(import.meta.url);
const types = require("../admin-app/expense-types.js");
const TODAY = "2026-12-19";
const MONTH = "ديسمبر 2026";

test("general expense builds a payload with its chosen category", () => {
  const res = types.buildExpensePayload("general", { date: "2026-12-05", category: "rent", description: " إيجار المخزن ", amount: "1500" }, TODAY, MONTH);
  assert.deepEqual(res.payload, { expense_date: "2026-12-05", category: "rent", description: "إيجار المخزن", amount: 1500 });
});

test("general expense rejects an empty description or zero amount", () => {
  assert.ok(types.buildExpensePayload("general", { description: "", amount: "10" }, TODAY).error);
  assert.ok(types.buildExpensePayload("general", { description: "بند", amount: "0" }, TODAY).error);
});

test("ads expense always uses the ads category", () => {
  const res = types.buildExpensePayload("ads", { date: "2026-12-10", description: "حملة فيسبوك", amount: "250" }, TODAY, MONTH);
  assert.equal(res.payload.category, "ads");
  assert.equal(res.payload.expense_date, "2026-12-10");
  assert.equal(res.payload.amount, 250);
});

test("shipping expense switches between shipping and packaging by kind", () => {
  const ship = types.buildExpensePayload("shipping", { kind: "shipping", description: "بوليصة", amount: "80" }, TODAY);
  assert.equal(ship.payload.category, "shipping");
  assert.equal(ship.payload.expense_date, TODAY);
  const pack = types.buildExpensePayload("shipping", { kind: "packaging", description: "كراتين", amount: "120" }, TODAY);
  assert.equal(pack.payload.category, "packaging");
  assert.ok(types.buildExpensePayload("ads", { description: "", amount: "1" }, TODAY).error);
});

test("new employee records a salary expense named after the employee and month", () => {
  const res = types.buildExpensePayload("employee", { date: "2026-12-19", name: " محمد علي ", role: "خدمة العملاء", salary: "4000" }, TODAY, MONTH);
  assert.deepEqual(res.employee, { name: "محمد علي", role: "خدمة العملاء", salary: 4000 });
  assert.deepEqual(res.payload, {
    expense_date: "2026-12-19",
    category: "salaries",
    description: "راتب محمد علي — خدمة العملاء (ديسمبر 2026)",
    amount: 4000
  });
});

test("employee can be saved without recording a salary yet, and needs a name and salary", () => {
  const res = types.buildExpensePayload("employee", { name: "سارة", salary: "3000", recordOnly: true }, TODAY, MONTH);
  assert.equal(res.payload, null);
  assert.equal(res.employee.name, "سارة");
  assert.ok(types.buildExpensePayload("employee", { name: "", salary: "3000" }, TODAY).error);
  assert.ok(types.buildExpensePayload("employee", { name: "سارة", salary: "0" }, TODAY).error);
});

test("employee registry adds once per name+role, updates salary, and can be removed", () => {
  const first = types.upsertEmployee([], { name: "محمد علي", role: "مندوب", salary: 3000 }, 1000);
  assert.equal(first.list.length, 1);
  const updated = types.upsertEmployee(first.list, { name: "محمد علي", role: "مندوب", salary: 3500 }, 1001);
  assert.equal(updated.list.length, 1);
  assert.equal(updated.list[0].salary, 3500);
  const other = types.upsertEmployee(updated.list, { name: "محمد علي", role: "محاسب", salary: 5000 }, 1002);
  assert.equal(other.list.length, 2);
  const removed = types.removeEmployee(other.list, first.employee.id);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].role, "محاسب");
});

test("admin markup offers the four expense types with their fields", () => {
  const html = read("admin-app/index.html");
  for (const type of ["general", "employee", "ads", "shipping"]) {
    assert.match(html, new RegExp(`data-exp-type="${type}"`));
    assert.match(html, new RegExp(`data-exp-pane="${type}"`));
  }
  assert.match(html, /id="expEmpName"/);
  assert.match(html, /id="expEmpSalary"/);
  assert.match(html, /id="expEmpRecordOnly"/);
  assert.match(html, /id="expAdsDescription"/);
  assert.match(html, /id="expShipKind"[\s\S]*value="packaging"/);
  assert.match(html, /id="employeesList"/);
  assert.match(html, /src="expense-types\.js\?v=/);
});

test("admin app wires the expense types module and employee actions", () => {
  const js = read("admin-app/app.js");
  assert.match(js, /ExpenseTypes\.buildExpensePayload/);
  assert.match(js, /ExpenseTypes\.upsertEmployee/);
  assert.match(js, /ExpenseTypes\.removeEmployee/);
  assert.match(js, /emp-pay-btn/);
  assert.doesNotThrow(() => new Function(js));
});
