"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Keyboard, PauseCircle, PlayCircle, ScanBarcode, Trash2, Volume2, VolumeX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { PatientHeader, PatientPicker, usePatient, type PickedPatient } from "@/features/patients";
import { Alert } from "@/shared/components/alert";
import { StatusPill } from "@/shared/components/status-pill";
import { Button } from "@/shared/components/button";
import { Checkbox, Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate, formatDateTime, formatMoney, minorToInput, parseMoneyToMinor } from "@/shared/lib/format";
import { prefersReducedMotion } from "@/shared/lib/motion";
import { toast } from "@/shared/lib/toast";
import { allergyWarningsOf, formErrorOf, pharmacyApi } from "../api/pharmacy-api";
import { marginWarningsOf, pricingApi } from "../api/pricing-api";
import { safetyWarningsOf } from "../api/safety-api";
import { useCreateSale, useDeleteHeldSale, useHeldSales, useHoldSale, useMedicineDetails, usePharmacySettings, useSubstitutes } from "../hooks/use-pharmacy";
import {
  allergyMatches,
  discountMinorOf,
  issuableBatches,
  priceSaleClient,
  saleFormSchema,
  saleFormToBody,
  type SaleFormValues,
} from "../schemas/pharmacy-schemas";
import { counsellingToBody } from "../schemas/safety-schemas";
import type { PharmacySafetyWarning } from "../safety-types";
import { PAYMENT_MODES, type AllergyWarning, type PaymentMode, type PharmacyHeldSale } from "../types";
import { AllergyOverride, mergeWarnings } from "./allergy-override";
import { MedicinePicker } from "./pickers";
import { PriceListPicker } from "./price-list-picker";
import { PayerToggle } from "./payer-toggle";
import { StoreSelect } from "./store-select";
import { CounsellingFields, SafetyPanel, type LineCounselling } from "./safety-panel";

const SALE_FIELDS = ["note", "allergyOverrideReason", "prescriberName", "prescriberRegistrationNumber", "discountReason", "billDiscountValue"] as const;

const EMPTY_LINE = { medicineId: "", batchId: "", batchOverrideReason: "", quantity: "1", discountMode: "PERCENT" as const, discountValue: "" };

const SOUND_KEY = "pharmacy.scanSound";

// A short beep on a scan, so a cashier looking at the shelf hears that it was taken. Never throws.
function beep() {
  try {
    const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    const audio = new AudioCtor();
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + 0.08);
    osc.onended = () => void audio.close();
  } catch {
    // No sound is fine.
  }
}

const focusScan = () => document.getElementById("sale-barcode-scan")?.focus();

// A counter sale: walk-in, or for a registered patient (then the banner and their allergies show,
// and a medicine that matches an allergy needs a reason). Prices come from the medicine list; the
// server prices the sale again. Keyboard first: F2 scan, F4 pay, F8 hold, F9 held sales, Esc clear.
export function NewSalePage() {
  const canPickPatient = usePermission("patients.read");
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  const [resume, setResume] = useState<PharmacyHeldSale | null>(null);
  const [formKey, setFormKey] = useState(0);
  // Most sales are walk-ins, so the patient search stays folded away until asked for.
  const [finding, setFinding] = useState(false);

  // A held sale put back: its patient, then its lines.
  const onResume = (held: PharmacyHeldSale) => {
    setFinding(false);
    setPatient(held.patientId ? { id: held.patientId, mrn: "", fullName: held.patientName ?? "" } : null);
    setResume(held);
    setFormKey((k) => k + 1);
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="New counter sale" description="Sell medicines to a walk-in customer or a registered patient." />

      {patient ? (
        <div className="flex flex-col gap-2">
          <PatientHeader patientId={patient.id} />
          <div>
            <Button variant="secondary" size="sm" type="button" onClick={() => setPatient(null)}>
              Make it a walk-in sale
            </Button>
          </div>
        </div>
      ) : canPickPatient ? (
        finding ? (
          <div className="flex flex-col gap-2">
            <PatientPicker title="Who is the sale for?" onPick={(p) => { setPatient(p); setFinding(false); }} />
            <div>
              <Button variant="ghost" size="sm" type="button" onClick={() => setFinding(false)}>
                Keep it a walk-in sale
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface px-4 py-3">
            <StatusPill tone="neutral">Walk-in sale</StatusPill>
            <p className="text-label text-ink-muted">No patient on this bill. Add one to see allergies and keep the sale in their record.</p>
            <Button variant="secondary" size="sm" type="button" className="ml-auto" onClick={() => setFinding(true)}>
              Find a registered patient
            </Button>
          </div>
        )
      ) : null}

      {patient ? (
        <PatientSaleForm key={formKey} patientId={patient.id} resume={resume} onResume={onResume} />
      ) : (
        <SaleForm key={formKey} patientId="" allergies={[]} resume={resume} onResume={onResume} />
      )}
    </div>
  );
}

function PatientSaleForm({ patientId, resume, onResume }: { patientId: string; resume: PharmacyHeldSale | null; onResume: (h: PharmacyHeldSale) => void }) {
  const record = usePatient(patientId);
  return <SaleForm patientId={patientId} allergies={record.data?.allergies.map((a) => a.allergen) ?? []} resume={resume} onResume={onResume} />;
}

type PayRow = { mode: PaymentMode; amount: string; reference: string };

