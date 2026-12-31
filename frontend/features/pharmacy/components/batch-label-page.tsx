"use client";

import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { PrintLayout } from "@/shared/components/print-layout";
import { PageSkeleton } from "@/shared/components/skeleton";
import { formatDate, formatMoney } from "@/shared/lib/format";
import { barsOf, canEncode128, encodeCode128 } from "../barcode";
import { useBatchLabel } from "../hooks/use-pricing";

// A Code 128 barcode as inline SVG: quiet zone of 10 modules each side, bars in black on white.
export function Code128Svg({ value, height = 36 }: { value: string; height?: number }) {
  if (!canEncode128(value)) return <p className="text-caption">This value cannot be drawn as a barcode.</p>;
  const code = encodeCode128(value);
  const quiet = 10;
  const width = code.modules + quiet * 2;
  return (
    <svg role="img" aria-label={`Barcode ${value}`} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{ width: "100%", height: `${height}px` }}>
      <rect width={width} height={height} fill="white" />
      {barsOf(code).map((b) => (
        <rect key={b.x} x={b.x + quiet} y={0} width={b.width} height={height} fill="black" />
      ))}
    </svg>
  );
}

// The sticker for one batch, 50 x 25 mm: medicine, batch, expiry, MRP and the barcode. The barcode is
// the medicine's own when it has one, so the label scans the same as the pack.
export function BatchLabelPage({ batchId }: { batchId: string }) {
  const hospital = useHospital();
  const label = useBatchLabel(batchId);
  if (label.isPending || hospital.isPending) return <PageSkeleton />;
  if (label.isError || hospital.isError) {
    return (
      <Alert tone="critical" title="Label could not load">
        {label.error?.message ?? hospital.error?.message}
      </Alert>
    );
  }
  const l = label.data;
  return (
    <PrintLayout paper="label" hospital={hospital.data} title="Batch label" backHref="/pharmacy/batches" backLabel="Back to batches">
      <div className="flex flex-col gap-0.5 text-[6.5pt] leading-tight" aria-label="Batch label">
        <p className="truncate font-bold">
          {l.medicineName}
          {l.strength ? ` ${l.strength}` : ""} · {l.form}
        </p>
        <p className="font-mono">
          Batch {l.batchNumber} · Exp {formatDate(l.expiryDate, "UTC")}
        </p>
        <p className="font-mono">{l.mrpMinor > 0 ? `MRP ${formatMoney(l.mrpMinor)}` : "MRP not recorded"}</p>
        <Code128Svg value={l.barcodeValue} height={30} />
        <p className="text-center font-mono">{l.barcodeValue}</p>
      </div>
    </PrintLayout>
  );
}
