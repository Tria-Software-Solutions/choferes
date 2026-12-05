import React from "react";
import { Box, useTheme } from "@mui/material";
import { alpha } from "@mui/material/styles";
import type { SxProps, Theme } from "@mui/material/styles";
import { StatTone, useToneColors } from "./StatCard.component";

interface StatusBadgeProps {
  label: React.ReactNode;
  tone?: StatTone;
  /** Visual weight: tinted fill (default) for primary statuses, outlined for secondary tags. */
  variant?: "tinted" | "outlined";
  /** Optional leading icon. */
  icon?: React.ReactNode;
  size?: "small" | "medium";
  sx?: SxProps<Theme>;
}

// Tag used for every status in the app (activo/inactivo, vigente/vencida,
// sin enviar/enviada…): subtle tinted surface or crisp outline, hairline border and label.
export const StatusBadge: React.FC<StatusBadgeProps> = ({
  label,
  tone = "default",
  variant = "tinted",
  icon,
  size = "medium",
  sx,
}) => {
  const { colors } = useTheme().tokens;
  const toneColors = useToneColors()(tone);
  const fg = tone === "default" ? colors.textMuted : toneColors.fg;
  const isOutlined = variant === "outlined";
  return (
    <Box
      component="span"
      sx={[
        {
          display: "inline-flex",
          alignItems: "center",
          gap: 0.5,
          height: size === "small" ? 22 : 24,
          px: size === "small" ? 0.85 : 1,
          borderRadius: "6px",
          border: "1px solid",
          borderColor:
            tone === "default" ? "divider" : alpha(fg, isOutlined ? 0.32 : 0.22),
          fontSize: size === "small" ? "0.7rem" : "0.75rem",
          fontWeight: isOutlined ? 500 : 600,
          letterSpacing: "0.01em",
          lineHeight: 1,
          whiteSpace: "nowrap",
          color: fg,
          backgroundColor: isOutlined ? "transparent" : toneColors.bg,
          "& svg": { width: 12, height: 12, strokeWidth: 2 },
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      {icon}
      {label}
    </Box>
  );
};
