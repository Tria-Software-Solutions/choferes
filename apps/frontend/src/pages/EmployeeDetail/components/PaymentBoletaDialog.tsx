import React, { useEffect, useMemo, useState } from "react";
import { useDispatch } from "react-redux";
import {
  Box,
  Button,
  FormControlLabel,
  IconButton,
  MenuItem,
  Switch,
  TextField,
  Tooltip,
  Typography,
  useTheme,
} from "@mui/material";
import {
  IconArrowBackUp,
  IconPlus,
  IconTrash,
  IconDownload,
  IconMail,
  IconPencil,
  IconReceipt,
} from "@tabler/icons-react";
import {
  Payment,
  PaymentAmountField,
  PaymentAmounts,
  PaymentStatus,
  PAYMENT_CONCEPTS,
} from "../../../models/Payment";
import { AppDispatch } from "../../../store/store";
import {
  sendPaymentEmail,
  updatePayment,
} from "../../../store/slices/paymentSlice";
import { useAuthContext } from "../../../context/AuthContext";
import { useAppNotifications } from "../../../components/Snackbar/Snackbar.component";
import { PERMISSION_CODES } from "../../../constants/permissions.constants";
import DialogComponent from "../../../components/Dialog/Dialog.component";
import { DotsLoader } from "../../../components/Loader";
import BoletaDocument from "../../../components/Boleta/BoletaDocument.component";
import { StatusBadge } from "../../../components/Layout";
import type { StatTone } from "../../../components/Layout/StatCard.component";
import {
  buildPaymentSlipBase64,
  downloadPaymentSlip,
  formatMoney,
  getBiweeklyPeriodLabel,
} from "../../../utils/paymentSlipPdf";
import { formatColones, getPeriodEndISO } from "../../../utils/boletaFormat";
import {
  formatAmountNumber,
  handleAmountInput,
} from "../../../utils/amountInput";

interface PaymentBoletaDialogProps {
  open: boolean;
  onClose: () => void;
  payment: Payment | null;
}

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: StatTone }> = {
  pending: { label: "Sin enviar", tone: "warning" },
  sent: { label: "Enviada", tone: "success" },
  cancelled: { label: "Cancelada", tone: "default" },
};

const FIELD_LABEL = Object.fromEntries(
  PAYMENT_CONCEPTS.map(({ field, label }) => [field, label]),
) as Record<PaymentAmountField, string>;

const round2 = (value: number) => Math.round(value * 100) / 100;

const amountsOf = (payment: Payment): PaymentAmounts => ({
  regularSalary: Number(payment.regularSalary) || 0,
  overtimePay: Number(payment.overtimePay) || 0,
  mileage: Number(payment.mileage) || 0,
  others: Number(payment.others) || 0,
  socialCharges: payment.applySocialCharges ? Number(payment.socialCharges) || 0 : 0,
  deductions: Number(payment.deductions) || 0,
});

const totalOf = (amounts: PaymentAmounts) =>
  round2(
    amounts.regularSalary +
      amounts.overtimePay +
      amounts.mileage +
      amounts.others -
      amounts.socialCharges -
      amounts.deductions,
  );

const parseAmount = (raw: string): number | null => {
  const normalized = raw
    .replace(/\s/g, "")
    .replace(/\.(?=\d{3}(\D|$))/g, "")
    .replace(",", ".");
  if (normalized === "") return 0;
  const value = Number(normalized);
  return Number.isFinite(value) && value >= 0 ? value : null;
};

type ExtraRowKind = "earning" | "deduction";

interface ExtraDraft {
  label: string;
  amount: string;
  kind: ExtraRowKind;
}

const extraRowSignedAmount = (row: ExtraDraft): number | null => {
  const value = parseAmount(row.amount);
  if (value === null) return null;
  return row.kind === "deduction" ? -value : value;
};

