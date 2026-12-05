// Email delivery for pay slips, backed by Resend (API key auth).
//
// The body reproduces the company's "Comprobante de pago" template (logos,
// title, period, concept table, currency note and legal footer). The PDF is
// generated in the frontend (jsPDF, same layout) and sent as base64 so the
// exact document the user verified on screen is the one attached.
import { Resend } from "resend";
import { ServiceError } from "../utils/errors";
import { BOLETA_LOGO_BRAND_PNG, BOLETA_LOGO_SHIELD_PNG } from "../assets/boletaLogos";
import { COMPANY, COMPANY_FOOTER_TEXT } from "../config/company";
import { formatBoletaPeriod, formatColones } from "../utils/boletaFormat";

let resendClient: Resend | null = null;

const getClient = (): Resend => {
  if (resendClient) return resendClient;
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new ServiceError(
      503,
      "Servicio de correo no configurado: falta RESEND_API_KEY en el entorno",
    );
  }
  resendClient = new Resend(apiKey);
  return resendClient;
};

export interface PaymentSlipEmailInput {
  to: string;
  employeeName: string;
  biweekNumber: number;
  year: number;
  /** Last day of the quincena (YYYY-MM-DD) — printed as "PERIODO". */
  periodEnd: string;
  currency: string;
  regularSalary: number;
  overtimePay: number;
  mileage: number;
  others: number;
  socialCharges: number;
  deductions: number;
  extraItems?: Array<{ label: string; amount: number }>;
  totalPayable: number;
  pdfBase64?: string | null;
  pdfFileName?: string;
}

// Employee names are free text entered in the app; escape them before they
// land in the HTML body so a crafted name can't inject markup or links.
const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const CID_SHIELD = "boleta-logo-escudo";
const CID_BRAND = "boleta-logo-su-auto";

const FONT = "Arial,Helvetica,sans-serif";
const CELL = `border:1px solid #bfbfbf;padding:5px 8px;font-family:${FONT};font-size:13px;color:#242424;`;

const row = (label: string, value: string, strong = false): string => `
  <tr>
    <td class="slip-cell" style="${CELL}width:39%;font-weight:700;">${label}</td>
    <td class="slip-cell" style="${CELL}${strong ? "font-weight:700;" : ""}">${value}</td>
  </tr>`;

// Mobile rules. Clients that strip <style> still get the fluid inline defaults
// (tables at 100%, images with max-width:100% and height:auto).
const RESPONSIVE_CSS = `
  body { margin:0; padding:0; }
  img { max-width:100%; height:auto; border:0; }
  @media only screen and (max-width:480px) {
    .slip-outer { padding:12px 8px !important; }
    .slip-card { padding:20px 14px 16px 14px !important; }
    .slip-logo-shield { width:64px !important; }
    .slip-logo-brand { width:72px !important; }
    .slip-title { font-size:15px !important; margin:20px 0 16px 0 !important; }
    .slip-cell { font-size:12px !important; padding:4px 6px !important; }
    .slip-footer { margin-top:28px !important; }
  }`;

// File card that mirrors how mail clients list the attached PDF.
const attachmentCard = (fileName: string): string => `
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:10px;border:1px solid #e4e4e7;border-radius:6px;background:#ffffff;max-width:100%;">
    <tr>
      <td style="padding:8px 10px;">
        <span style="display:inline-block;background:#dc2626;color:#ffffff;font-family:${FONT};font-size:10px;font-weight:700;letter-spacing:0.04em;padding:3px 5px;border-radius:3px;">PDF</span>
      </td>
      <td style="padding:8px 12px 8px 0;font-family:${FONT};font-size:12px;color:#242424;word-break:break-all;">${escapeHtml(fileName)}</td>
    </tr>
  </table>`;

