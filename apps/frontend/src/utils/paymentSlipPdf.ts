// Client-side generation of the biweekly pay slip ("Comprobante de pago").
// Reproduces the company's Word template: letter page, both logos over a
// thick rule, centered title, "PERIODO", the concept table with grey
// borders, the currency note and the legal footer. The same PDF is downloaded
// and attached to the email, so what the user checks is what is sent.
import {
  BOLETA_CCSS_NOTE,
  BOLETA_CURRENCY_NOTE,
  PAYMENT_CONCEPTS,
  Payment,
} from "../models/Payment";
import { loadJSPDF } from "./export";
import { formatBoletaPeriod, formatColones, getPeriodEndISO } from "./boletaFormat";
import { BRAND_INK, drawBrandFooter, drawBrandHeader, loadBrandAssets } from "./pdfBranding";

const CURRENCY_LABELS: Record<string, string> = {
  CRC: "₡",
  USD: "$",
  EUR: "€",
};

export const formatMoney = (value: number, currency = "CRC"): string => {
  const amount = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat("es-CR", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    const symbol = CURRENCY_LABELS[currency] ?? "";
    return `${symbol}${amount.toFixed(2)}`;
  }
};

// Same period math as the backend getBiweeklyDates (1-15 / 16-end of month).
export const getBiweeklyPeriodLabel = (biweekNumber: number, year: number): string => {
  const month = Math.floor((biweekNumber - 1) / 2);
  const isFirstBiweek = biweekNumber % 2 === 1;
  const startDay = isFirstBiweek ? 1 : 16;
  const startDate = new Date(year, month, startDay);
  const endDay = isFirstBiweek ? 15 : new Date(year, month + 1, 0).getDate();
  const endDate = new Date(year, month, endDay);
  const fmt = (date: Date) =>
    `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
  return `${fmt(startDate)} – ${fmt(endDate)}`;
};

export const getPaymentFileName = (payment: Payment): string => {
  const shortName = (payment.employee
    ? `${payment.employee.firstName} ${payment.employee.lastName}`
    : "empleado"
  )
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(" ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, "-")
    .replace(/[^\w-]/g, "");
  const period = getPeriodEndISO(payment.biweekNumber, payment.year);
  return `boleta-${period}-${shortName || "empleado"}.pdf`;
};

// Word template geometry (points): letter page, 1701 twips side margins.
const PAGE = { marginX: 85, headerTop: 35 };
const INK = BRAND_INK;
const GRID: [number, number, number] = [191, 191, 191]; // #BFBFBF

const hasCcss = (payment: Payment): boolean =>
  Boolean(payment.applySocialCharges) && Number(payment.socialCharges) > 0;

export const boletaRows = (payment: Payment): Array<{ label: string; value: string }> => {
  const employeeName = payment.employee
    ? `${payment.employee.firstName} ${payment.employee.lastName}`.trim()
    : `Empleado #${payment.employeeId}`;
  return [
    { label: "Nombre", value: employeeName },
    ...PAYMENT_CONCEPTS.filter(
      ({ field }) => field !== "socialCharges" || hasCcss(payment),
    ).map(({ field, label }) => ({
      label,
      value: formatColones(Number(payment[field] ?? 0)),
    })),
    ...(payment.extraItems ?? []).map((item) => ({
      label: item.label,
      value: formatColones(Number(item.amount) || 0),
    })),
    { label: "Total a pagar", value: formatColones(Number(payment.totalPayable ?? 0)) },
  ];
};

/**
 * Builds the "Comprobante de pago" PDF. Returns the jsPDF instance so callers
 * can either save it locally or read it as base64 for the email endpoint.
 */
export async function buildPaymentSlipPdf(payment: Payment) {
  const PDFDocument = await loadJSPDF();
  const doc = new PDFDocument({ unit: "pt", format: "letter" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const left = PAGE.marginX;
  const right = pageWidth - PAGE.marginX;

  // ── Header: shield (left) and "Su auto… nuestro chofer." (right) ──────────
  const assets = await loadBrandAssets();
  const headerLeft = left - 9; // paragraph indent of the template header
  const headerRight = right + 38;
  const shieldHeight = 106;
  const headerBottom = PAGE.headerTop + shieldHeight;
  drawBrandHeader(doc, assets, {
    left: headerLeft,
    right: headerRight,
    top: PAGE.headerTop,
    height: shieldHeight,
  });

  // ── Title and period ──────────────────────────────────────────────────────
  doc.setTextColor(...INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  let y = headerBottom + 44;
  doc.text("COMPROBANTE DE PAGO", pageWidth / 2, y, { align: "center" });

  y += 30;
  doc.setFontSize(9);
  const periodLabel = "PERIODO: ";
  doc.text(periodLabel, left, y);
  doc.setFont("helvetica", "normal");
  doc.text(
    formatBoletaPeriod(getPeriodEndISO(payment.biweekNumber, payment.year)),
    left + doc.getTextWidth(periodLabel),
    y,
  );

  // ── Concept table (column widths 3415 / 5413 twips) ───────────────────────
  y += 6;
  const labelWidth = 170.75;
  const valueWidth = 270.65;
  const rowHeight = 17;
  doc.setDrawColor(...GRID);
  doc.setLineWidth(0.75);
  boletaRows(payment).forEach((row, index, rows) => {
    const isTotal = index === rows.length - 1;
    doc.rect(left, y, labelWidth, rowHeight);
    doc.rect(left + labelWidth, y, valueWidth, rowHeight);
    doc.setFont("helvetica", "bold");
    doc.text(row.label, left + 5, y + 11.5);
    doc.setFont("helvetica", isTotal ? "bold" : "normal");
    doc.text(row.value, left + labelWidth + 5, y + 11.5);
    y += rowHeight;
  });

  doc.setFont("helvetica", "normal");
  const notes = hasCcss(payment)
    ? [BOLETA_CURRENCY_NOTE]
    : [BOLETA_CURRENCY_NOTE, BOLETA_CCSS_NOTE];
  notes.forEach((note, index) => {
    doc.text(note, left + labelWidth + valueWidth, y + 12 + index * 12, { align: "right" });
  });

  // ── Footer: legal line with the website link ──────────────────────────────
  const footerY = pageHeight - 40;
  drawBrandFooter(doc, { y: footerY, fontSize: 8 });
  doc.setFontSize(8);
  doc.text("c.archivo", left, footerY + 12);

  return doc;
}

/** Downloads the boleta as a PDF file. */
export async function downloadPaymentSlip(payment: Payment): Promise<void> {
  const doc = await buildPaymentSlipPdf(payment);
  doc.save(getPaymentFileName(payment));
}

/** Builds the boleta and returns its base64 payload (for the email endpoint). */
export async function buildPaymentSlipBase64(
  payment: Payment,
): Promise<{ pdfBase64: string; pdfFileName: string }> {
  const doc = await buildPaymentSlipPdf(payment);
  const dataUri = doc.output("datauristring") as string;
  const commaIndex = dataUri.indexOf(",");
  return {
    pdfBase64: commaIndex >= 0 ? dataUri.slice(commaIndex + 1) : dataUri,
    pdfFileName: getPaymentFileName(payment),
  };
}
