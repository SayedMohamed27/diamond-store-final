// Pure helpers for the admin quick-add expense forms (general, employee,
// ads, shipping/packaging). Shared by the admin app and Node tests.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.StoreExpenseTypes = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const TYPES = ["general", "employee", "ads", "shipping"];
  const LABELS = {
    general: "إضافة مصروف",
    employee: "إضافة الموظف",
    ads: "إضافة مصروف إعلانات",
    shipping: "إضافة مصروف شحن/تغليف"
  };

  function normalizeType(type) {
    return TYPES.includes(type) ? type : "general";
  }

  function upsertEmployee(list, employee, now) {
    const name = String(employee.name || "").trim();
    const role = String(employee.role || "").trim();
    const salary = Number(employee.salary) || 0;
    const next = (Array.isArray(list) ? list : []).map(item => ({ ...item }));
    const existing = next.find(item => item.name === name && (item.role || "") === role);
    if (existing) {
      existing.salary = salary;
      return { list: next, employee: existing };
    }
    const created = {
      id: `emp_${now || Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name,
      role,
      salary
    };
    next.push(created);
    return { list: next, employee: created };
  }

  function removeEmployee(list, id) {
    return (Array.isArray(list) ? list : []).filter(item => item.id !== id);
  }

  function salaryDescription(name, role, monthLabel) {
    const month = monthLabel ? ` (${monthLabel})` : "";
    return `راتب ${name}${role ? " — " + role : ""}${month}`;
  }

  function buildExpensePayload(type, values, today, monthLabel) {
    const v = values || {};
    const kind = normalizeType(type);
    const fallbackDate = today || new Date().toISOString().slice(0, 10);
    const date = v.date || fallbackDate;

    if (kind === "employee") {
      const name = String(v.name || "").trim();
      const role = String(v.role || "").trim();
      const salary = Number(v.salary) || 0;
      if (!name || salary <= 0) return { error: "أدخل اسم الموظف والراتب" };
      const employee = { name, role, salary };
      if (v.recordOnly) return { employee, payload: null };
      return {
        employee,
        payload: {
          expense_date: date,
          category: "salaries",
          description: salaryDescription(name, role, monthLabel),
          amount: salary
        }
      };
    }

    const description = String(v.description || "").trim();
    const amount = Number(v.amount) || 0;
    if (!description || amount <= 0) {
      return {
        error: kind === "ads" ? "أدخل بيان الحملة والمبلغ" : kind === "shipping" ? "أدخل بيان المصروف والمبلغ" : "أدخل بياناً ومبلغاً أكبر من صفر"
      };
    }
    const category = kind === "ads"
      ? "ads"
      : kind === "shipping"
        ? (v.kind === "packaging" ? "packaging" : "shipping")
        : (v.category || "other");
    return {
      payload: { expense_date: date, category, description, amount }
    };
  }

  return { TYPES, LABELS, normalizeType, upsertEmployee, removeEmployee, salaryDescription, buildExpensePayload };
});
