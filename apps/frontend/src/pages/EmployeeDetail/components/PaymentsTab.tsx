import React, { useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  Box,
  Button,
  IconButton,
  Paper,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  useTheme,
} from "@mui/material";
import ResponsiveTable from "../../../components/Table/ResponsiveTable/ResponsiveTable.component";
import { DotsLoader } from "../../../components/Loader";
import PremiumTooltip from "../../../components/PremiumTooltip/PremiumTooltip.component";
import { IconDownload, IconEye, IconInbox, IconMail, IconMailForward, IconPencil, IconPlus, IconReceipt, IconTrash } from "@tabler/icons-react";
import { Employee } from "../../../models/Employee";
import { Payment } from "../../../models/Payment";
import { AppDispatch } from "../../../store/store";
import {
  deletePayment,
  fetchPayments,
  sendPaymentEmail,
  selectIsLoadingPayments,
  selectPayments,
  selectPaymentsError,
} from "../../../store/slices/paymentSlice";
import { useAuthContext } from "../../../context/AuthContext";
import { useAppNotifications } from "../../../components/Snackbar/Snackbar.component";
import { PERMISSION_CODES } from "../../../constants/permissions.constants";
import DialogComponent from "../../../components/Dialog/Dialog.component";
import {
  deleteButtonStyles,
  neutralButtonStyles,
} from "../../../components/Table/EditableTable/helpers";
import GeneratePaymentDialog from "./GeneratePaymentDialog";
import PaymentBoletaDialog, { PAYMENT_STATUS } from "./PaymentBoletaDialog";
import { StatusBadge } from "../../../components/Layout";
import { formatBoletaPeriod, formatColones, getPeriodEndISO } from "../../../utils/boletaFormat";
import { submitButton } from "../../Forms/sharedStyles";
import SectionHeader from "./SectionHeader";
import { buildPaymentSlipBase64, downloadPaymentSlip, getBiweeklyPeriodLabel } from "../../../utils/paymentSlipPdf";
import {
  cardStackStyles,
  fillSectionPaperStyles,
  emptyStateBoxStyles,
  tableContainerStyles,
  tableHeaderCellStyles,
  tableCellStyles,
} from "../styles";

interface PaymentsTabProps {
  employee: Employee;
  onEmployeeRefresh: () => Promise<void> | void;
}


const errorMessage = (error: unknown, fallback: string): string =>
  typeof error === "string" && error.trim().length > 0
    ? error
    : error instanceof Error
      ? error.message
      : fallback;

