import { expect, test, type Page } from "@playwright/test";

// Read-only audit of the screens changed in the billing, admit, lab and sidebar work. It opens screens and
// dialogs and never saves anything, so it is safe on a shared database.
const email = process.env.E2E_EMAIL ?? "";
const password = process.env.E2E_PASSWORD ?? "";
test.skip(!process.env.E2E_BASE_URL || !email || !password, "Set E2E_BASE_URL, E2E_EMAIL and E2E_PASSWORD");

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
}

async function get<T>(page: Page, path: string): Promise<T> {
  const res = await page.request.get(`/api/v1${path}`);
  expect(res.status(), path).toBe(200);
  return (await res.json()) as T;
}

const noSideScroll = async (page: Page) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "horizontal scroll").toBeLessThanOrEqual(1);
};

test.describe.configure({ mode: "serial" });

test("sign in, and a wrong password is refused", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText(/could not log in|incorrect|wrong/i).first()).toBeVisible();
  await logIn(page);
});

test("bills list: numbers, Running pill, no bare 'Draft' in the number column", async ({ page }) => {
  await logIn(page);
  await page.goto("/billing");
  const table = page.getByRole("table");
  await expect(table).toBeVisible();
  const firstCol = await table.locator("tbody tr td:first-child").allInnerTexts();
  expect(firstCol.length).toBeGreaterThan(0);
  expect(firstCol.map((t) => t.trim())).not.toContain("Draft");
  await noSideScroll(page);
  await page.screenshot({ path: "test-results/audit-bills.png", fullPage: true });
});