export const buildPaymentSlipHtml = (input: PaymentSlipEmailInput): string => {
  const period = formatBoletaPeriod(input.periodEnd);
  const firstName = escapeHtml(input.employeeName.split(" ")[0] || input.employeeName);

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="x-apple-disable-message-reformatting" />
  <style>${RESPONSIVE_CSS}</style>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;">
  <div style="margin:0;padding:0;background:#f4f4f5;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="slip-outer" style="background:#f4f4f5;padding:24px 12px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;">
          <tr>
            <td style="padding:0 4px 12px 4px;font-family:${FONT};font-size:13px;color:#52525b;line-height:1.5;">
              Hola ${firstName}, este es tu comprobante de pago del periodo ${period}.
              ${input.pdfBase64 ? "También lo encontrarás en el PDF adjunto." : ""}
              ${input.pdfBase64 && input.pdfFileName ? attachmentCard(input.pdfFileName) : ""}
            </td>
          </tr>
          <tr>
            <td class="slip-card" style="background:#ffffff;border:1px solid #e4e4e7;border-radius:6px;padding:32px 40px 24px 40px;">
              <!-- Header: logos over a thick rule (as in the template) -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-bottom:3px solid #000000;">
                <tr>
                  <td align="left" valign="bottom" style="padding-bottom:8px;">
                    <img src="cid:${CID_SHIELD}" width="92" class="slip-logo-shield" alt="Choferes de Alquiler" style="display:block;width:92px;max-width:100%;height:auto;border:0;" />
                  </td>
                  <td align="right" valign="bottom" style="padding-bottom:8px;">
                    <img src="cid:${CID_BRAND}" width="104" class="slip-logo-brand" alt="Su auto... nuestro chofer." style="display:block;width:104px;max-width:100%;height:auto;border:0;" />
                  </td>
                </tr>
              </table>

              <div class="slip-title" style="text-align:center;font-family:${FONT};font-size:17px;font-weight:700;color:#242424;margin:28px 0 22px 0;">
                COMPROBANTE DE PAGO
              </div>

              <div style="font-family:${FONT};font-size:13px;color:#242424;margin-bottom:8px;">
                <strong>PERIODO:</strong> ${period}
              </div>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                ${row("Nombre", escapeHtml(input.employeeName))}
                ${row("Salario ordinario", formatColones(input.regularSalary))}
                ${row("Salario extraordinario", formatColones(input.overtimePay))}
                ${row("Kilometraje", formatColones(input.mileage))}
                ${row("Otros", formatColones(input.others))}
                ${input.socialCharges > 0 ? row("Cargas Sociales", formatColones(input.socialCharges)) : ""}
                ${row("Rebajos", formatColones(input.deductions))}
                ${(input.extraItems ?? []).map((item) => row(escapeHtml(item.label), formatColones(item.amount))).join("")}
                ${row("Total a pagar", formatColones(input.totalPayable), true)}
              </table>

              <div style="text-align:right;font-family:${FONT};font-size:12px;color:#242424;margin-top:6px;">
                *Moneda: Colón CR${input.socialCharges > 0 ? "<br />\n                *CCSS: aplicados automáticamente" : ""}
              </div>

              <div class="slip-footer" style="margin-top:44px;padding-top:10px;border-top:1px solid #e4e4e7;text-align:center;font-family:Calibri,${FONT};font-size:11px;color:#242424;line-height:1.5;">
                ${COMPANY_FOOTER_TEXT} /
                <a href="${COMPANY.websiteUrl}" style="color:#1F497D;text-decoration:underline;">${COMPANY.website}</a>
              </div>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>
  </div>
</body>
</html>`;
};

/**
 * Sends a pay slip email with the boleta PDF attached (when provided).
 * Throws ServiceError(503) when unconfigured and ServiceError(502) when the
 * provider rejects the send.
 */
export const sendPaymentSlipEmail = async (input: PaymentSlipEmailInput): Promise<void> => {
  const from = resolveFrom();
  const client = getClient();

  const subject = `Comprobante de pago · ${formatBoletaPeriod(input.periodEnd)} · ${input.employeeName}`;

  const attachments: Array<{
    filename: string;
    content: string;
    contentId?: string;
    contentType?: string;
  }> = [
    {
      filename: "logo-choferes.png",
      content: BOLETA_LOGO_SHIELD_PNG,
      contentId: CID_SHIELD,
      contentType: "image/png",
    },
    {
      filename: "logo-su-auto.png",
      content: BOLETA_LOGO_BRAND_PNG,
      contentId: CID_BRAND,
      contentType: "image/png",
    },
  ];
  if (input.pdfBase64 && input.pdfFileName) {
    // Explicit type + .pdf extension so mail clients list it as a PDF file.
    const filename = /\.pdf$/i.test(input.pdfFileName)
      ? input.pdfFileName
      : `${input.pdfFileName}.pdf`;
    attachments.push({ filename, content: input.pdfBase64, contentType: "application/pdf" });
  }

  const bcc = resolveBcc(input.to);

  const { error } = await client.emails.send({
    from,
    to: [input.to],
    ...(bcc ? { bcc } : {}),
    subject,
    html: buildPaymentSlipHtml(input),
    attachments,
  });

  if (error) {
    throw new ServiceError(502, `No se pudo enviar el correo: ${error.message}`);
  }
};

// Resend's onboarding address only delivers to the account that owns the API
// key, so silently falling back to it in production makes every send fail with
// a 403 that looks like a provider outage. Fail fast instead, and keep the
// onboarding address only for local development.
const RESEND_TEST_FROM = "onboarding@resend.dev";

const resolveFrom = (): string => {
  const from = process.env.EMAIL_FROM;

  if (!from) {
    if (process.env.NODE_ENV === "production") {
      throw new ServiceError(
        503,
        "Servicio de correo no configurado: falta EMAIL_FROM en el entorno",
      );
    }
    return RESEND_TEST_FROM;
  }

  // Catches a common misconfiguration (a bare domain or a display name without
  // an address), which Resend rejects with an opaque 422.
  if (!from.includes("@")) {
    throw new ServiceError(
      503,
      `EMAIL_FROM inválido: se esperaba una dirección de correo y se recibió "${from}"`,
    );
  }

  return from;
};

// Optional archive copy (comma-separated). Excludes the primary recipient so
// sending a slip to the archive address itself doesn't duplicate it.
const resolveBcc = (recipient: string): string[] | undefined => {
  const raw = process.env.EMAIL_BCC?.trim();
  if (!raw) return undefined;

  const target = recipient.trim().toLowerCase();
  const addresses = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  addresses.forEach((address) => {
    if (!address.includes("@")) {
      throw new ServiceError(
        503,
        `EMAIL_BCC inválido: se esperaba una dirección de correo y se recibió "${address}"`,
      );
    }
  });

  const filtered = addresses.filter((address) => address.toLowerCase() !== target);
  return filtered.length > 0 ? filtered : undefined;
};

// Exposed for tests: resets the cached client.
export const resetEmailClientForTests = (): void => {
  resendClient = null;
};