// Biweekly payments (boletas) of a single employee. The breakdown is always
// computed server-side; this tab only triggers actions and renders the result.
const PaymentsTab: React.FC<PaymentsTabProps> = ({ employee, onEmployeeRefresh }) => {
  const dispatch = useDispatch<AppDispatch>();
  const theme = useTheme();
  const { userPermissions } = useAuthContext();
  const { showNotification } = useAppNotifications();

  const allPayments = useSelector(selectPayments);
  const isLoading = useSelector(selectIsLoadingPayments);
  // El store puede traer filas de otros empleados (p. ej. el listado completo de
  // Planilla): se muestran solo las de este empleado desde el primer cuadro y se
  // espera la primera carga antes de decidir entre lista o estado vacío.
  const [loaded, setLoaded] = useState(false);
  const payments = useMemo(
    () => allPayments.filter((item) => item.employeeId === employee.id),
    [allPayments, employee.id],
  );
  const loadError = useSelector(selectPaymentsError);

  const [isGenerateOpen, setIsGenerateOpen] = useState(false);
  const [boletaPayment, setBoletaPayment] = useState<Payment | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Payment | null>(null);
  const [sendTarget, setSendTarget] = useState<Payment | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const canCreate = userPermissions.includes(PERMISSION_CODES.CREATE_PAYMENT);
  const canSend = userPermissions.includes(PERMISSION_CODES.SEND_PAYMENT_EMAIL);
  const canDelete = userPermissions.includes(PERMISSION_CODES.DELETE_PAYMENT);

  const withEmployee = (payment: Payment): Payment => ({
    ...payment,
    employee: payment.employee ?? {
      id: employee.id,
      firstName: employee.firstName,
      lastName: employee.lastName,
      email: employee.email ?? null,
    },
  });

  const handleDownload = async (payment: Payment) => {
    setDownloadingId(payment.id);
    try {
      await downloadPaymentSlip(withEmployee(payment));
    } catch (error) {
      showNotification(errorMessage(error, "No se pudo generar el PDF"), { severity: "error" });
    } finally {
      setDownloadingId(null);
    }
  };

  useEffect(() => {
    setLoaded(false);
    void dispatch(fetchPayments({ employeeId: employee.id, limit: 10000 })).finally(() =>
      setLoaded(true),
    );
  }, [dispatch, employee.id]);

  const reload = async () => {
    await dispatch(fetchPayments({ employeeId: employee.id, limit: 10000 }));
  };

  const pendingCount = useMemo(
    () => payments.filter((payment) => payment.status === "pending").length,
    [payments],
  );

  // Sends (or re-sends) the boleta with its PDF once the user confirmed it.
  const handleSend = async () => {
    if (!sendTarget) return;
    const target = sendTarget;
    const email = employee.email;
    if (!email) {
      showNotification("El empleado no tiene correo registrado", { severity: "warning" });
      setSendTarget(null);
      return;
    }
    const wasSent = target.status === "sent";
    setBusyId(target.id);
    try {
      const attachment = await buildPaymentSlipBase64({
        ...target,
        employee: target.employee ?? {
          id: employee.id,
          firstName: employee.firstName,
          lastName: employee.lastName,
          email,
        },
      });
      await dispatch(sendPaymentEmail({ id: target.id, ...attachment })).unwrap();
      showNotification(`Comprobante ${wasSent ? "reenviado" : "enviado"} a ${email}`, {
        severity: "success",
      });
      setSendTarget(null);
    } catch (error) {
      showNotification(errorMessage(error, "No se pudo enviar la boleta"), { severity: "error" });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await dispatch(deletePayment(deleteTarget.id)).unwrap();
      showNotification("Pago eliminado", { severity: "success" });
      setDeleteTarget(null);
    } catch (error) {
      showNotification(errorMessage(error, "No se pudo eliminar el pago"), {
        severity: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Box sx={cardStackStyles}>
      <Paper elevation={0} sx={fillSectionPaperStyles(theme)}>
        <SectionHeader
          icon={<IconReceipt size={20} stroke={1.5} />}
          title="Pagos quincenales"
          description="Las boletas se crean solas cada quincena con las horas registradas y se mantienen al día hasta que las envíes. Revísalas, edita lo que haga falta y envíalas por correo."
          actions={
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                gap: { xs: 1, sm: 2 },
                flexWrap: "wrap",
                width: { xs: "100%", sm: "auto" },
              }}
            >
              {pendingCount > 0 && (
                <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 500 }}>
                  {pendingCount} sin enviar
                </Typography>
              )}
              {canCreate && (
                <Button
                  variant="text"
                  startIcon={<IconPlus size={18} />}
                  onClick={() => setIsGenerateOpen(true)}
                  sx={[submitButton, { flex: { xs: "1 1 100%", sm: "none" } }]}
                >
                  Nueva boleta
                </Button>
              )}
            </Box>
          }
        />

        {(isLoading || !loaded) && payments.length === 0 ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
            <DotsLoader size="md" label="Cargando" />
          </Box>
        ) : loadError && payments.length === 0 ? (
          <Box sx={emptyStateBoxStyles(theme)}>
            <IconInbox size={34} />
            <Typography variant="body2">{loadError}</Typography>
            <Button variant="outlined" onClick={() => void reload()}>
              Reintentar
            </Button>
          </Box>
        ) : payments.length === 0 ? (
          <Box sx={emptyStateBoxStyles(theme)}>
            <IconInbox size={34} />
            <Typography variant="body2">No hay pagos registrados</Typography>
          </Box>
        ) : (
          <TableContainer sx={tableContainerStyles(theme)}>
            <ResponsiveTable size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  <TableCell sx={tableHeaderCellStyles}>Periodo</TableCell>
                  <TableCell sx={tableHeaderCellStyles}>Quincena</TableCell>
                  <TableCell sx={tableHeaderCellStyles} align="right">
                    Horas
                  </TableCell>
                  <TableCell sx={tableHeaderCellStyles} align="right">
                    Total
                  </TableCell>
                  <TableCell sx={tableHeaderCellStyles}>Estado</TableCell>
                  <TableCell sx={tableHeaderCellStyles} align="right">
                    Acciones
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {payments.map((payment) => {
                  const status = PAYMENT_STATUS[payment.status] ?? PAYMENT_STATUS.pending;
                  const isBusy = busyId === payment.id;
                  return (
                    <TableRow
                      key={payment.id}
                      hover
                      onClick={() => setBoletaPayment(payment)}
                      sx={{ cursor: "pointer" }}
                    >
                      <TableCell sx={[tableCellStyles, { fontWeight: 600, whiteSpace: "nowrap" }]}>
                        {formatBoletaPeriod(getPeriodEndISO(payment.biweekNumber, payment.year))}
                      </TableCell>
                      <TableCell sx={[tableCellStyles, { color: "text.secondary", whiteSpace: "nowrap" }]}>
                        Q{payment.biweekNumber} · {getBiweeklyPeriodLabel(payment.biweekNumber, payment.year)}
                        <Box component="span" sx={{ display: "block", fontSize: "0.7rem", opacity: 0.8 }}>
                          {payment.autoGenerated ? "Creada automáticamente" : "Creada manualmente"}
                        </Box>
                      </TableCell>
                      <TableCell sx={tableCellStyles} align="right">
                        {payment.hoursWorked != null ? `${payment.hoursWorked} h` : "—"}
                      </TableCell>
                      <TableCell sx={[tableCellStyles, { fontWeight: 700, whiteSpace: "nowrap" }]} align="right">
                        {formatColones(payment.totalPayable)}
                      </TableCell>
                      <TableCell sx={tableCellStyles}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
                          <PremiumTooltip
                            title={
                              payment.status === "sent" && payment.emailSentAt
                                ? `Enviada el ${new Date(payment.emailSentAt).toLocaleString("es-CR")}`
                                : payment.status === "pending"
                                  ? "Aún no se ha enviado al empleado"
                                  : ""
                            }
                          >
                            <span>
                              <StatusBadge label={status.label} tone={status.tone} size="small" />
                            </span>
                          </PremiumTooltip>
                          {payment.status === "pending" && payment.emailSentAt && (
                            <PremiumTooltip title="Se modificó después de enviarla: reenvíala para que el empleado reciba la versión actual">
                              <Typography
                                variant="caption"
                                sx={{ color: "info.main", fontWeight: 500, whiteSpace: "nowrap" }}
                              >
                                Cambios sin reenviar
                              </Typography>
                            </PremiumTooltip>
                          )}
                          {payment.isManual && (
                            <PremiumTooltip title="Tiene montos editados a mano">
                              <Box component="span" sx={{ display: "inline-flex", color: "text.secondary" }}>
                                <IconPencil size={14} />
                              </Box>
                            </PremiumTooltip>
                          )}
                        </Box>
                      </TableCell>
                      <TableCell sx={tableCellStyles} align="right">
                        <Box
                          sx={{
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "flex-end",
                            gap: 0.25,
                            p: 0.35,
                            borderRadius: "10px",
                            backgroundColor: theme.tokens.colors.surfaceSunken,
                            border: theme.tokens.borders.hairline,
                          }}
                          onClick={(event) => event.stopPropagation()}
                        >
                          <PremiumTooltip title="Ver boleta">
                            <IconButton
                              size="small"
                              aria-label="Ver boleta"
                              onClick={() => setBoletaPayment(payment)}
                              sx={[neutralButtonStyles(theme), { width: 28, height: 28, borderRadius: "7px" }]}
                            >
                              <IconEye size={15} />
                            </IconButton>
                          </PremiumTooltip>
                          <PremiumTooltip title="Descargar PDF">
                            <span>
                              <IconButton
                                size="small"
                                aria-label="Descargar PDF"
                                disabled={isBusy || downloadingId === payment.id}
                                onClick={() => void handleDownload(payment)}
                                sx={[neutralButtonStyles(theme), { width: 28, height: 28, borderRadius: "7px" }]}
                              >
                                {downloadingId === payment.id ? (
                                  <DotsLoader size="xs" color="currentColor" />
                                ) : (
                                  <IconDownload size={15} />
                                )}
                              </IconButton>
                            </span>
                          </PremiumTooltip>
                          {canSend && payment.status !== "cancelled" && (
                            <PremiumTooltip
                              title={
                                !employee.email
                                  ? "El empleado no tiene correo registrado"
                                  : payment.status === "sent"
                                    ? "Reenviar por correo"
                                    : "Enviar por correo"
                              }
                            >
                              <span>
                                <IconButton
                                  size="small"
                                  aria-label={payment.status === "sent" ? "Reenviar por correo" : "Enviar por correo"}
                                  disabled={isBusy || !employee.email}
                                  onClick={() => setSendTarget(payment)}
                                  sx={[
                                    neutralButtonStyles(theme),
                                    {
                                      width: 28,
                                      height: 28,
                                      borderRadius: "7px",
                                      ...(payment.status === "pending" && employee.email
                                        ? {
                                            color: theme.tokens.colors.accent,
                                            "&:hover": {
                                              backgroundColor: theme.tokens.colors.accentSoft,
                                              color: theme.tokens.colors.accent,
                                            },
                                          }
                                        : {}),
                                    },
                                  ]}
                                >
                                  {payment.status === "sent" ? (
                                    <IconMailForward size={15} />
                                  ) : (
                                    <IconMail size={15} />
                                  )}
                                </IconButton>
                              </span>
                            </PremiumTooltip>
                          )}
                          {canDelete && (
                            <>
                              <Box
                                aria-hidden
                                sx={{
                                  width: "1px",
                                  height: 16,
                                  mx: 0.25,
                                  backgroundColor: theme.tokens.colors.borderHairline,
                                }}
                              />
                              <PremiumTooltip title="Eliminar">
                                <span>
                                  <IconButton
                                    size="small"
                                    aria-label="Eliminar"
                                    disabled={isBusy}
                                    onClick={() => setDeleteTarget(payment)}
                                    sx={[deleteButtonStyles(theme), { width: 28, height: 28, borderRadius: "7px" }]}
                                  >
                                    <IconTrash size={15} />
                                  </IconButton>
                                </span>
                              </PremiumTooltip>
                            </>
                          )}
                        </Box>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </ResponsiveTable>
          </TableContainer>
        )}
      </Paper>

      <GeneratePaymentDialog
        open={isGenerateOpen}
        onClose={() => setIsGenerateOpen(false)}
        employee={employee}
        existingPayments={payments}
        onCreated={async () => {
          await reload();
          await onEmployeeRefresh();
        }}
      />

      <PaymentBoletaDialog
        open={Boolean(boletaPayment)}
        onClose={() => setBoletaPayment(null)}
        payment={boletaPayment}
      />

      <DialogComponent
        open={Boolean(sendTarget)}
        onClose={() => (busyId === null ? setSendTarget(null) : undefined)}
        onConfirm={() => void handleSend()}
        title={sendTarget?.status === "sent" ? "Reenviar boleta" : "Enviar boleta"}
        message={
          sendTarget
            ? `${
                sendTarget.status === "sent"
                  ? "Esta boleta ya fue enviada. ¿Reenviarla"
                  : "¿Enviar la boleta"
              } de la quincena ${sendTarget.biweekNumber} de ${sendTarget.year} (${formatColones(
                sendTarget.totalPayable,
              )}) a ${employee.email ?? "—"} con el PDF adjunto?`
            : ""
        }
        type="warning"
        confirmText={sendTarget?.status === "sent" ? "Reenviar" : "Enviar"}
        loading={busyId !== null && busyId === sendTarget?.id}
      />

      <DialogComponent
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
        title="Eliminar pago"
        message={
          deleteTarget
            ? `¿Eliminar la boleta de la quincena ${deleteTarget.biweekNumber} de ${deleteTarget.year}?`
            : ""
        }
        type="delete"
        loading={busyId === deleteTarget?.id}
      />
    </Box>
  );
};

export default PaymentsTab;
