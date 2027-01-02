"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { useAdmission, usePatientAdmitted } from "@/features/ipd";
import { PatientPicker, type PickedPatient } from "@/features/patients";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Field, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { formatMoney } from "@/shared/lib/format";
import { toast } from "@/shared/lib/toast";
import { useCreateLabOrder, useLabPackages, useLabTests } from "../hooks/use-lab";
import { LAB_SAMPLE_TYPE_LABELS, type LabPackage, type LabTestSummary } from "../types";
import { PICKER_PAGE_SIZE } from "@/shared/hooks/use-async-picker";
import { returnToFromLocation } from "@/shared/lib/return-to";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";

const noSubscribe = () => () => {};
// Opened from an inpatient stay (returnTo=/ipd/<id>...), the patient is already known.
const admissionInLink = () => /^\/ipd\/([0-9a-f-]{36})/i.exec(returnToFromLocation(""))?.[1] ?? "";

const testDetail = (t: LabTestSummary) => `${LAB_SAMPLE_TYPE_LABELS[t.sampleType]}${t.turnaroundHours ? `, ready in ${t.turnaroundHours} h` : ""}`;

export function WalkInOrderPage() {
  const router = useRouter();

  const admissionId = useSyncExternalStore(noSubscribe, admissionInLink, () => "");
  const { admission } = useAdmission(admissionId);
  // undefined: nobody chosen yet, so the stay's patient if there is one; null: cleared by the user.
  const [chosen, setChosen] = useState<PickedPatient | null>();
  const selectedPatient: PickedPatient | null =
    chosen !== undefined ? chosen : admission ? { id: admission.patientId, fullName: admission.patientName, mrn: admission.uhid } : null;

  // Tests selection state
  // The picked tests themselves, not just ids: the list below shows only what the search finds, and
  // the summary must still count a test picked before the search changed.
  const [pickedTests, setPickedTests] = useState<LabTestSummary[]>([]);
  const selectedTestIds = pickedTests.map((t) => t.id);
  const [testSearch, setTestSearch] = useState("");
  const debouncedTestSearch = useDebouncedValue(testSearch.trim());

  // Tests and packages are read only once a patient is chosen (not when the page opens), 20 at a time,
  // and narrowed by the filter box.
  const picking = !!selectedPatient;
  const testsQuery = useLabTests(
    { page: 1, pageSize: PICKER_PAGE_SIZE, isActive: true, search: debouncedTestSearch || undefined },
    { enabled: picking },
  );

  const packagesQuery = useLabPackages(
    { page: 1, pageSize: PICKER_PAGE_SIZE, isActive: true, search: debouncedTestSearch || undefined },
    { enabled: picking },
  );
  const [selectedPackages, setSelectedPackages] = useState<LabPackage[]>([]);

  const createOrderMutation = useCreateLabOrder();
  const [chosenSource, setSource] = useState<"WALK_IN" | "IPD" | null>(null);
  // An admitted patient's tests go on the running bill unless the desk says otherwise.
  const isAdmitted = usePatientAdmitted(selectedPatient?.id);
  const source: "WALK_IN" | "IPD" = chosenSource ?? (isAdmitted ? "IPD" : "WALK_IN");

  const activeTests = testsQuery.data?.data ?? [];
  const activePackages = packagesQuery.data?.data ?? [];
  // A test inside a chosen package is done and billed with the package, so it is not charged again.
  const inPackage = new Set(selectedPackages.flatMap((p) => p.tests.map((t) => t.testId)));
  const selectedTests = pickedTests.filter((t) => !inPackage.has(t.id));
  const totalMinor =
    selectedPackages.reduce((sum, p) => sum + p.priceMinor, 0) + selectedTests.reduce((sum, t) => sum + Math.round(t.basePrice * 100), 0);
  const nothingChosen = selectedTestIds.length === 0 && selectedPackages.length === 0;

  const samples = [...new Set([...selectedPackages.flatMap((p) => p.tests.map((t) => t.sampleType)), ...selectedTests.map((t) => t.sampleType)])];

  const toggleTest = (test: LabTestSummary) => {
    setPickedTests((prev) => (prev.some((t) => t.id === test.id) ? prev.filter((t) => t.id !== test.id) : [...prev, test]));
  };

  const togglePackage = (pkg: LabPackage) => {
    setSelectedPackages((prev) => (prev.some((p) => p.id === pkg.id) ? prev.filter((p) => p.id !== pkg.id) : [...prev, pkg]));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatient || nothingChosen) return;

    createOrderMutation.mutate(
      {
        patientId: selectedPatient.id,
        source,
        testIds: selectedTests.map((t) => t.id),
        packageIds: selectedPackages.map((p) => p.id),
      },
      {
        onSuccess: (order) => {
          toast(`Lab order placed: ${order.orderNumber}`);
          router.push(returnToFromLocation(`/lab/orders/${order.id}`));
        },
      },
    );
  };

  const removeButton = (label: string, onClick: () => void) => (
    <button type="button" aria-label={`Remove ${label}`} onClick={onClick} className="grid size-7 shrink-0 place-items-center rounded-sm text-ink-muted hover:bg-surface-sunken hover:text-ink">
      <X size={16} aria-hidden />
    </button>
  );
  const rowClass = (on: boolean) => `flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors ${on ? "bg-primary-soft" : "hover:bg-surface-sunken"}`;
  const groupClass = "border-b border-border bg-surface-sunken px-4 py-1.5 text-label font-semibold";

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="New lab order"
        description="Choose the patient, tick the tests, place the order."
        actions={
          <Link href="/lab" className={buttonClass("ghost", "md")}>
            Cancel
          </Link>
        }
      />

      {selectedPatient ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface px-4 py-3">
          <p className="flex flex-wrap items-baseline gap-x-3">
            <span className="text-section-title">{selectedPatient.fullName}</span>
            <span className="font-mono text-label text-ink-muted">{selectedPatient.mrn}</span>
          </p>
          <Button size="sm" variant="secondary" onClick={() => setChosen(null)}>
            Change patient
          </Button>
        </div>
      ) : (
        <PatientPicker title="Who are the tests for?" onPick={setChosen} />
      )}

      {picking && (
        <form onSubmit={handleSubmit} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-labelledby="tests-title" className="overflow-hidden rounded-md border border-border bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
              <h2 id="tests-title" className="text-section-title">
                Tests
              </h2>
              <input
                type="search"
                value={testSearch}
                onChange={(e) => setTestSearch(e.target.value)}
                placeholder="Filter tests and packages…"
                aria-label="Filter tests and packages"
                className="h-9 w-full rounded-sm border border-border-strong bg-surface px-3 text-label text-ink sm:w-72"
              />
            </div>

            {activePackages.length > 0 && (
              <>
                <h3 className={groupClass}>Packages, one price for several tests</h3>
                <ul aria-label="Lab packages" className="divide-y divide-border border-b border-border">
                  {activePackages.map((pkg) => {
                    const on = selectedPackages.some((p) => p.id === pkg.id);
                    return (
                      <li key={pkg.id}>
                        <label className={rowClass(on)}>
                          <input type="checkbox" checked={on} onChange={() => togglePackage(pkg)} className="size-4 shrink-0 accent-primary" />
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium">{pkg.name}</span>
                            <span className="block text-caption text-ink-muted">{pkg.tests.map((t) => t.name).join(", ")}</span>
                          </span>
                          <span className="font-mono text-label">{formatMoney(pkg.priceMinor)}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                <h3 className={groupClass}>Single tests</h3>
              </>
            )}

            <ul aria-label="Lab tests" className="max-h-[26rem] divide-y divide-border overflow-y-auto">
              {activeTests.map((test) => {
                const covered = inPackage.has(test.id);
                const on = !covered && selectedTestIds.includes(test.id);
                return (
                  <li key={test.id}>
                    <label className={covered ? "flex items-center gap-3 px-4 py-2.5 text-ink-muted" : rowClass(on)}>
                      <input type="checkbox" checked={covered || on} disabled={covered} onChange={() => toggleTest(test)} className="size-4 shrink-0 accent-primary" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{test.name}</span>
                        <span className="block text-caption text-ink-muted">{testDetail(test)}</span>
                      </span>
                      {covered ? <span className="text-caption">In the package</span> : <span className="font-mono text-label">{formatMoney(test.basePrice * 100)}</span>}
                    </label>
                  </li>
                );
              })}
            </ul>
            {testsQuery.isPending && <p className="px-4 py-3 text-label text-ink-muted">Finding tests…</p>}
            {testsQuery.data && activeTests.length === 0 && <p className="px-4 py-3 text-label text-ink-muted">No test matches. Clear the filter to see all.</p>}
            {testsQuery.isError && (
              <div className="p-4">
                <Alert tone="critical" title="Tests could not load">
                  {testsQuery.error.message}
                </Alert>
              </div>
            )}
          </section>

          {/* The request slip: what goes to the lab, what to draw, what it costs. */}
          <aside aria-label="This order" className="flex flex-col gap-4 rounded-md border border-border-strong bg-surface p-4 lg:sticky lg:top-16">
            <h2 className="text-section-title">This order</h2>
            {nothingChosen ? (
              <p className="text-label text-ink-muted">Tick a test or a package and it appears here.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border border-y border-border">
                {selectedPackages.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className="font-mono text-label">{formatMoney(p.priceMinor)}</span>
                    {removeButton(p.name, () => togglePackage(p))}
                  </li>
                ))}
                {selectedTests.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 truncate">{t.name}</span>
                    <span className="font-mono text-label">{formatMoney(t.basePrice * 100)}</span>
                    {removeButton(t.name, () => toggleTest(t))}
                  </li>
                ))}
              </ul>
            )}

            {samples.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-label text-ink-muted">Samples to draw</span>
                <ul className="flex flex-wrap gap-2">
                  {samples.map((t) => (
                    <li key={t} className="rounded-pill border border-primary bg-primary-soft px-3 py-0.5 text-label font-medium">
                      {LAB_SAMPLE_TYPE_LABELS[t]}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex items-baseline justify-between">
              <span className="font-medium">Total</span>
              <span className="font-mono text-page-title" data-testid="walk-in-total">
                {formatMoney(totalMinor)}
              </span>
            </div>

            <Field label="Patient is" htmlFor="lab-source" hint={source === "IPD" ? "Goes on the running bill of the stay." : "A draft bill is made for the billing desk."}>
              <Select id="lab-source" value={source} onChange={(e) => setSource(e.target.value as "WALK_IN" | "IPD")}>
                <option value="WALK_IN">Walk-in</option>
                <option value="IPD">Admitted</option>
              </Select>
            </Field>

            {createOrderMutation.isError && (
              <Alert tone="critical" title="Could not create order">
                {createOrderMutation.error.message}
              </Alert>
            )}

            <Button variant="primary" type="submit" disabled={nothingChosen || createOrderMutation.isPending}>
              {createOrderMutation.isPending ? "Placing order…" : "Place order"}
            </Button>
          </aside>
        </form>
      )}
    </div>
  );
}
