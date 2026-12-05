const mockEmailsSend = jest.fn();

jest.mock("resend", () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: { send: mockEmailsSend },
  })),
}));

import {
  buildPaymentSlipHtml,
  resetEmailClientForTests,
  sendPaymentSlipEmail,
} from "../services/emailService";
import { formatBoletaPeriod, formatColones } from "../utils/boletaFormat";

const input = {
  to: "juan@example.com",
  employeeName: "Alberto Gutiérrez",
  biweekNumber: 18,
  year: 2026,
  periodEnd: "2026-09-30",
  currency: "CRC",
  regularSalary: 405710.07,
  overtimePay: 0,
  mileage: 0,
  others: 0,
  socialCharges: 43938.47,
  deductions: 0,
  totalPayable: 361771.6,
};

describe("formato de la boleta", () => {
  it("imprime el periodo como en la plantilla", () => {
    expect(formatBoletaPeriod("2026-09-30")).toBe("30.SEPT. 2026");
    expect(formatBoletaPeriod("2026-01-15")).toBe("15.ENE. 2026");
  });

  it("formatea colones con punto de miles y coma decimal", () => {
    expect(formatColones(405710.07)).toBe("¢405.710,07");
    expect(formatColones(0)).toBe("¢0,00");
    expect(formatColones(1234567.5)).toBe("¢1.234.567,50");
  });
});

describe("buildPaymentSlipHtml", () => {
  it("reproduce el comprobante: título, periodo, conceptos y pie legal", () => {
    const html = buildPaymentSlipHtml(input);
    expect(html).toContain("COMPROBANTE DE PAGO");
    expect(html).toContain("<strong>PERIODO:</strong> 30.SEPT. 2026");
    [
      "Nombre",
      "Salario ordinario",
      "Salario extraordinario",
      "Kilometraje",
      "Otros",
      "Rebajos",
      "Total a pagar",
    ].forEach((label) => expect(html).toContain(label));
    expect(html).toContain("¢405.710,07");
    expect(html).toContain("Cargas Sociales");
    expect(html).toContain("¢43.938,47");
    expect(html).toContain("*Moneda: Colón CR");
    expect(html).not.toContain("*CCSS: aplicados automáticamente");
    const withoutCcss = buildPaymentSlipHtml({ ...input, socialCharges: 0 });
    expect(withoutCcss).not.toContain("Cargas Sociales");
    expect(withoutCcss).toContain("*CCSS: aplicados automáticamente");
    expect(withoutCcss.indexOf("*Moneda: Colón CR")).toBeLessThan(
      withoutCcss.indexOf("*CCSS: aplicados automáticamente"),
    );
    expect(html).toContain("max-width:100%");
    expect(html).toContain("@media only screen");
    expect(html).toContain("Cédula Jurídica 3-101-559864");
    expect(html).toContain("cid:boleta-logo-escudo");
    expect(html).toContain("cid:boleta-logo-su-auto");
  });

  it("menciona el PDF adjunto solo cuando hay PDF y no renderiza tarjeta HTML falsa", () => {
    const withPdf = buildPaymentSlipHtml({
      ...input,
      pdfBase64: "JVBERi0=",
      pdfFileName: "comprobante-de-pago-2026-09-30.pdf",
    });
    expect(withPdf).toContain("También lo encontrarás en el PDF adjunto.");
    expect(withPdf).not.toContain(">PDF<");
    expect(buildPaymentSlipHtml(input)).not.toContain("También lo encontrarás en el PDF adjunto.");
  });

  it("escapa el nombre del empleado", () => {
    const html = buildPaymentSlipHtml({ ...input, employeeName: '<img src=x onerror="1">' });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
  });
});

describe("sendPaymentSlipEmail", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    resetEmailClientForTests();
    process.env.RESEND_API_KEY = "re_test_123";
    process.env.EMAIL_FROM = "Choferes <info@choferesdealquiler.com>";
    delete process.env.EMAIL_BCC;
    mockEmailsSend.mockResolvedValue({ error: null });
  });

  afterAll(() => {
    process.env = prevEnv;
  });

  it("no agrega bcc ni replyTo si EMAIL_BCC no está configurado", async () => {
    await sendPaymentSlipEmail(input);
    const payload = mockEmailsSend.mock.calls[0][0];
    expect(payload.bcc).toBeUndefined();
    expect(payload.replyTo).toBeUndefined();
    expect(payload.to).toEqual(["juan@example.com"]);
  });

  it("envía copia oculta a EMAIL_BCC excluyendo al destinatario principal", async () => {
    process.env.EMAIL_BCC = "administrativo@choferesdealquiler.com, juan@example.com";
    await sendPaymentSlipEmail(input);
    const payload = mockEmailsSend.mock.calls[0][0];
    expect(payload.bcc).toEqual(["administrativo@choferesdealquiler.com"]);
    expect(payload.replyTo).toBeUndefined();
  });

  it("falla con 503 si EMAIL_BCC no es un correo válido", async () => {
    process.env.EMAIL_BCC = "administrativo";
    await expect(sendPaymentSlipEmail(input)).rejects.toThrow("EMAIL_BCC inválido");
    expect(mockEmailsSend).not.toHaveBeenCalled();
  });
});