const isBlankExtra = (row: ExtraDraft) => row.label.trim() === "" && row.amount.trim() === "";
const isValidExtra = (row: ExtraDraft) =>
  row.label.trim() !== "" && row.amount.trim() !== "" && extraRowSignedAmount(row) !== null;

/**
 * Automatic value of each concept, mirroring the server rules with the data
 * stored on the slip (hours, overtime, rate): lets the editor preview the
 * total live. The server recomputes everything on save.
 */
const resolvePreview = (
  payment: Payment,
  manual: Set<PaymentAmountField>,
  draft: Record<PaymentAmountField, string>,
  applySocialCharges: boolean,
): PaymentAmounts => {
  const stored = amountsOf(payment);
  const rate = payment.hourlyRate ?? payment.employee?.hourlyRate ?? null;
  const hours = payment.hoursWorked ?? null;
  const overtimeHours = payment.overtimeHours ?? 0;
  const pick = (field: PaymentAmountField, automatic: number | null) =>
    manual.has(field) ? (parseAmount(draft[field]) ?? 0) : (automatic ?? stored[field]);

  const regularSalary = pick(
    "regularSalary",
    rate !== null && hours !== null ? round2((hours - overtimeHours) * rate) : null,
  );
  const overtimePay = pick(
    "overtimePay",
    rate !== null ? round2(overtimeHours * rate * (payment.overtimeMultiplier ?? 1.5)) : null,
  );
  const ccssRate = payment.socialChargesRate ?? 0.1083;
  return {
    regularSalary,
    overtimePay,
    mileage: pick("mileage", 0),
    others: pick("others", 0),
    socialCharges: applySocialCharges ? round2((regularSalary + overtimePay) * ccssRate) : 0,
    deductions: pick("deductions", 0),
  };
};

const errorMessage = (error: unknown, fallback: string) =>
  typeof error === "string" ? error : error instanceof Error ? error.message : fallback;

