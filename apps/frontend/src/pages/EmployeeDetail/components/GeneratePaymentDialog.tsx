import React, { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  FormControlLabel,
  Grid,
  MenuItem,
  Switch,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { IconCheck, IconNotebook, IconReceipt } from "@tabler/icons-react";
import DialogComponent from "../../../components/Dialog/Dialog.component";
import { DotsLoader } from "../../../components/Loader";
import TextfieldComponent from "../../../components/Textfield/Textfield.component";
import PlaceholderSelect from "../../../components/PlaceholderSelect/PlaceholderSelect.component";
import BoletaDocument from "../../../components/Boleta/BoletaDocument.component";
import { Employee } from "../../../models/Employee";
import { Payment, PaymentBreakdown } from "../../../models/Payment";
import { createPayment, getPaymentBreakdown } from "../../../services/paymentService";
import { getApiErrorMessage } from "../../../utils/apiError";
import { useAppNotifications } from "../../../components/Snackbar/Snackbar.component";
import { formatBoletaPeriod, formatColones, getPeriodEndISO } from "../../../utils/boletaFormat";

interface GeneratePaymentDialogProps {
  open: boolean;
  onClose: () => void;
  employee: Employee;
  /** Slips this employee already has (one per quincena). */
  existingPayments?: Payment[];
  onCreated: (payment: Payment) => void;
}

const today = new Date();
const currentYear = today.getFullYear();
const currentBiweek = today.getMonth() * 2 + (today.getDate() > 15 ? 2 : 1);
const yearOptions = [currentYear - 1, currentYear, currentYear + 1];

// Creates the slip of a specific quincena for one employee (the biweekly job
// already fills the current one automatically). Shows the computed
// "Comprobante de pago" before creating it; every amount stays editable later.
const GeneratePaymentDialog: React.FC<GeneratePaymentDialogProps> = ({
  open,
  onClose,
  employee,
  existingPayments = [],
  onCreated,
}) => {
  const theme = useTheme();
  const isSmallScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const { showNotification } = useAppNotifications();

  const [year, setYear] = useState(currentYear);
  const [biweekNumber, setBiweekNumber] = useState(currentBiweek);
  const [notes, setNotes] = useState("");
  const [applySocialCharges, setApplySocialCharges] = useState(false);
  const [breakdown, setBreakdown] = useState<PaymentBreakdown | null>(null);
  const [isLoadingBreakdown, setIsLoadingBreakdown] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const hasSlip = (y: number, q: number) =>
    existingPayments.some((item) => item.year === y && item.biweekNumber === q);
  const alreadyExists = hasSlip(year, biweekNumber);

  // On open, preselect the most recent quincena that still has no slip.
  useEffect(() => {
    if (!open) return;
    let q = currentBiweek;
    while (q > 1 && hasSlip(currentYear, q)) q -= 1;
    setYear(currentYear);
    setBiweekNumber(q);
    setApplySocialCharges(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setIsLoadingBreakdown(true);
    getPaymentBreakdown(employee.id, biweekNumber, year)
      .then((data) => {
        if (!cancelled) setBreakdown(data);
      })
      .catch((error) => {
        if (cancelled) return;
        setBreakdown(null);
        showNotification(getApiErrorMessage(error, "No se pudo calcular la quincena"), {
          severity: "error",
        });
      })
      .finally(() => {
        if (!cancelled) setIsLoadingBreakdown(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, year, biweekNumber, employee.id]);

  const handleSubmit = async () => {
    if (!breakdown) return;
    setIsSubmitting(true);
    try {
      const created = await createPayment({
        employeeId: employee.id,
        biweekNumber,
        year,
        notes: notes.trim() || null,
        applySocialCharges,
      });
      showNotification("Boleta creada", { severity: "success" });
      onCreated(created);
      onClose();
    } catch (error) {
      showNotification(getApiErrorMessage(error, "No se pudo generar el comprobante"), {
        severity: "error",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const employeeName = `${employee.firstName} ${employee.lastName}`.trim();

  return (
    <DialogComponent
      open={open}
      onClose={isSubmitting ? () => undefined : onClose}
      title="Nueva boleta manual"
      subtitle={employeeName}
      icon={<IconReceipt />}
      paperSx={{ maxWidth: 680, width: "100%" }}
      actions={
        <Box
          sx={{
            display: "flex",
            flexDirection: { xs: "column-reverse", sm: "row" },
            justifyContent: "flex-end",
            gap: 1,
          }}
        >
          <Button variant="text" onClick={onClose} disabled={isSubmitting} fullWidth={isSmallScreen}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            onClick={() => void handleSubmit()}
            disabled={!breakdown || isLoadingBreakdown || isSubmitting || alreadyExists}
            startIcon={isSubmitting ? <DotsLoader size="xs" color="currentColor" /> : undefined}
            fullWidth={isSmallScreen}
          >
            Crear boleta
          </Button>
        </Box>
      }
    >
      <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 1 }}>
        <Alert severity="info" icon={false}>
          Las boletas se crean <strong>automáticamente</strong> cada quincena con las horas
          registradas. Usa esta opción solo para crear a mano la boleta de una quincena que aún no
          tiene una (por ejemplo, una anterior).
        </Alert>
        <Grid container spacing={2}>
          <Grid item xs={5} sm={4}>
            <PlaceholderSelect
              label="Año"
              placeholder="Selecciona"
              value={year}
              onChange={(event) => setYear(Number(event.target.value))}
            >
              {yearOptions.map((value) => (
                <MenuItem key={value} value={value}>
                  {value}
                </MenuItem>
              ))}
            </PlaceholderSelect>
          </Grid>
          <Grid item xs={7} sm={8}>
            <PlaceholderSelect
              label="Quincena"
              placeholder="Selecciona"
              value={biweekNumber}
              formatValue={(value) => `Q${value} · ${formatBoletaPeriod(getPeriodEndISO(Number(value), year))}`}
              onChange={(event) => setBiweekNumber(Number(event.target.value))}
            >
              {Array.from({ length: 24 }, (_, index) => index + 1).map((value) => {
                const exists = hasSlip(year, value);
                return (
                  <MenuItem
                    key={value}
                    value={value}
                    sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1.5 }}
                  >
                    <span>
                      Q{value} · {formatBoletaPeriod(getPeriodEndISO(value, year))}
                    </span>
                    {exists && (
                      <Box
                        component="span"
                        title="Ya tiene boleta"
                        aria-label="Ya tiene boleta"
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          color: theme.tokens.colors.success,
                          flexShrink: 0,
                        }}
                      >
                        <IconCheck size={16} stroke={2.25} />
                      </Box>
                    )}
                  </MenuItem>
                );
              })}
            </PlaceholderSelect>
          </Grid>
        </Grid>

        {alreadyExists && (
          <Alert severity="warning">
            Esta quincena ya tiene boleta. Ábrela desde la tabla para revisarla o editarla.
          </Alert>
        )}

        {isLoadingBreakdown && !breakdown ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 5 }}>
            <DotsLoader size="md" />
          </Box>
        ) : breakdown ? (
          <>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(2, auto)" },
                justifyContent: { sm: "space-between" },
                gap: 1.5,
                px: 1.75,
                py: 1.1,
                borderRadius: "10px",
                border: "1px solid",
                borderColor: "divider",
                backgroundColor: theme.tokens.colors.surfaceSunken,
              }}
            >
              <Box sx={{ display: "flex", flexDirection: "column", gap: 0.2 }}>
                <Typography variant="caption" sx={{ fontSize: "0.6875rem", color: "text.secondary" }}>
                  Horas registradas
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 600, fontSize: "0.8125rem" }}>
                  {breakdown.hoursWorked} h
                  {breakdown.overtimeHours > 0 &&
                    ` (${breakdown.overtimeHours} h extra a ×${breakdown.overtimeMultiplier})`}
                </Typography>
              </Box>
              <Box sx={{ display: "flex", flexDirection: "column", gap: 0.2 }}>
                <Typography variant="caption" sx={{ fontSize: "0.6875rem", color: "text.secondary" }}>
                  Periodo
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 600, fontSize: "0.8125rem" }}>
                  {formatBoletaPeriod(getPeriodEndISO(biweekNumber, year))}
                </Typography>
              </Box>
            </Box>
            {breakdown.hourlyRate == null && (
              <Alert severity="warning">
                El empleado no tiene tarifa por hora: el salario queda en ¢0,00 hasta que la registres
                en su expediente o lo edites a mano.
              </Alert>
            )}
            {breakdown.hoursWorked === 0 && (
              <Alert severity="info">No hay horas registradas en esta quincena.</Alert>
            )}
            {(() => {
              const round2 = (value: number) => Math.round(value * 100) / 100;
              const socialCharges = applySocialCharges
                ? round2((breakdown.regularSalary + breakdown.overtimePay) * breakdown.socialChargesRate)
                : 0;
              const total = round2(breakdown.totalPayable - breakdown.socialCharges + socialCharges);
              return (
                <>
                  <Box sx={{ opacity: isLoadingBreakdown ? 0.5 : 1, transition: "opacity 0.15s ease" }}>
                    <BoletaDocument
                      employeeName={employeeName}
                      periodEnd={getPeriodEndISO(biweekNumber, year)}
                      amounts={{ ...breakdown, socialCharges }}
                      total={total}
                    />
                  </Box>
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 1.5,
                      px: 1.5,
                      py: 1,
                      borderRadius: "10px",
                      border: "1px solid",
                      borderColor: "divider",
                      backgroundColor: theme.tokens.colors.surfaceSunken,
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
                          <Typography variant="caption" sx={{ color: "text.secondary" }}>
                            Descuenta {(breakdown.socialChargesRate * 100).toLocaleString("es-CR", { maximumFractionDigits: 2 })} % del salario ordinario y extraordinario
                          </Typography>
                        </Box>
                      }
                      sx={{ m: 0, gap: 1 }}
                    />
                    {applySocialCharges && (
                      <Typography variant="body2" sx={{ fontWeight: 700, whiteSpace: "nowrap" }}>
                        −{formatColones(socialCharges)}
                      </Typography>
                    )}
                  </Box>
                </>
              );
            })()}
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Kilometraje, Otros y Rebajos empiezan en ¢0,00: edítalos en la boleta después de
              crearla.
            </Typography>
          </>
        ) : null}

        <TextfieldComponent
          name="notes"
          label="Notas internas (opcional)"
          icon={<IconNotebook size={20} color={theme.palette.text.secondary} />}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          multiline
          minRows={2}
          inputProps={{ maxLength: 2000 }}
          fullWidth
        />
      </Box>
    </DialogComponent>
  );
};

export default GeneratePaymentDialog;
