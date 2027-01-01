import { expect, test, type Page } from "@playwright/test";

// Admit with a deposit, sign the summary, see the unpaid discharge refused, take the payment,
// discharge, and the bed goes to cleaning. Needs a login with IPD, billing and patient
// permissions, an active doctor with a login, and a free bed whose type has a room tariff above ₹1.
const email = process.env.E2E_EMAIL ?? "";
const password = process.env.E2E_PASSWORD ?? "";

test.skip(!process.env.E2E_BASE_URL || !email || !password, "Set E2E_BASE_URL, E2E_EMAIL and E2E_PASSWORD");

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function api<T>(page: Page, method: "GET" | "POST", path: string, data?: unknown): Promise<{ status: number; body: T }> {
  const res = await page.request.fetch(`/api/v1${path}`, { method, data });
  return { status: res.status(), body: (await res.json()) as T };
}

test("admit to discharge", async ({ page }) => {
  await logIn(page);

  // A new patient for this run, registered through the API with the browser's login.
  const suffix = Date.now().toString().slice(-8);
  const created = await api<{ data: { id: string; mrn: string; fullName: string } }>(page, "POST", "/patients", {
    firstName: "Eetest",
    lastName: `Admit${suffix}`,
    gender: "FEMALE",
    ageYears: 40,
    phone: `98${suffix}`,
    confirmNotDuplicate: true,
  });
  expect(created.status).toBe(201);
  const patient = created.body.data;

  // Admit with a ₹1 deposit.
  await page.goto("/ipd/admit");
  await page.getByLabel("Find the patient").fill(patient.mrn);
  await page.getByRole("button", { name: new RegExp(patient.fullName) }).click();
  // Bed: first floor with a free bed, then first room, then first free bed.
  await page.getByRole("group", { name: "Floor" }).getByRole("button", { name: /\d+ free/ }).first().click();
  await page.getByRole("button", { name: /\d+ (of \d+ )?free/ }).first().click();
  await page.getByRole("radio", { name: /Free|Available/i }).first().click();
  await page.getByLabel(/Admitting doctor/).selectOption({ index: 1 });
  await page.getByLabel(/Reason for admission/).fill("Observation (end-to-end test)");
  await page.getByLabel(/Advance deposit/).fill("1");
  await page.getByLabel(/Deposit paid by/).selectOption("CASH");
  await page.getByRole("button", { name: "Admit patient" }).click();
  await expect(page.getByLabel("Find the patient")).toBeHidden();

  const list = await api<{ data: { id: string; bedId: string }[] }>(page, "GET", `/ipd/admissions?patientId=${patient.id}`);
  const admissionId = list.body.data[0].id;
  const bedId = list.body.data[0].bedId;

  // The doctor signs the discharge summary.
  await page.goto(`/ipd/${admissionId}`);
  await page.getByRole("tab", { name: "Discharge" }).click();
  await page.getByLabel(/Final diagnosis/).fill("Viral fever");
  await page.getByLabel(/Treatment given/).fill("Fluids and rest");
  await page.getByLabel(/Condition at discharge/).fill("Stable");
  await page.getByRole("button", { name: "Sign summary" }).click();
  await expect(page.getByText("Sign the discharge summary first")).toBeHidden();

  // With the bill unpaid, discharge is refused: on screen without a reason, and by the API.
  await expect(page.getByText(/is still unpaid/)).toBeVisible();
  await page.getByRole("button", { name: "Discharge patient" }).click();
  await expect(page.getByText("Give the reason for clearing the patient with a balance unpaid")).toBeVisible();
  const stay = await api<{ data: { version: number } }>(page, "GET", `/ipd/admissions/${admissionId}`);
  const refused = await api<{ code: string }>(page, "POST", `/ipd/admissions/${admissionId}/discharge`, { version: stay.body.data.version, unpaidReason: null });
  expect(refused.status).toBe(422);
  expect(refused.body.code).toBe("UNPAID_BALANCE");

  // Make the final bill and take the payment at billing.
  await page.getByRole("button", { name: "Make final bill" }).click();
  await expect(page.getByRole("button", { name: "Make final bill" })).toBeHidden();
  await page.getByRole("link", { name: "Open the bill" }).click();
  await page.getByRole("button", { name: "Take payment" }).click();
  const pay = page.getByRole("dialog", { name: /Take payment on/ });
  await pay.getByRole("button", { name: "Take payment" }).click();
  await expect(pay).toBeHidden();

  // Paid: discharge without a reason, and the bed goes to cleaning.
  await page.goto(`/ipd/${admissionId}`);
  await page.getByRole("tab", { name: "Discharge" }).click();
  await expect(page.getByText(/is still unpaid/)).toBeHidden();
  await page.getByRole("button", { name: "Discharge patient" }).click();
  await expect(page.getByText(/^Discharged on/)).toBeVisible();

  const bed = await api<{ data: { status: string } }>(page, "GET", `/beds/${bedId}`);
  expect(bed.body.data.status).toBe("CLEANING");
});
