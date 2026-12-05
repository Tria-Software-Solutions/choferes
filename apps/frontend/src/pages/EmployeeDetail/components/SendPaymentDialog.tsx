import React from "react";
import { Box, Typography, useTheme } from "@mui/material";
import { IconFileTypePdf, IconMail, IconMailForward } from "@tabler/icons-react";
import DialogComponent from "../../../components/Dialog/Dialog.component";
import { StatusBadge } from "../../../components/Layout";
import { Payment } from "../../../models/Payment";
import { formatColones } from "../../../utils/boletaFormat";
import { getBiweeklyPeriodLabel, getPaymentFileName } from "../../../utils/paymentSlipPdf";

interface SendPaymentDialogProps {
  open: boolean;
  payment: Payment | null;
  employeeName: string;
  employeeEmail: string | null;
  loading?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

/** Modern confirmation dialog showing recipient, period, total and PDF attachment before emailing a payslip. */
const SendPaymentDialog: React.FC<SendPaymentDialogProps> = ({
  open,
  payment,
  employeeName,
  employeeEmail,
  loading = false,
  onClose,
  onConfirm,
}) => {
  const theme = useTheme();
  const { colors, borders } = theme.tokens;

  if (!payment) return null;

  const isResend = Boolean(payment.status === "sent" || payment.emailSentAt);
  const periodLabel = getBiweeklyPeriodLabel(payment.biweekNumber, payment.year);
  const fileName = getPaymentFileName(payment);

  const rows: Array<{ label: string; value: React.ReactNode }> = [
    {
      label: "Destinatario",
      value: (
        <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: "break-word" }}>
          {employeeEmail ?? "—"}
        </Typography>
      ),
    },
    {
      label: "Periodo",
      value: (
        <Box sx={{ textAlign: "right" }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {periodLabel}
          </Typography>
          <Typography variant="caption" sx={{ color: colors.textMuted }}>
            Quincena {payment.biweekNumber} · {payment.year}
          </Typography>
        </Box>
      ),
    },
    {
      label: "Total a pagar",
      value: (
        <Typography variant="body2" sx={{ fontWeight: 700, fontSize: "0.95rem" }}>
          {formatColones(Number(payment.totalPayable) || 0)}
        </Typography>
      ),
    },
    {
      label: "Adjunto",
      value: (
        <Box
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: 0.5,
            px: 1,
            py: 0.35,
            borderRadius: "7px",
            backgroundColor: theme.palette.background.paper,
            border: borders.hairline,
            maxWidth: "100%",
          }}
        >
          <IconFileTypePdf size={14} style={{ flexShrink: 0, color: colors.error }} />
          <Typography
            variant="caption"
            sx={{
              fontWeight: 500,
              color: colors.text,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {fileName}
          </Typography>
        </Box>
      ),
    },
  ];

  return (
    <DialogComponent
      open={open}
      onClose={loading ? () => undefined : onClose}
      onConfirm={onConfirm}
      title={isResend ? "Reenviar comprobante" : "Enviar comprobante por correo"}
      subtitle={employeeName}
      icon={isResend ? <IconMailForward size={18} /> : <IconMail size={18} />}
      type="info"
      confirmText={isResend ? "Reenviar correo" : "Enviar correo"}
      loading={loading}
      paperSx={{ maxWidth: 460 }}
    >
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, flexWrap: "wrap" }}>
          <Typography variant="body2" sx={{ color: colors.textMuted, lineHeight: 1.5 }}>
            {isResend
              ? "Este comprobante ya fue enviado antes. Al reenviarlo, el empleado recibirá la versión actual."
              : "Revisa el resumen antes de enviar el comprobante al correo del empleado."}
          </Typography>
          {isResend && <StatusBadge label="Ya enviado" tone="info" size="small" />}
        </Box>

        <Box
          sx={{
            borderRadius: "12px",
            backgroundColor: colors.surfaceSunken,
            border: borders.hairline,
            overflow: "hidden",
          }}
        >
          {rows.map(({ label, value }, index) => (
            <Box
              key={label}
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 2,
                px: 1.75,
                py: 1.15,
                borderTop: index > 0 ? borders.hairline : "none",
              }}
            >
              <Typography
                variant="caption"
                sx={{ color: colors.textMuted, fontWeight: 500, flexShrink: 0 }}
              >
                {label}
              </Typography>
              <Box sx={{ minWidth: 0, textAlign: "right" }}>{value}</Box>
            </Box>
          ))}
        </Box>
      </Box>
    </DialogComponent>
  );
};

export default SendPaymentDialog;