// The pay slip: an exact on-screen replica of the "Comprobante de pago" that
// can be edited cell by cell (automatic values stay automatic until typed
// over), downloaded as PDF or emailed to the employee.
const PaymentBoletaDialog: React.FC<PaymentBoletaDialogProps> = ({ open, onClose, payment }) => {
  const dispatch = useDispatch<AppDispatch>();
  const theme = useTheme();
  const { colors, borders } = theme.tokens;
  const { userPermissions } = useAuthContext();
  const { showNotification } = useAppNotifications();

  const canSend = userPermissions.includes(PERMISSION_CODES.SEND_PAYMENT_EMAIL);
  const canEdit = userPermissions.includes(PERMISSION_CODES.EDIT_PAYMENT);

  const [current, setCurrent] = useState<Payment | null>(payment);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<PaymentAmountField, string>>(
    {} as Record<PaymentAmountField, string>,
  );
  const [manual, setManual] = useState<Set<PaymentAmountField>>(new Set());
  const [extraDraft, setExtraDraft] = useState<ExtraDraft[]>([]);
  const [applySocialCharges, setApplySocialCharges] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [notesDraft, setNotesDraft] = useState("");
  const [busy, setBusy] = useState<"save" | "send" | "download" | null>(null);

  useEffect(() => {
    setCurrent(payment);
    setEditing(false);
  }, [payment]);

  const merge = (updated: Payment) =>
    setCurrent((prev) => ({ ...updated, employee: updated.employee ?? prev?.employee }));

  const employeeName = current?.employee
    ? `${current.employee.firstName} ${current.employee.lastName}`.trim()
    : current
      ? `Empleado #${current.employeeId}`
      : "";
  const employeeEmail = current?.employee?.email ?? null;
  const status = current ? (PAYMENT_STATUS[current.status] ?? PAYMENT_STATUS.pending) : null;

  const previewAmounts = useMemo(
    () =>
      current
        ? editing
          ? resolvePreview(current, manual, draft, applySocialCharges)
          : amountsOf(current)
        : null,
    [current, editing, manual, draft, applySocialCharges],
  );
  const extraSum = editing
    ? round2(extraDraft.reduce((sum, row) => sum + (extraRowSignedAmount(row) ?? 0), 0))
    : 0;
  const previewTotal = previewAmounts
    ? editing
      ? round2(totalOf(previewAmounts) + extraSum)
      : round2(
          (Number(current?.totalPayable) || totalOf(previewAmounts)) +
            (!current?.applySocialCharges ? Number(current?.socialCharges) || 0 : 0),
        )
    : 0;
  const invalidExtra =
    editing && extraDraft.some((row) => !isBlankExtra(row) && !isValidExtra(row));
  const invalidField = editing
    ? PAYMENT_CONCEPTS.find(({ field }) => manual.has(field) && parseAmount(draft[field]) === null)
    : undefined;

  const startEditing = () => {
    if (!current) return;
    const amounts = amountsOf(current);
    setDraft(
      Object.fromEntries(
        PAYMENT_CONCEPTS.map(({ field }) => [field, formatAmountNumber(amounts[field])]),
      ) as Record<PaymentAmountField, string>,
    );
    setManual(new Set(current.manualFields ?? []));
    setExtraDraft(
      (current.extraItems ?? []).map((item) => {
        const numeric = Number(item.amount) || 0;
        return {
          label: item.label,
          amount: formatAmountNumber(Math.abs(numeric)),
          kind: numeric < 0 ? "deduction" : "earning",
        };
      }),
    );
    setNotesDraft(current.notes ?? "");
    setApplySocialCharges(Boolean(current.applySocialCharges));
    setEditing(true);
  };

  const setFieldValue = (field: PaymentAmountField, value: string) => {
    setDraft((prev) => ({ ...prev, [field]: value }));
    setManual((prev) => new Set(prev).add(field));
  };

  const resetField = (field: PaymentAmountField) => {
    setManual((prev) => {
      const next = new Set(prev);
      next.delete(field);
      return next;
    });
  };

  const updateExtra = (index: number, patch: Partial<ExtraDraft>) =>
    setExtraDraft((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const removeExtra = (index: number) =>
    setExtraDraft((prev) => prev.filter((_, i) => i !== index));

  const handleSave = async () => {
    if (!current || invalidField || invalidExtra) return;
    const stored = new Set(current.manualFields ?? []);
    const input: Record<string, unknown> = {};
    manual.forEach((field) => {
      input[field] = parseAmount(draft[field]) ?? 0;
    });
    const automaticFields = Array.from(stored).filter((field) => !manual.has(field));
    if (automaticFields.length > 0) input.automaticFields = automaticFields;
    const extraItems = extraDraft
      .filter((row) => !isBlankExtra(row))
      .map((row) => ({ label: row.label.trim(), amount: extraRowSignedAmount(row) ?? 0 }));
    if (JSON.stringify(extraItems) !== JSON.stringify(current.extraItems ?? [])) {
      input.extraItems = extraItems;
    }
    if (
      applySocialCharges !== Boolean(current.applySocialCharges) ||
      (!applySocialCharges && Number(current.socialCharges) > 0)
    ) {
      input.applySocialCharges = applySocialCharges;
    }
    if ((current.notes ?? "") !== notesDraft) input.notes = notesDraft.trim() || null;

    setBusy("save");
    try {
      const updated = await dispatch(updatePayment({ id: current.id, input })).unwrap();
      merge(updated);
      setEditing(false);
      showNotification("Boleta actualizada", { severity: "success" });
    } catch (error) {
      showNotification(errorMessage(error, "No se pudo guardar la boleta"), { severity: "error" });
    } finally {
      setBusy(null);
    }
  };

  const handleDownload = async () => {
    if (!current) return;
    setBusy("download");
    try {
      await downloadPaymentSlip(current);
    } catch (error) {
      showNotification(errorMessage(error, "No se pudo generar el PDF"), { severity: "error" });
    } finally {
      setBusy(null);
    }
  };

  const handleSend = async () => {
    if (!current) return;
    if (!employeeEmail) {
      showNotification("El empleado no tiene correo registrado", { severity: "warning" });
      return;
    }
    setBusy("send");
    try {
      const attachment = await buildPaymentSlipBase64(current);
      const updated = await dispatch(sendPaymentEmail({ id: current.id, ...attachment })).unwrap();
      merge(updated);
      setConfirmSend(false);
      showNotification(`Comprobante enviado a ${employeeEmail}`, { severity: "success" });
    } catch (error) {
      showNotification(errorMessage(error, "No se pudo enviar la boleta"), { severity: "error" });
    } finally {
      setBusy(null);
    }
  };

  // Editable value cell inside the paper (fixed paper colors on purpose).
  const renderAmountEditor = (field: PaymentAmountField) => {
    const isManual = manual.has(field);
    const value = isManual ? draft[field] : formatAmountNumber(previewAmounts?.[field] ?? 0);
    const invalid = isManual && parseAmount(draft[field]) === null;
    return (
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
        <Box
          sx={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            gap: 0.25,
            px: 0.75,
            height: 28,
            borderRadius: "5px",
            border: `1px solid ${invalid ? "#dc2626" : isManual ? "#a5b4fc" : "#e4e4e7"}`,
            backgroundColor: isManual ? "#eef2ff" : "#fafafa",
            "&:focus-within": {
              borderColor: "#4f46e5",
              boxShadow: "0 0 0 3px rgba(79,70,229,0.15)",
            },
          }}
        >
          <Box component="span" sx={{ color: "#71717a" }}>
            ¢
          </Box>
          <Box
            component="input"
            inputMode="decimal"
            aria-label={FIELD_LABEL[field]}
            value={value}
            onFocus={(event: React.FocusEvent<HTMLInputElement>) => event.target.select()}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              handleAmountInput(event, false, (formatted) => setFieldValue(field, formatted))
            }
            sx={{
              flex: 1,
              minWidth: 0,
              border: 0,
              outline: 0,
              background: "transparent",
              font: "inherit",
              color: isManual ? "#242424" : "#52525b",
              p: 0,
            }}
          />
        </Box>
        {isManual ? (
          <Tooltip title="Volver al valor automático">
            <IconButton
              size="small"
              onClick={() => resetField(field)}
              aria-label={`${FIELD_LABEL[field]}: volver a automático`}
              sx={{ color: "#4f46e5", width: 28, height: 28 }}
            >
              <IconArrowBackUp size={16} />
            </IconButton>
          </Tooltip>
        ) : null}
      </Box>
    );
  };

  // Rows shown on the paper: while editing they follow the draft live, so the
  // preview is exactly what the PDF and the email will contain.
  const previewExtraItems = editing
    ? extraDraft
        .filter(isValidExtra)
        .map((row) => ({ label: row.label.trim(), amount: extraRowSignedAmount(row) ?? 0 }))
    : (current?.extraItems ?? []);

  const manualList = (current?.manualFields ?? [])
    .map((field) => FIELD_LABEL[field])
    .filter(Boolean);

  const actions = current && (
    <Box
      sx={{
        display: "flex",
        flexDirection: { xs: "column-reverse", sm: "row" },
        flexWrap: { sm: "wrap" },
        alignItems: { sm: "center" },
        justifyContent: "flex-end",
        gap: 1,
        width: "100%",
        "& .MuiButton-root": { whiteSpace: "nowrap" },
      }}
    >
      {editing ? (
        <>
          <Box sx={{ flex: 1 }} />
          <Button variant="text" onClick={() => setEditing(false)} disabled={busy === "save"}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            onClick={() => void handleSave()}
            disabled={busy === "save" || Boolean(invalidField) || invalidExtra}
            startIcon={busy === "save" ? <DotsLoader size="xs" color="currentColor" /> : undefined}
          >
            Guardar cambios
          </Button>
        </>
      ) : (
        <>
          <Box sx={{ flex: 1, display: { xs: "none", sm: "block" } }} />
          <Button
            variant="outlined"
            startIcon={
              busy === "download" ? (
                <DotsLoader size="xs" color="currentColor" />
              ) : (
                <IconDownload size={16} />
              )
            }
            onClick={() => void handleDownload()}
            disabled={busy !== null}
          >
            Descargar PDF
          </Button>
          {canEdit && current.status !== "cancelled" && (
            <Button
              variant="outlined"
              startIcon={<IconPencil size={16} />}
              onClick={startEditing}
              disabled={busy !== null}
            >
              Editar
            </Button>
          )}
          {canSend && current.status !== "cancelled" && (
            <Button
              variant="contained"
              startIcon={
                busy === "send" ? (
                  <DotsLoader size="xs" color="currentColor" />
                ) : (
                  <IconMail size={16} />
                )
              }
              onClick={() => setConfirmSend(true)}
              disabled={busy !== null || !employeeEmail}
            >
              {current.status === "sent" ? "Reenviar" : "Enviar por correo"}
            </Button>
          )}
        </>
      )}
    </Box>
  );

  const alreadySent = Boolean(current?.status === "sent" || current?.emailSentAt);

  return (
    <>
      <DialogComponent
        open={open}
        onClose={busy ? () => undefined : onClose}
        title={editing ? "Editar comprobante" : "Comprobante de pago"}
        subtitle={
          current
            ? `${employeeName} · Quincena ${current.biweekNumber} de ${current.year}`
            : undefined
        }
        icon={<IconReceipt />}
        paperSx={{ maxWidth: 720, width: "100%" }}
        actions={actions}
      >
        {!current || !previewAmounts ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
            <DotsLoader size="md" />
          </Box>
        ) : (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 0.5 }}>
            {/* Slip summary: structured key-value metadata */}
            <Box
              sx={{
                borderRadius: "10px",
                border: borders.hairline,
                backgroundColor: colors.surfaceSunken,
                overflow: "hidden",
              }}
            >
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, auto)" },
                  alignItems: "center",
                  justifyContent: { sm: "space-between" },
                  gap: { xs: 1.5, sm: 2.5 },
                  px: 1.75,
                  py: 1.25,
                }}
              >
                <Box sx={{ display: "flex", flexDirection: "column", gap: 0.4 }}>
                  <Typography
                    variant="caption"
                    sx={{ fontSize: "0.6875rem", color: colors.textMuted, fontWeight: 500 }}
                  >
                    Estado
                  </Typography>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
                    {status && <StatusBadge label={status.label} tone={status.tone} size="small" />}
                    {current.status === "pending" && current.emailSentAt && (
                      <Typography variant="caption" sx={{ color: colors.info, fontWeight: 500 }}>
                        Cambios sin reenviar
                      </Typography>
                    )}
                  </Box>
                </Box>

                <Box sx={{ display: "flex", flexDirection: "column", gap: 0.25 }}>
                  <Typography
                    variant="caption"
                    sx={{ fontSize: "0.6875rem", color: colors.textMuted, fontWeight: 500 }}
                  >
                    Periodo
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600, fontSize: "0.8125rem" }}>
                    {getBiweeklyPeriodLabel(current.biweekNumber, current.year)}
                  </Typography>
                </Box>

                <Box sx={{ display: "flex", flexDirection: "column", gap: 0.25 }}>
                  <Typography
                    variant="caption"
                    sx={{ fontSize: "0.6875rem", color: colors.textMuted, fontWeight: 500 }}
                  >
                    Horas registradas
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600, fontSize: "0.8125rem" }}>
                    {current.hoursWorked != null ? `${current.hoursWorked} h` : "—"}
                    {current.overtimeHours ? ` (${current.overtimeHours} h extra)` : ""}
                  </Typography>
                </Box>
              </Box>

              {manualList.length > 0 && (
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 0.75,
                    px: 1.75,
                    py: 0.85,
                    borderTop: borders.hairline,
                    color: colors.textMuted,
                  }}
                >
                  <IconPencil size={13} style={{ flexShrink: 0 }} />
                  <Typography variant="caption" sx={{ color: colors.textMuted, lineHeight: 1.4 }}>
                    Ajustado manualmente:{" "}
                    <Box component="span" sx={{ color: colors.text, fontWeight: 500 }}>
                      {manualList.join(", ")}
                    </Box>
                  </Typography>
                </Box>
              )}
            </Box>

            {editing && (
              <Typography variant="body2" sx={{ color: colors.textMuted }}>
                Escribe sobre cualquier monto para fijarlo a mano; los demás siguen calculándose
                solos con las horas registradas. Usa{" "}
                <Box component="span" sx={{ display: "inline-flex", verticalAlign: "middle" }}>
                  <IconArrowBackUp size={14} />
                </Box>{" "}
                para devolver un monto a automático.
              </Typography>
            )}

            <BoletaDocument
              employeeName={employeeName}
              periodEnd={getPeriodEndISO(current.biweekNumber, current.year)}
              amounts={previewAmounts}
              total={previewTotal}
              renderAmount={editing ? renderAmountEditor : undefined}
              extraItems={previewExtraItems}
            />

            {editing && (
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 1.5,
                  px: 1.5,
                  py: 1,
                  borderRadius: "10px",
                  border: borders.hairline,
                  backgroundColor: colors.surfaceSunken,
                }}
              >
                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      checked={applySocialCharges}
                      onChange={(event) => setApplySocialCharges(event.target.checked)}
                    />
                  }
                  label={
                    <Box>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        Aplicar cargas sociales (CCSS)
                      </Typography>
                      <Typography variant="caption" sx={{ color: colors.textMuted }}>
                        Descuenta {((current.socialChargesRate ?? 0.1083) * 100).toLocaleString("es-CR", { maximumFractionDigits: 2 })} % del salario ordinario y extraordinario
                      </Typography>
                    </Box>
                  }
                  sx={{ m: 0, gap: 1 }}
                />
                {applySocialCharges && (
                  <Typography variant="body2" sx={{ fontWeight: 700, color: colors.text, whiteSpace: "nowrap" }}>
                    −{formatColones(previewAmounts.socialCharges)}
                  </Typography>
                )}
              </Box>
            )}

            {editing && (
              <Box
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 1,
                  p: 1.5,
                  borderRadius: "10px",
                  border: borders.hairline,
                  backgroundColor: colors.surfaceSunken,
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <Typography variant="subtitle2">Filas adicionales</Typography>
                  <Button
                    size="small"
                    startIcon={<IconPlus size={16} />}
                    onClick={() =>
                      setExtraDraft((prev) => [...prev, { label: "", amount: "", kind: "earning" }])
                    }
                  >
                    Agregar fila
                  </Button>
                </Box>
                {extraDraft.length === 0 ? (
                  <Typography variant="caption" sx={{ color: colors.textMuted }}>
                    Agrega conceptos adicionales indicando si corresponden a un ingreso o una
                    deducción. Aparecen en la boleta, el PDF y el correo.
                  </Typography>
                ) : (
                  extraDraft.map((row, index) => {
                    const rowInvalid = !isBlankExtra(row) && !isValidExtra(row);
                    return (
                      <Box
                        key={index}
                        sx={{
                          display: "flex",
                          flexWrap: { xs: "wrap", sm: "nowrap" },
                          gap: 1,
                          alignItems: "flex-end",
                        }}
                      >
                        <TextField
                          size="small"
                          label="Concepto"
                          value={row.label}
                          error={rowInvalid && row.label.trim() === ""}
                          onChange={(event) => updateExtra(index, { label: event.target.value })}
                          inputProps={{ maxLength: 100 }}
                          sx={{ flex: { xs: "1 1 100%", sm: 2 } }}
                        />
                        <TextField
                          select
                          size="small"
                          label="Movimiento"
                          value={row.kind}
                          onChange={(event) =>
                            updateExtra(index, { kind: event.target.value as ExtraRowKind })
                          }
                          sx={{ minWidth: 140, flex: { xs: "1 1 130px", sm: "0 0 144px" } }}
                        >
                          <MenuItem value="earning">Ingreso</MenuItem>
                          <MenuItem value="deduction">Deducción</MenuItem>
                        </TextField>
                        <TextField
                          size="small"
                          label="Cantidad (¢)"
                          value={row.amount}
                          error={rowInvalid && extraRowSignedAmount(row) === null}
                          onChange={(event) =>
                            handleAmountInput(event, false, (formatted) =>
                              updateExtra(index, { amount: formatted }),
                            )
                          }
                          inputProps={{
                            inputMode: "decimal",
                            onFocus: (event: React.FocusEvent<HTMLInputElement>) =>
                              event.target.select(),
                          }}
                          placeholder="0,00"
                          sx={{ flex: { xs: "1 1 120px", sm: 1 } }}
                        />
                        <Tooltip title="Quitar fila">
                          <IconButton
                            aria-label={`Quitar fila ${index + 1}`}
                            onClick={() => removeExtra(index)}
                            sx={{ mb: 1.75 }}
                          >
                            <IconTrash size={18} />
                          </IconButton>
                        </Tooltip>
                      </Box>
                    );
                  })
                )}
                {invalidExtra && (
                  <Typography variant="caption" sx={{ color: "error.main" }}>
                    Cada fila necesita un texto y una cantidad válida.
                  </Typography>
                )}
              </Box>
            )}
            {invalidField && (
              <Typography variant="caption" sx={{ color: "error.main" }}>
                {invalidField.label}: ingresa un monto válido (número mayor o igual a 0).
              </Typography>
            )}

            {editing ? (
              <TextField
                label="Notas internas (no se imprimen)"
                value={notesDraft}
                onChange={(event) => setNotesDraft(event.target.value)}
                multiline
                minRows={2}
                inputProps={{ maxLength: 2000 }}
                fullWidth
              />
            ) : (
              current.notes && (
                <Box>
                  <Typography variant="caption" sx={{ color: colors.textMuted, fontWeight: 600 }}>
                    Notas internas
                  </Typography>
                  <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
                    {current.notes}
                  </Typography>
                </Box>
              )
            )}

            {!editing && (
              <Typography variant="caption" sx={{ color: colors.textMuted }}>
                {employeeEmail
                  ? current.emailSentAt
                    ? `Enviada a ${employeeEmail} el ${new Date(current.emailSentAt).toLocaleString("es-CR")}`
                    : `Se enviará a ${employeeEmail} con el PDF adjunto.`
                  : "El empleado no tiene correo registrado: agrégalo en su expediente para poder enviarla."}
                {current.status === "pending" &&
                  current.emailSentAt &&
                  " Tiene cambios sin reenviar."}
              </Typography>
            )}
          </Box>
        )}
      </DialogComponent>

      <DialogComponent
        open={confirmSend}
        onClose={busy === "send" ? () => undefined : () => setConfirmSend(false)}
        onConfirm={() => void handleSend()}
        title={alreadySent ? "Reenviar boleta" : "Enviar boleta"}
        message={
          current
            ? `${alreadySent ? "Esta boleta ya fue enviada. ¿Reenviarla" : "¿Enviar la boleta"} de la quincena ${current.biweekNumber} de ${current.year} (${formatMoney(Number(current.totalPayable) || 0)}) a ${employeeEmail ?? "—"} con el PDF adjunto?`
            : ""
        }
        type="warning"
        confirmText={alreadySent ? "Reenviar" : "Enviar"}
        loading={busy === "send"}
      />
    </>
  );
};

export default PaymentBoletaDialog;