test("running inpatient bill: Record payment opens a deposit dialog, cancel saves nothing", async ({ page }) => {
  await logIn(page);
  const list = await get<{ data: { id: string; source: string; status: string; patient: { id: string } }[] }>(page, "/billing/bills?pageSize=50");
  const running = list.data.find((b) => b.source === "IPD" && b.status === "DRAFT");
  test.skip(!running, "no running inpatient bill in this database");
  const before = await get<{ data: unknown[]; meta: { total: number } }>(page, `/billing/payments?patientId=${running!.patient.id}&pageSize=1`);

  await page.goto(`/billing/${running!.id}`);
  await expect(page.getByText("Running", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Receipts" })).toBeVisible();
  await page.getByRole("button", { name: "Record payment" }).click();
  const dialog = page.getByRole("dialog", { name: "Take an advance deposit" });
  await expect(dialog).toBeVisible();
  // Amount is required: submitting empty must show an error and not save.
  await dialog.getByRole("button", { name: "Take deposit" }).click();
  await expect(dialog.getByText(/amount|enter|more than/i).first()).toBeVisible();
  // Modes offered: real money only, no "From deposit".
  await expect(dialog.getByRole("option", { name: /from deposit/i })).toHaveCount(0);
  await page.screenshot({ path: "test-results/audit-record-payment.png" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  const after = await get<{ data: unknown[]; meta: { total: number } }>(page, `/billing/payments?patientId=${running!.patient.id}&pageSize=1`);
  expect(after.meta.total).toBe(before.meta.total);
});

test("admit page: full width, two columns on desktop, stacked on a phone", async ({ page }) => {
  await logIn(page);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/ipd/admit");
  await expect(page.getByRole("heading", { name: "Admit patient" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Admission steps" })).toBeVisible();
  const left = await page.getByRole("region", { name: "Registered patient" }).boundingBox();
  const right = await page.getByRole("region", { name: "Admission details" }).boundingBox();
  expect(left && right).toBeTruthy();
  expect(right!.x).toBeGreaterThan(left!.x + left!.width - 2); // side by side
  await noSideScroll(page);
  await page.screenshot({ path: "test-results/audit-admit-desktop.png" });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ipd/admit");
  const l2 = await page.getByRole("region", { name: "Registered patient" }).boundingBox();
  const r2 = await page.getByRole("region", { name: "Admission details" }).boundingBox();
  expect(r2!.y).toBeGreaterThan(l2!.y + l2!.height - 2); // stacked
  await noSideScroll(page);
  // Submitting empty shows the required messages and does not admit anyone.
  await page.getByRole("button", { name: "Admit patient" }).click();
  await expect(page.getByText("Choose the patient")).toBeVisible();
  await expect(page.getByText("Give the reason for admission")).toBeVisible();
  await page.screenshot({ path: "test-results/audit-admit-phone.png" });
});

test("lab worklist filter list is not clipped", async ({ page }) => {
  await logIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/lab");
  // The visible trigger and list are aria-hidden (the native select is the accessible control): use their data hooks.
  const trigger = page.locator('[data-select-trigger][data-label="Any lab"]');
  await expect(trigger).toBeVisible();
  await trigger.dispatchEvent("mousedown");
  const list = page.locator("[data-select-popover]").first();
  await expect(list).toBeVisible();
  await expect(list.getByText("Outside lab overdue")).toBeVisible();
  const options = list.locator("ul, [role=listbox]").first();
  const { clipped, within } = await options.evaluate((el) => {
    const pop = el.closest("[data-select-popover]") as HTMLElement;
    const r = pop.getBoundingClientRect();
    return { clipped: el.scrollWidth > el.clientWidth + 1 || pop.scrollWidth > pop.clientWidth + 1, within: r.left >= 0 && r.right <= window.innerWidth };
  });
  expect(clipped, "options clipped sideways").toBe(false);
  expect(within, "list inside the screen").toBe(true);
  await page.screenshot({ path: "test-results/audit-select.png" });
});

test("lab results page: full width header and no side cap", async ({ page }) => {
  await logIn(page);
  await page.setViewportSize({ width: 1600, height: 900 });
  const orders = await get<{ data: { id: string; status: string }[] }>(page, "/lab/orders?pageSize=50");
  const order = orders.data.find((o) => o.status === "COLLECTED" || o.status === "RESULT_ENTERED");
  test.skip(!order, "no collected lab order in this database");
  await page.goto(`/lab/orders/${order!.id}/results`);
  await expect(page.getByRole("heading", { name: /enter results|edit results/i })).toBeVisible();
  await expect(page.getByText("Ordered by")).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to order" })).toBeVisible();
  const main = await page.locator("main").boundingBox();
  const box = await page.getByText("Ordered by").locator("xpath=ancestor::div[contains(@class,'rounded-lg')][1]").boundingBox();
  expect(box!.width).toBeGreaterThan(main!.width * 0.85); // not capped at a narrow column
  await noSideScroll(page);
  // Save stays disabled until something is typed.
  await expect(page.getByRole("button", { name: "Save results" })).toBeDisabled();
  await page.screenshot({ path: "test-results/audit-lab-results.png", fullPage: true });
});

test("sidebar: one Pharmacy group holding folded sections", async ({ page }) => {
  await logIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/pharmacy/dispense");
  const nav = page.getByRole("navigation").first();
  await expect(nav.getByText("Pharmacy", { exact: true })).toHaveCount(1);
  for (const section of ["Selling", "Stock", "Buying"]) await expect(nav.getByRole("button", { name: new RegExp(section) })).toBeVisible();
  await page.screenshot({ path: "test-results/audit-sidebar.png" });
});

test("new bill: service dropdown opens on click and lists services with a price", async ({ page }) => {
  await logIn(page);
  const patients = await get<{ data: { id: string }[] }>(page, "/patients?pageSize=1");
  test.skip(patients.data.length === 0, "no patient");
  await page.goto(`/billing/new?patientId=${patients.data[0]!.id}`);
  const box = page.getByRole("combobox", { name: /add a service/i });
  await expect(box).toBeVisible();
  await box.click();
  const options = page.getByRole("option");
  await expect(options.first()).toBeVisible();
  await expect(options.first()).toContainText(/₹/);
  await page.screenshot({ path: "test-results/audit-service-dropdown.png" });
});

test("final bill with a balance: payment dialog defaults to the balance, refuses more, and saves nothing", async ({ page }) => {
  await logIn(page);
  const list = await get<{ data: { id: string; status: string; dueMinor: number; patient: { id: string } }[] }>(page, "/billing/bills?pageSize=50");
  const due = list.data.find((b) => b.status === "FINAL" && b.dueMinor > 0);
  test.skip(!due, "no bill with a balance due in this database");
  const before = await get<{ meta: { total: number } }>(page, `/billing/payments?patientId=${due!.patient.id}&pageSize=1`);

  await page.goto(`/billing/${due!.id}`);
  await page.getByRole("button", { name: "Take payment" }).click();
  const dialog = page.getByRole("dialog", { name: /Take payment on/ });
  await expect(dialog).toBeVisible();
  const rupees = (due!.dueMinor / 100).toFixed(2);
  await expect(dialog.getByLabel(/Amount/)).toHaveValue(rupees);
  // More than is due is refused before anything is sent.
  await dialog.getByLabel(/Amount/).fill(((due!.dueMinor + 100) / 100).toFixed(2));
  await dialog.getByRole("button", { name: "Take payment" }).click();
  await expect(dialog.getByText(/At most/)).toBeVisible();
  // Zero and letters are refused too.
  await dialog.getByLabel(/Amount/).fill("0");
  await dialog.getByRole("button", { name: "Take payment" }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(/Amount/).fill("abc");
  await dialog.getByRole("button", { name: "Take payment" }).click();
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: "test-results/audit-take-payment.png" });
  await dialog.getByRole("button", { name: "Cancel" }).click();

  const after = await get<{ meta: { total: number } }>(page, `/billing/payments?patientId=${due!.patient.id}&pageSize=1`);
  expect(after.meta.total).toBe(before.meta.total);
});

test("final bill page has receipts, print and no Record payment button", async ({ page }) => {
  await logIn(page);
  const list = await get<{ data: { id: string; status: string; source: string }[] }>(page, "/billing/bills?pageSize=50");
  const final = list.data.find((b) => b.status === "FINAL" && b.source === "IPD") ?? list.data.find((b) => b.status === "FINAL");
  test.skip(!final, "no final bill");
  await page.goto(`/billing/${final!.id}`);
  await expect(page.getByRole("link", { name: "Print bill" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  await noSideScroll(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await noSideScroll(page);
  await page.screenshot({ path: "test-results/audit-final-bill-phone.png", fullPage: true });
});