function SaleForm({ patientId, allergies, resume, onResume }: { patientId: string; allergies: string[]; resume: PharmacyHeldSale | null; onResume: (h: PharmacyHeldSale) => void }) {
  const router = useRouter();
  const createSale = useCreateSale();
  const holdSale = useHoldSale();
  const deleteHeld = useDeleteHeldSale();
  const settings = usePharmacySettings();
  const canDiscount = usePermission("pharmacy.discount.apply");
  const [billPayer, setBillPayer] = useState(false);
  const [storeId, setStoreId] = useState("");
  // A walk-in sale on account to a corporate client: nothing is paid at the counter.
  const [onAccount, setOnAccount] = useState(false);
  const [client, setClient] = useState({ name: "", due: "", reference: "" });
  const [apiWarnings, setApiWarnings] = useState<AllergyWarning[] | null>(null);
  const [safetyApi, setSafetyApi] = useState<PharmacySafetyWarning[] | null>(null);
  const [safetyReason, setSafetyReason] = useState("");
  // Price list for the sale, and the reason asked for when a line sells below the margin floor.
  const [priceListId, setPriceListId] = useState("");
  const [marginWarn, setMarginWarn] = useState<string[] | null>(null);
  const [marginReason, setMarginReason] = useState("");
  const [marginError, setMarginError] = useState<string | undefined>();
  const [safetyError, setSafetyError] = useState<string | undefined>();
  const [counselling, setCounselling] = useState<Record<string, LineCounselling>>({});
  const [scanCode, setScanCode] = useState("");
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [showHeld, setShowHeld] = useState(false);
  const [sound, setSound] = useState(false);
  const [split, setSplit] = useState(false);
  const [payMode, setPayMode] = useState<PaymentMode>("CASH");
  const [payRows, setPayRows] = useState<PayRow[]>([
    { mode: "CASH", amount: "", reference: "" },
    { mode: "UPI", amount: "", reference: "" },
  ]);
  const [reference, setReference] = useState("");
  const [tendered, setTendered] = useState("");
  const [formError, setFormError] = useState<{ title: string; message: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const resumedItems = resume?.draft.items.map((i) => ({
    medicineId: i.medicineId,
    batchId: i.batchId ?? "",
    batchOverrideReason: "",
    quantity: String(i.quantity),
    discountMode: i.discountMinor ? ("AMOUNT" as const) : ("PERCENT" as const),
    discountValue: i.discountMinor ? minorToInput(i.discountMinor) : i.discountPercent ? String(i.discountPercent) : "",
  }));

  const {
    register,
    control,
    handleSubmit,
    setValue,
    getValues,
    setError,
    formState: { errors },
  } = useForm<SaleFormValues>({
    resolver: zodResolver(saleFormSchema),
    defaultValues: {
      patientId: "",
      note: resume?.draft.note ?? "",
      allergyOverrideReason: "",
      prescriberName: "",
      prescriberRegistrationNumber: "",
      billDiscountMode: resume?.draft.billDiscountMinor ? "AMOUNT" : "PERCENT",
      billDiscountValue: resume?.draft.billDiscountMinor ? minorToInput(resume.draft.billDiscountMinor) : resume?.draft.billDiscountPercent ? String(resume.draft.billDiscountPercent) : "",
      discountReason: resume?.draft.discountReason ?? "",
      items: resumedItems && resumedItems.length > 0 ? resumedItems : [EMPTY_LINE],
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "items" });
  const items = useWatch({ control, name: "items" });
  const billDiscountMode = useWatch({ control, name: "billDiscountMode" });
  const billDiscountValue = useWatch({ control, name: "billDiscountValue" });
  const details = useMedicineDetails(items.map((i) => i.medicineId));

  // The sound preference is remembered per browser; off for people who asked for less motion.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SOUND_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSound(saved === null ? !prefersReducedMotion() : saved === "1");
    } catch {
      setSound(false);
    }
  }, []);
  useEffect(() => {
    focusScan();
  }, []);

  // A held sale that was put back is gone from the held list.
  const resumedId = resume?.id;
  useEffect(() => {
    if (resumedId) deleteHeld.mutate(resumedId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumedId]);

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    try {
      window.localStorage.setItem(SOUND_KEY, next ? "1" : "0");
    } catch {
      // Not remembered; still works for this visit.
    }
  };

  const localWarnings: AllergyWarning[] = items.flatMap((line) => {
    const detail = details[line.medicineId];
    const allergens = detail ? allergyMatches(allergies, detail) : [];
    return detail && allergens.length > 0 ? [{ medicineId: detail.id, medicine: detail.name, allergens }] : [];
  });
  const warnings = patientId ? mergeWarnings(localWarnings, apiWarnings) : [];
  const hasScheduled = items.some((line) => details[line.medicineId]?.schedule);

  // The running total, priced like the server (line discounts, then the bill discount, then GST).
  const priced = items.flatMap((line) => {
    const detail = details[line.medicineId];
    const qty = Number(line.quantity);
    if (!detail || !Number.isInteger(qty) || qty <= 0) return [];
    const grossMinor = qty * detail.priceMinor;
    return [{ grossMinor, lineDiscountMinor: discountMinorOf(grossMinor, line.discountMode, line.discountValue), taxPercent: detail.taxPercent }];
  });
  const afterLines = priced.reduce((a, l) => a + l.grossMinor - l.lineDiscountMinor, 0);
  const billWanted = billDiscountValue ? discountMinorOf(afterLines, billDiscountMode, billDiscountValue) : 0;
  const totals = priceSaleClient(priced, billWanted);
  const walkIn = !patientId;
  const payableMinor = walkIn ? totals.roundedMinor : totals.totalMinor;
  const roundOffMinor = walkIn ? totals.roundedMinor - totals.totalMinor : 0;
  const discountPercentNow = totals.grossMinor > 0 ? (totals.discountMinor * 100) / totals.grossMinor : 0;
  const maxDiscount = settings.data?.maxDiscountPercent ?? 10;
  const overLimit = discountPercentNow > maxDiscount;

  const splitPaidMinor = payRows.reduce((a, r) => a + (parseMoneyToMinor(r.amount) ?? 0), 0);
  const tenderedMinor = tendered ? parseMoneyToMinor(tendered) : null;
  const cashDueMinor = split ? payRows.filter((r) => r.mode === "CASH").reduce((a, r) => a + (parseMoneyToMinor(r.amount) ?? 0), 0) : payMode === "CASH" ? payableMinor : 0;
  const changeDueMinor = tenderedMinor !== null && cashDueMinor > 0 && tenderedMinor >= cashDueMinor ? tenderedMinor - cashDueMinor : 0;

  const addScannedLine = (medicineId: string, batchId: string, label: string) => {
    // The same batch scanned again adds one to its line.
    const existingIdx = items.findIndex((i) => i.medicineId === medicineId && (i.batchId === batchId || !i.batchId));
    if (existingIdx >= 0) {
      const currentQty = Number(items[existingIdx]?.quantity) || 0;
      setValue(`items.${existingIdx}.batchId`, batchId, { shouldDirty: true });
      setValue(`items.${existingIdx}.quantity`, String(currentQty + 1), { shouldDirty: true });
    } else {
      const blankIdx = items.findIndex((i) => !i.medicineId);
      if (blankIdx >= 0) {
        setValue(`items.${blankIdx}.medicineId`, medicineId, { shouldDirty: true });
        setValue(`items.${blankIdx}.batchId`, batchId, { shouldDirty: true });
        setValue(`items.${blankIdx}.quantity`, "1", { shouldDirty: true });
      } else {
        append({ ...EMPTY_LINE, medicineId, batchId });
      }
    }
    toast(`Added ${label}`);
    if (sound) beep();
    focusScan();
  };

  const handleScanLookup = async () => {
    const term = scanCode.trim();
    if (!term || scanning) return;
    setScanning(true);
    setScanStatus(null);
    try {
      // A medicine barcode, or a batch number, answers in one call. Anything else (a code typed
      // by hand, a name, or a lookup that fails) falls through to the search below.
      const found = await pricingApi.barcode(term).catch(() => null);
      const match = found?.matches[0];
      if (match) {
        if (found.matches.length > 1) {
          setScanStatus(`${found.matches.length} medicines have batch "${term}". Scan the medicine's own barcode or search by name.`);
          return;
        }
        const sellable = match.batches.find((b) => b.status === "ACTIVE" && !b.isExpired && b.quantity > 0);
        const wanted = match.matchedBy === "BATCH_NUMBER" ? (match.batches.find((b) => b.batchNumber.toLowerCase() === term.toLowerCase() && b.status === "ACTIVE" && !b.isExpired && b.quantity > 0) ?? sellable) : sellable;
        if (wanted) {
          addScannedLine(match.medicine.id, wanted.id, `${match.medicine.name} (${wanted.batchNumber})`);
          setScanCode("");
          return;
        }
        const blankIdx = items.findIndex((i) => !i.medicineId);
        if (blankIdx >= 0) setValue(`items.${blankIdx}.medicineId`, match.medicine.id, { shouldDirty: true });
        else append({ ...EMPTY_LINE, medicineId: match.medicine.id });
        setScanStatus(`${match.medicine.name} has no stock in date. See the substitutes below.`);
        setScanCode("");
        return;
      }
      const lower = term.toLowerCase();
      const batchPage = await pharmacyApi.listBatches({ page: 1, pageSize: 10, search: term, inStock: true });
      const exactBatch =
        batchPage.data.find((b) => b.batchNumber.toLowerCase() === lower) ??
        batchPage.data.find((b) => b.medicineCode.toLowerCase() === lower) ??
        (batchPage.data.length === 1 ? batchPage.data[0] : undefined);
      if (exactBatch) {
        addScannedLine(exactBatch.medicineId, exactBatch.id, `${exactBatch.medicineName} (${exactBatch.batchNumber})`);
        setScanCode("");
        return;
      }

      const medPage = await pharmacyApi.listMedicines({ page: 1, pageSize: 5, search: term, isActive: true });
      const exactMed = medPage.data.find((m) => m.code.toLowerCase() === lower) ?? (medPage.data.length === 1 ? medPage.data[0] : undefined);
      if (exactMed) {
        const detail = await pharmacyApi.getMedicine(exactMed.id);
        const firstBatch = issuableBatches(detail.batches)[0];
        if (!firstBatch) {
          // Nothing to sell: add the line anyway so the substitutes show under it.
          const blankIdx = items.findIndex((i) => !i.medicineId);
          if (blankIdx >= 0) setValue(`items.${blankIdx}.medicineId`, detail.id, { shouldDirty: true });
          else append({ ...EMPTY_LINE, medicineId: detail.id });
          setScanStatus(`${detail.name} has no stock in date. See the substitutes below.`);
          setScanCode("");
          return;
        }
        addScannedLine(detail.id, firstBatch.id, `${detail.name} (${firstBatch.batchNumber})`);
        setScanCode("");
        return;
      }

      setScanStatus(`No in-stock medicine or batch matched "${term}".`);
    } catch (err) {
      setScanStatus(err instanceof Error ? err.message : "Could not look up scanned code.");
    } finally {
      setScanning(false);
      focusScan();
    }
  };

  const clearSale = () => {
    setScanCode("");
    setScanStatus(null);
    focusScan();
  };

  const holdThis = () => {
    const values = getValues();
    const kept = values.items.filter((i) => i.medicineId && Number(i.quantity) > 0);
    if (kept.length === 0) {
      toast("Add a medicine before holding the sale");
      return;
    }
    const d = values.billDiscountValue ? (values.billDiscountMode === "AMOUNT" ? { billDiscountMinor: parseMoneyToMinor(values.billDiscountValue) ?? undefined } : { billDiscountPercent: Number(values.billDiscountValue) }) : {};
    holdSale.mutate(
      {
        label: `${kept.length} item${kept.length === 1 ? "" : "s"}, ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`,
        patientId: patientId || null,
        draft: {
          note: values.note || null,
          discountReason: values.discountReason || null,
          ...d,
          items: kept.map((i) => ({
            medicineId: i.medicineId,
            medicineName: details[i.medicineId]?.name ?? "Medicine",
            batchId: i.batchId || null,
            quantity: Number(i.quantity),
            ...(i.discountValue ? (i.discountMode === "AMOUNT" ? { discountMinor: parseMoneyToMinor(i.discountValue) ?? 0 } : { discountPercent: Number(i.discountValue) }) : {}),
          })),
        },
      },
      {
        onSuccess: () => {
          toast("Sale held for 24 hours");
          setShowHeld(true);
        },
        onError: (error) => setFormError({ title: "Could not hold the sale", message: error.message }),
      },
    );
  };

  // F-keys: F2 scan, F4 pay, F8 hold, F9 held sales, Esc clears the scan box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        focusScan();
      } else if (e.key === "F4") {
        e.preventDefault();
        formRef.current?.requestSubmit();
      } else if (e.key === "F8") {
        e.preventDefault();
        holdThis();
      } else if (e.key === "F9") {
        e.preventDefault();
        setShowHeld((v) => !v);
      } else if (e.key === "Escape" && document.activeElement?.id === "sale-barcode-scan") {
        clearSale();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    if (warnings.length > 0 && !values.allergyOverrideReason) {
      setError("allergyOverrideReason", { message: "Give the reason to sell anyway" });
      return;
    }
    if (hasScheduled && (!values.prescriberName || !values.prescriberRegistrationNumber)) {
      if (!values.prescriberName) setError("prescriberName", { message: "Enter the prescriber for a scheduled medicine" });
      if (!values.prescriberRegistrationNumber) setError("prescriberRegistrationNumber", { message: "Enter the registration number" });
      return;
    }
    if (safetyApi?.some((w) => w.blocking) && !safetyReason.trim()) {
      setSafetyError("Give the reason to sell anyway");
      return;
    }
    setSafetyError(undefined);
    if (marginWarn && !marginReason.trim()) {
      setMarginError("Give the reason to sell below the margin floor");
      return;
    }
    setMarginError(undefined);
    // A walk-in sale is paid here: one mode for the whole amount, or a split that must add up.
    let payments: { mode: PaymentMode; amountMinor: number; reference: string | null }[] | undefined;
    if (walkIn && onAccount && !client.name.trim()) {
      setFormError({ title: "Name the client", message: "A sale on account needs the client who will be billed." });
      return;
    }
    if (walkIn && !onAccount) {
      if (split) {
        const rows = payRows.map((r) => ({ mode: r.mode, amountMinor: parseMoneyToMinor(r.amount) ?? 0, reference: r.reference || null })).filter((r) => r.amountMinor > 0);
        if (rows.reduce((a, r) => a + r.amountMinor, 0) !== payableMinor) {
          setFormError({ title: "Payments do not match the total", message: `The payments add up to ${formatMoney(splitPaidMinor)} but the sale comes to ${formatMoney(payableMinor)}.` });
          return;
        }
        payments = rows;
      } else {
        payments = [{ mode: payMode, amountMinor: payableMinor, reference: reference || null }];
      }
      if (tenderedMinor !== null && cashDueMinor > 0 && tenderedMinor < cashDueMinor) {
        setFormError({ title: "Cash handed over is too low", message: `The customer gave ${formatMoney(tenderedMinor)} for ${formatMoney(cashDueMinor)} due in cash.` });
        return;
      }
    }
    const body = saleFormToBody({ ...values, patientId });
    createSale.mutate(
      {
        ...body,
        safetyOverrideReason: safetyReason.trim() || null,
        priceListId: priceListId || null,
        marginOverrideReason: marginReason.trim() || null,
        items: body.items.map((i) => ({ ...i, counselling: counsellingToBody(counselling[i.medicineId]) })),
        payer: patientId && billPayer ? {} : null,
        ...(walkIn && !onAccount ? { payments, tenderedMinor: cashDueMinor > 0 ? tenderedMinor : null } : {}),
        ...(walkIn && onAccount ? { credit: { clientName: client.name.trim(), dueDate: client.due || null, reference: client.reference.trim() || null } } : {}),
        storeId: storeId || null,
      },
      {
        onSuccess: (res) => {
          toast(`${res.saleNumber}: sale recorded`);
          router.push(`/pharmacy/sales/${res.id}?print=1`);
        },
        onError: (error) => {
          const fromApi = allergyWarningsOf(error);
          if (fromApi) {
            setApiWarnings(fromApi);
            return;
          }
          const unsafe = safetyWarningsOf(error);
          if (unsafe) {
            setSafetyApi(unsafe);
            return;
          }
          const lowMargin = marginWarningsOf(error);
          if (lowMargin) {
            setMarginWarn(lowMargin.map((w) => (w.medicine ? `${w.medicine}${w.marginPercent === undefined ? "" : ` (${w.marginPercent}% margin)`}` : "A line")));
            return;
          }
          // Lines are sent as typed, so the API's items.N.field paths match the form's.
          const lineFields = values.items.flatMap((_l, i) => [`items.${i}.medicineId`, `items.${i}.batchId`, `items.${i}.batchOverrideReason`, `items.${i}.quantity`, `items.${i}.discountPercent`, `items.${i}.discountMinor`]);
          setFormError(formErrorOf(error, setError, [...SALE_FIELDS, ...lineFields]));
        },
      },
    );
  });

  const heldCount = (useHeldSales().data ?? []).filter((h) => !h.draft.visitId).length;

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-3 rounded-md border border-border bg-surface p-3 sm:p-4">
      {formError && (
        // The button that failed is far below: bring the reason into view.
        <div ref={(el) => el?.scrollIntoView?.({ block: "nearest" })}>
          <Alert tone="critical" title={formError.title}>
            {formError.message}
          </Alert>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2 rounded-md border border-border bg-surface-sunken/50 p-2">
        <div className="min-w-[220px] flex-1">
          <Field label="Scan or search (F2)" htmlFor="sale-barcode-scan">
            <Input
              id="sale-barcode-scan"
              className="font-mono"
              autoComplete="off"
              placeholder="Scan batch # or medicine code, then Enter"
              value={scanCode}
              onChange={(e) => {
                setScanCode(e.target.value);
                if (scanStatus) setScanStatus(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleScanLookup();
                }
              }}
            />
          </Field>
        </div>
        <Button type="button" variant="secondary" onClick={() => void handleScanLookup()} disabled={!scanCode.trim() || scanning}>
          <ScanBarcode size={16} aria-hidden /> {scanning ? "Adding…" : "Add"}
        </Button>
        <Button type="button" variant="secondary" onClick={holdThis} disabled={holdSale.isPending}>
          <PauseCircle size={16} aria-hidden /> Hold (F8)
        </Button>
        <Button type="button" variant="secondary" onClick={() => setShowHeld((v) => !v)}>
          <PlayCircle size={16} aria-hidden /> Held sales (F9){heldCount > 0 ? `: ${heldCount}` : ""}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={toggleSound} aria-pressed={sound}>
          {sound ? <Volume2 size={16} aria-hidden /> : <VolumeX size={16} aria-hidden />} {sound ? "Beep on" : "Beep off"}
        </Button>
        <p className="flex basis-full items-center gap-1 text-caption text-ink-muted">
          <Keyboard size={14} aria-hidden /> F2 scan · F4 take payment · F8 hold · F9 held sales · Esc clears the box
        </p>
        {scanStatus && <p className="basis-full text-caption text-warning">{scanStatus}</p>}
      </div>

      {showHeld && <HeldSalesPanel onResume={(h) => onResume(h)} />}

      <ul aria-label="Sale lines" className="flex flex-col gap-1.5">
        {fields.map((field, idx) => {
          const line = items[idx];
          const detail = details[line?.medicineId ?? ""];
          const batches = detail ? issuableBatches(detail.batches) : [];
          const batch = batches.find((b) => b.id === line?.batchId);
          const qty = Number(line?.quantity);
          const gross = detail && Number.isInteger(qty) && qty > 0 ? qty * detail.priceMinor : null;
          const lineDiscount = gross !== null ? discountMinorOf(gross, line?.discountMode, line?.discountValue) : 0;
          const matches = detail ? allergyMatches(allergies, detail) : [];
          const e = errors.items?.[idx];
          const prefix = `sale-${idx}`;
          const outOfStock = Boolean(detail) && batches.length === 0;
          return (
            <li key={field.id} className="flex flex-col gap-1 rounded-md border border-border px-2 py-1.5">
              <div className="grid items-start gap-2 sm:grid-cols-2 min-[1500px]:grid-cols-[minmax(16rem,3fr)_minmax(10rem,2fr)_72px_auto_96px_auto]">
                <Field label="Medicine" htmlFor={`${prefix}-medicine`} required error={e?.medicineId?.message}>
                  <Controller
                    control={control}
                    name={`items.${idx}.medicineId`}
                    render={({ field: f }) => (
                      <MedicinePicker
                        id={`${prefix}-medicine`}
                        invalid={!!e?.medicineId}
                        selectedLabel={detail?.name}
                        {...f}
                        onChange={(next) => {
                          f.onChange(next);
                          setValue(`items.${idx}.batchId`, "");
                        }}
                      />
                    )}
                  />
                </Field>
                <Field label="Batch" htmlFor={`${prefix}-batch`} error={e?.batchId?.message}>
                  <Select id={`${prefix}-batch`} invalid={!!e?.batchId} className="font-mono" {...register(`items.${idx}.batchId`)}>
                    <option value="">
                      {!line?.medicineId ? "Choose a medicine first" : !detail ? "Finding batches…" : batches.length === 0 ? "No batch in stock" : "Auto: earliest expiry"}
                    </option>
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.batchNumber} · exp {formatDate(b.expiryDate, "UTC")} · {b.quantity} left
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Qty" htmlFor={`${prefix}-qty`} required error={e?.quantity?.message}>
                  <Input id={`${prefix}-qty`} inputMode="numeric" className="font-mono" invalid={!!e?.quantity} {...register(`items.${idx}.quantity`)} />
                </Field>
                {canDiscount ? (
                  <Field label="Discount" htmlFor={`${prefix}-disc`} error={e?.discountValue?.message}>
                    <div className="flex gap-1">
                      <Select id={`${prefix}-disc-mode`} aria-label="Discount type" className="w-16" {...register(`items.${idx}.discountMode`)}>
                        <option value="PERCENT">%</option>
                        <option value="AMOUNT">₹</option>
                      </Select>
                      <Input id={`${prefix}-disc`} inputMode="decimal" className="w-20 font-mono" invalid={!!e?.discountValue} {...register(`items.${idx}.discountValue`)} />
                    </div>
                  </Field>
                ) : (
                  <span />
                )}
                <div className="flex flex-col pt-6 text-right font-mono text-label">
                  {gross !== null ? (
                    <>
                      <span className="font-semibold">{formatMoney(gross - lineDiscount)}</span>
                      {lineDiscount > 0 && <span className="text-caption text-ink-muted">−{formatMoney(lineDiscount)}</span>}
                    </>
                  ) : (
                    <span className="text-ink-muted">—</span>
                  )}
                </div>
                <div className="pt-6">
                  <Button variant="ghost" size="sm" type="button" aria-label={`Remove line ${idx + 1}`} onClick={() => remove(idx)} disabled={fields.length === 1}>
                    <Trash2 size={16} aria-hidden />
                  </Button>
                </div>
              </div>

              {detail && (
                <p className="font-mono text-caption text-ink-muted">
                  {formatMoney(detail.priceMinor)} + {detail.taxPercent}% GST · In stock {detail.quantityOnHand}
                  {batches.length > 0 && <> · Batches: {batches.map((b) => `${b.batchNumber} exp ${formatDate(b.expiryDate, "UTC")} (${b.quantity})`).join(", ")}</>}
                </p>
              )}
              {outOfStock && detail && (
                <SubstituteHint
                  medicineId={detail.id}
                  onPick={(subId, batchId) => {
                    setValue(`items.${idx}.medicineId`, subId, { shouldDirty: true });
                    setValue(`items.${idx}.batchId`, batchId ?? "", { shouldDirty: true });
                  }}
                />
              )}
              {line?.batchId && batches[0] && line.batchId !== batches[0].id && batches[0].expiryDate < (batch?.expiryDate ?? "") && (
                <Field label="Why not the earliest-expiring batch?" htmlFor={`${prefix}-override`} required hint={`Batch ${batches[0].batchNumber} expires first.`}>
                  <Input id={`${prefix}-override`} {...register(`items.${idx}.batchOverrideReason`)} />
                </Field>
              )}
              {batch && Number.isInteger(qty) && qty > batch.quantity && (
                <p className="text-label font-medium text-warning">
                  Not enough stock: only {batch.quantity} left in batch {batch.batchNumber}.
                </p>
              )}
              {matches.length > 0 && (
                <p className="text-label font-semibold text-critical">
                  Allergy: {detail?.name} matches {matches.join(", ")}.
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {errors.items?.message && <p className="text-label text-critical">{errors.items.message}</p>}

      {hasScheduled && (
        <fieldset className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2">
          <legend className="px-1 text-label font-medium text-ink">Controlled drug register</legend>
          <p className="text-label text-ink-muted sm:col-span-2">A scheduled medicine is in this sale. Enter the prescriber from the prescription.</p>
          <Field label="Prescriber's name" htmlFor="sale-prescriber" required error={errors.prescriberName?.message}>
            <Input id="sale-prescriber" invalid={!!errors.prescriberName} {...register("prescriberName")} />
          </Field>
          <Field label="Registration number" htmlFor="sale-prescriber-reg" required error={errors.prescriberRegistrationNumber?.message}>
            <Input id="sale-prescriber-reg" className="font-mono" invalid={!!errors.prescriberRegistrationNumber} {...register("prescriberRegistrationNumber")} />
          </Field>
        </fieldset>
      )}

      {warnings.length > 0 && (
        <AllergyOverride warnings={warnings} confirmedByApi={apiWarnings !== null} reason={register("allergyOverrideReason")} error={errors.allergyOverrideReason?.message} />
      )}

      <SafetyPanel
        patientId={patientId || null}
        items={items.filter((i) => i.medicineId && Number(i.quantity) > 0).map((i) => ({ medicineId: i.medicineId, quantity: Number(i.quantity) }))}
        apiWarnings={safetyApi}
        reason={safetyReason}
        onReasonChange={setSafetyReason}
        error={safetyError}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Price list" htmlFor="sale-price-list" hint="Leave as the general price unless this customer has a rate.">
          <PriceListPicker id="sale-price-list" value={priceListId} onChange={setPriceListId} />
        </Field>
      </div>
      {marginWarn && (
        <Alert tone="warning" title="Sold below the margin floor">
          <p>{marginWarn.join("; ")}.</p>
          <Field label="Why sell below the margin floor?" htmlFor="sale-margin-reason" required error={marginError} className="mt-2">
            <Input id="sale-margin-reason" maxLength={200} value={marginReason} invalid={!!marginError} onChange={(e) => setMarginReason(e.target.value)} />
          </Field>
          <p className="mt-1 text-caption">Give the reason and take payment again to sell anyway.</p>
        </Alert>
      )}
      <CounsellingFields
        medicines={items.flatMap((i) => (details[i.medicineId] ? [{ id: i.medicineId, name: details[i.medicineId]!.name }] : []))}
        value={counselling}
        onChange={setCounselling}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        {canDiscount && (
          <fieldset className="flex flex-col gap-2 rounded-md border border-border p-2">
            <legend className="px-1 text-label font-medium text-ink">Discount on the whole sale</legend>
            <div className="flex gap-2">
              <Select id="sale-bill-disc-mode" aria-label="Discount type" className="w-20" {...register("billDiscountMode")}>
                <option value="PERCENT">%</option>
                <option value="AMOUNT">₹</option>
              </Select>
              <Input id="sale-bill-disc" aria-label="Discount on the whole sale" inputMode="decimal" className="font-mono" invalid={!!errors.billDiscountValue} {...register("billDiscountValue")} />
            </div>
            {errors.billDiscountValue?.message && <p className="text-label text-critical">{errors.billDiscountValue.message}</p>}
            <Field label="Reason for any discount" htmlFor="sale-disc-reason" error={errors.discountReason?.message}>
              <Input id="sale-disc-reason" invalid={!!errors.discountReason} {...register("discountReason")} />
            </Field>
            {overLimit && <p className="text-label font-medium text-warning">{discountPercentNow.toFixed(1)}% is above the {maxDiscount}% limit. It needs someone who can override.</p>}
          </fieldset>
        )}

        <div className="flex flex-col gap-2">
          {patientId ? (
            <>
              <p className="rounded-md border border-border p-2 text-label text-ink-muted">This sale goes on the patient&apos;s bill (the running stay bill while they are admitted) and is paid at billing.</p>
              <PayerToggle id="sale-payer" checked={billPayer} onChange={setBillPayer} />
            </>
          ) : onAccount ? null : (
            <fieldset className="flex flex-col gap-2 rounded-md border border-border p-2">
              <legend className="px-1 text-label font-medium text-ink">Payment</legend>
              <Checkbox id="sale-split" label="Split the payment" checked={split} onChange={(e) => setSplit(e.target.checked)} />
              {split ? (
                <>
                  {payRows.map((r, i) => (
                    <div key={i} className="flex gap-1">
                      <Select
                        id={`sale-pay-mode-${i}`}
                        aria-label={`Payment ${i + 1} mode`}
                        className="w-28"
                        value={r.mode}
                        onChange={(e) => setPayRows((rows) => rows.map((x, j) => (j === i ? { ...x, mode: e.target.value as PaymentMode } : x)))}
                      >
                        {PAYMENT_MODES.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </Select>
                      <Input
                        aria-label={`Payment ${i + 1} amount`}
                        inputMode="decimal"
                        className="w-28 font-mono"
                        placeholder="Amount"
                        value={r.amount}
                        onChange={(e) => setPayRows((rows) => rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                      />
                      <Input
                        aria-label={`Payment ${i + 1} reference`}
                        className="font-mono"
                        placeholder="Ref."
                        value={r.reference}
                        onChange={(e) => setPayRows((rows) => rows.map((x, j) => (j === i ? { ...x, reference: e.target.value } : x)))}
                      />
                    </div>
                  ))}
                  <div className="flex items-center justify-between text-caption text-ink-muted">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setPayRows((rows) => [...rows, { mode: "CASH", amount: "", reference: "" }])} disabled={payRows.length >= 6}>
                      Add a payment
                    </Button>
                    <span className="font-mono">
                      Paid {formatMoney(splitPaidMinor)} of {formatMoney(payableMinor)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex gap-2">
                  <Select id="sale-pay-mode" aria-label="Payment mode" className="w-32" value={payMode} onChange={(e) => setPayMode(e.target.value as PaymentMode)}>
                    {PAYMENT_MODES.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </Select>
                  {payMode !== "CASH" && <Input aria-label="Transaction, card slip or cheque number" className="font-mono" placeholder="Reference" value={reference} onChange={(e) => setReference(e.target.value)} />}
                </div>
              )}
              {cashDueMinor > 0 && (
                <div className="flex items-center gap-2">
                  <Field label="Cash handed over" htmlFor="sale-tendered">
                    <Input id="sale-tendered" inputMode="decimal" className="w-32 font-mono" placeholder={minorToInput(cashDueMinor)} value={tendered} onChange={(e) => setTendered(e.target.value)} />
                  </Field>
                  <p className="pt-6 font-mono text-label font-semibold">Change {formatMoney(changeDueMinor)}</p>
                </div>
              )}
            </fieldset>
          )}
        </div>
      </div>

      {walkIn && (
        <fieldset className="flex flex-col gap-2 rounded-md border border-border p-2">
          <legend className="px-1 text-label font-medium text-ink">Sale on account</legend>
          <Checkbox id="sale-on-account" label="Bill a corporate client later" description="Nothing is paid at the counter. The invoice shows the amount as credit and the sale keeps what is outstanding." checked={onAccount} onChange={(e) => setOnAccount(e.target.checked)} />
          {onAccount && (
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="Client" htmlFor="sale-credit-client" required>
                <Input id="sale-credit-client" value={client.name} onChange={(e) => setClient((c) => ({ ...c, name: e.target.value }))} />
              </Field>
              <Field label="Due on" htmlFor="sale-credit-due">
                <Input id="sale-credit-due" type="date" value={client.due} onChange={(e) => setClient((c) => ({ ...c, due: e.target.value }))} />
              </Field>
              <Field label="Their order or reference" htmlFor="sale-credit-ref">
                <Input id="sale-credit-ref" className="font-mono" value={client.reference} onChange={(e) => setClient((c) => ({ ...c, reference: e.target.value }))} />
              </Field>
            </div>
          )}
        </fieldset>
      )}

      <StoreSelect id="sale-store" label="Sell from store" hint="Any store when not chosen" value={storeId} onChange={setStoreId} emptyLabel="Any store" />

      <Field label="Note" htmlFor="sale-note" error={errors.note?.message}>
        <Input id="sale-note" invalid={!!errors.note} {...register("note")} />
      </Field>

      <div className="sticky bottom-0 z-10 -mx-3 -mb-3 flex flex-wrap items-center justify-between gap-3 rounded-b-md border-t border-border bg-surface px-3 py-2 sm:-mx-4 sm:-mb-4 sm:px-4">
        <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1 font-mono text-label">
          <div className="flex gap-1">
            <dt className="text-ink-muted">Items</dt>
            <dd>{priced.length}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-ink-muted">Subtotal</dt>
            <dd>{formatMoney(totals.grossMinor)}</dd>
          </div>
          {totals.discountMinor > 0 && (
            <div className="flex gap-1">
              <dt className="text-ink-muted">Discount</dt>
              <dd>−{formatMoney(totals.discountMinor)}</dd>
            </div>
          )}
          <div className="flex gap-1">
            <dt className="text-ink-muted">GST</dt>
            <dd>{formatMoney(totals.taxMinor)}</dd>
          </div>
          {roundOffMinor !== 0 && (
            <div className="flex gap-1">
              <dt className="text-ink-muted">Round off</dt>
              <dd>{formatMoney(roundOffMinor)}</dd>
            </div>
          )}
          <div className="flex gap-1 text-body font-semibold">
            <dt>Total</dt>
            <dd>{formatMoney(payableMinor)}</dd>
          </div>
        </dl>
        <Button type="submit" disabled={createSale.isPending}>
          {createSale.isPending ? "Recording sale…" : walkIn && !onAccount ? "Take payment (F4)" : "Record sale (F4)"}
        </Button>
      </div>
    </form>
  );
}

// Sales this user set aside: put one back, or drop it.
// With a visitId it lists the ones held on that prescription (the dispense screen); without, the walk-in and counter ones.
export function HeldSalesPanel({ onResume, visitId = null }: { onResume: (held: PharmacyHeldSale) => void; visitId?: string | null }) {
  const held = useHeldSales();
  const remove = useDeleteHeldSale();
  const rows = (held.data ?? []).filter((h) => (h.draft.visitId ?? null) === visitId);
  return (
    <section aria-label="Held sales" className="flex flex-col gap-1 rounded-md border border-border p-2">
      <h3 className="text-label font-medium text-ink">Held sales</h3>
      {remove.error && (
        <Alert tone="critical" title="Held sale not deleted">
          {remove.error.message}
        </Alert>
      )}
      {held.isPending ? (
        <p className="text-caption text-ink-muted">Finding your held sales…</p>
      ) : held.isError && !held.data ? (
        <Alert tone="critical" title="Held sales could not load">
          {held.error.message}
        </Alert>
      ) : rows.length === 0 ? (
        <p className="text-caption text-ink-muted">Nothing is on hold. A held sale is kept for 24 hours.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {rows.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border px-2 py-1">
              <span className="text-label">
                <span className="font-medium">{h.patientName ?? "Walk-in customer"}</span> · {h.label} · <span className="font-mono text-ink-muted">until {formatDateTime(h.expiresAt)}</span>
              </span>
              <span className="flex gap-1">
                <Button type="button" size="sm" onClick={() => onResume(h)}>
                  Resume
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => remove.mutate(h.id)} disabled={remove.isPending}>
                  Delete
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// When nothing of a medicine can be sold: the same-generic medicines that are in stock, one click to swap.
function SubstituteHint({ medicineId, onPick }: { medicineId: string; onPick: (medicineId: string, batchId: string | null | undefined) => void }) {
  const subs = useSubstitutes(medicineId);
  const available = (subs.data ?? []).filter((s) => s.availableStock > 0);
  return (
    <div className="rounded-sm border border-warning px-2 py-1 text-label">
      <p className="font-medium text-warning">No stock in date for this medicine.</p>
      {subs.isPending ? (
        <p className="text-caption text-ink-muted">Looking for substitutes…</p>
      ) : available.length === 0 ? (
        <p className="text-caption text-ink-muted">No substitute with the same generic name is in stock.</p>
      ) : (
        <ul className="mt-1 flex flex-wrap gap-1">
          {available.map((s) => (
            <li key={s.id}>
              <Button type="button" size="sm" variant="secondary" onClick={() => onPick(s.id, s.firstBatchId)}>
                {s.name}
                {s.strength ? ` ${s.strength}` : ""} · {s.availableStock} in stock · {formatMoney(s.priceMinor)}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
