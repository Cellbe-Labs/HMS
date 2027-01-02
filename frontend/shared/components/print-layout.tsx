"use client";

import { ArrowLeft, Printer } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button, buttonClass } from "./button";

export interface HospitalPrintDetails {
  name: string;
  legalName?: string | null;
  logoUrl?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  taxNumber?: string | null;
  registrationNumber?: string | null;
  drugLicenceNumber?: string | null;
}


// A4 is the default. "thermal" is an 80 mm roll printer (counter receipts): narrow, small type, a
// short header. "label" is a 50 x 25 mm sticker: no header, one label per page.
export type PrintPaper = "a4" | "thermal" | "label";

const PAPER_PAGE: Record<PrintPaper, string> = {
  a4: "",
  thermal: "@page { size: 80mm auto; margin: 3mm; }",
  label: "@page { size: 50mm 25mm; margin: 1.5mm; }",
};

export interface PrintLayoutProps {
  paper?: PrintPaper;
  hospital: HospitalPrintDetails;
  title: string;
  subtitle?: string;
  backHref?: string;
  backLabel?: string;
  actions?: React.ReactNode;
  showDrugLicence?: boolean;
  children: React.ReactNode;
}

// Printed hospital documents (prescriptions, bills, receipts, lab reports, discharge summaries)
// with the hospital's header. The paper always uses the light theme, even on the night shift.
export function PrintLayout({ hospital, title, subtitle, backHref, backLabel = "Back", actions, showDrugLicence, paper = "a4", children }: PrintLayoutProps) {
  const addressParts = [hospital.addressLine1, hospital.addressLine2, hospital.city, hospital.state, hospital.postalCode].filter(Boolean);
  const narrow = paper !== "a4";
  const router = useRouter();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-3 print:hidden">
        <div className="flex items-center gap-2">
          {backHref && (
            // Back returns to the page the user came from; `backHref` is where to go when this tab has no history.
            <button
              type="button"
              aria-label={backLabel}
              title={backLabel}
              className={buttonClass("secondary", "sm")}
              onClick={() => (window.history.length > 1 ? router.back() : router.push(backHref))}
            >
              <ArrowLeft size={20} aria-hidden />
            </button>
          )}
          <span className="font-medium text-ink">{title}</span>
        </div>
        <div className="flex items-center gap-2">
          {actions}
          <Button size="sm" onClick={() => window.print()}>
            <Printer size={16} aria-hidden /> Print
          </Button>
        </div>
      </div>

      {paper !== "a4" && <style>{`@media print { ${PAPER_PAGE[paper]} }`}</style>}
      <article
        data-theme-scope="light"
        className={
          paper === "thermal"
            ? "mx-auto w-full max-w-[80mm] rounded-sm border border-border bg-surface p-3 text-[8.5pt] leading-tight text-ink print:m-0 print:max-w-none print:border-none print:p-0"
            : paper === "label"
              ? "mx-auto w-full max-w-[50mm] rounded-sm border border-border bg-surface p-1 text-[6.5pt] leading-tight text-ink print:m-0 print:max-w-none print:border-none print:p-0"
              : "mx-auto w-full max-w-[210mm] rounded-sm border border-border bg-surface p-8 text-ink print:m-0 print:max-w-none print:border-none print:p-0"
        }
      >
        {paper === "label" ? (
          <main>{children}</main>
        ) : (
        <>
        <header className={narrow ? "border-b border-ink pb-2 text-center" : "border-b-2 border-ink pb-3"}>
          <div className={narrow ? "flex justify-center" : "flex items-start justify-between gap-4"}>
            <div className="flex flex-col">
              <h1 className={narrow ? "text-[11pt] font-bold tracking-tight uppercase" : "text-[16pt] font-bold tracking-tight uppercase"}>{hospital.name}</h1>
              {hospital.legalName && hospital.legalName !== hospital.name && (
                <div className="text-[8.5pt] text-ink-muted">{hospital.legalName}</div>
              )}
              {addressParts.length > 0 && <div className="text-[9pt] text-ink">{addressParts.join(", ")}</div>}
              <div className={narrow ? "mt-1 flex flex-wrap justify-center gap-x-3 text-[7.5pt] text-ink-muted" : "mt-1 flex flex-wrap gap-x-4 text-[8.5pt] text-ink-muted"}>
                {hospital.phone && <span>Tel: {hospital.phone}</span>}
                {hospital.email && <span>Email: {hospital.email}</span>}
                {hospital.registrationNumber && <span>Reg: {hospital.registrationNumber}</span>}
                {hospital.taxNumber && <span>GSTIN: {hospital.taxNumber}</span>}
                {showDrugLicence && hospital.drugLicenceNumber && <span>Drug Lic.: {hospital.drugLicenceNumber}</span>}
              </div>
            </div>
            {hospital.logoUrl && !narrow && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={hospital.logoUrl} alt="" className="h-14 max-w-[160px] object-contain" />
            )}
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-border pt-2 text-[10pt] font-bold uppercase tracking-wider">
            <span>{title}</span>
            {subtitle && <span className="text-[8.5pt] font-normal normal-case text-ink-muted">{subtitle}</span>}
          </div>
        </header>

        <main className={narrow ? "pt-2" : "pt-4"}>{children}</main>
        </>
        )}
      </article>
    </div>
  );
}

