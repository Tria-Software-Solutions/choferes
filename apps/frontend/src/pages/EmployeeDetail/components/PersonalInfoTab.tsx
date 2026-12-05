import React, { useEffect, useMemo, useState } from "react";
import { useDispatch } from "react-redux";
import {
  Box,
  Button,
  Divider,
  FormControlLabel,
  Grid,
  MenuItem,
  Paper,
  Switch,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { IconActivity, IconAlertTriangle, IconBeach, IconBriefcase, IconCake, IconCalendarCheck, IconCalendarClock, IconCalendarX, IconCar, IconCash, IconCheck, IconClockHour3, IconFileText, IconId, IconInfoCircle, IconKey, IconLoader2, IconLock, IconLockOpen, IconMail, IconMapPin, IconPencil, IconPhone, IconRotate, IconUser, IconUserCircle, IconWorld, IconX } from "@tabler/icons-react";
import { differenceInCalendarDays, format } from "date-fns";
import { es } from "date-fns/locale";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { LocalizationProvider } from "@mui/x-date-pickers";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import {
  Employee,
  EmployeeGender,
  TERMINATION_REASON_LABELS,
} from "../../../models/Employee";
import {
  DEFAULT_NATIONALITY,
  DEFAULT_VEHICLE_TYPE,
  EMPLOYEE_GENDERS,
  EMPLOYEE_TERMINATION_REASONS,
  NATIONAL_ID_TYPE_LABELS,
  NationalIdType,
  VehicleType,
  formatNationalId,
  normalizeNationalId,
  getEmployeePositions,
  getEmployeePositionsLabel,
  getRoleNamesForPositions,
} from "@choferes/shared";
import IdentityFields, { countryLabel, identityError } from "../../../components/IdentityFields/IdentityFields.component";
import { getFlagEmoji } from "@choferes/shared";
import VehiclePlates, { VehicleEntry } from "../../../components/IdentityFields/VehiclePlates.component";
import PositionSelect from "../../../components/PositionSelect/PositionSelect.component";
import { AppDispatch } from "../../../store/store";
import { updateEmployee } from "../../../store/slices/employeeSlice";
import {
  assignDefaultEmployeeRole,
  EmployeeAccess,
  getEmployeeAccess,
  linkEmployeeToUser,
} from "../../../services/employeeService";
import { updateMyProfile } from "../../../services/meService";
import { digitsOnly, maskPhone } from "../../../utils/mask";
import { formatMoney } from "../../../utils/paymentSlipPdf";
import { useAuthContext } from "../../../context/AuthContext";
import { useAppNotifications } from "../../../components/Snackbar/Snackbar.component";
import { PERMISSION_CODES } from "../../../constants/permissions.constants";
import TextfieldComponent from "../../../components/Textfield/Textfield.component";
import PlaceholderSelect from "../../../components/PlaceholderSelect/PlaceholderSelect.component";
import { StatusBadge } from "../../../components/Layout/StatusBadge.component";
import SectionHeader from "./SectionHeader";
import TempPasswordDialog from "./TempPasswordDialog";
import {
  actionsBox,
  actionsInnerBox,
  clearButton,
  submitButton,
} from "../../Forms/sharedStyles";
import { cardStackStyles, sectionPaperStyles } from "../styles";

interface PersonalInfoTabProps {
  employee: Employee;
  onEmployeeUpdated: (employee: Employee) => void;
  onEmployeeRefresh: () => Promise<void> | void;
  /**
   * Autoservicio (Mi Panel → Datos): solo las secciones que el empleado
   * mantiene (personal, identificación y vehículos), guardadas siempre por la
   * vía de `updateMyProfile`, con una tarjeta con su propio "Editar". Oculta
   * contrato, compensación y acceso al sistema (los administra gerencia).
   */
  selfService?: boolean;
}

// Cada sección conserva el mismo layout; sus campos se activan con el botón
// "Editar" de su encabezado.
type EditSection = "personal" | "identity" | "vehicles" | "contract" | "payment";

// Celda de dato etiquetado para la vista de solo lectura. El `span` solo
// aplica desde sm: en teléfonos la grilla es de una columna, y un `span 2`
// crearía una segunda columna implícita que aprieta el resto de los datos.
const InfoCell: React.FC<{
  label: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  span?: number;
}> = ({ label, icon, children, span }) => (
  <Box sx={{ gridColumn: span && span > 1 ? { xs: "auto", sm: `span ${span}` } : undefined }}>
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
      {icon && (
        <Box sx={{ display: "flex", color: "text.disabled", lineHeight: 1 }}>{icon}</Box>
      )}
      <Typography
        variant="caption"
        sx={{ color: "text.secondary", fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", fontSize: "0.6875rem" }}
      >
        {label}
      </Typography>
    </Box>
    <Typography component="div" variant="body2" sx={{ fontWeight: 600, color: "text.primary" }}>
      {children}
    </Typography>
  </Box>
);

// Grid de dos columnas que colapsa a una en móvil.
const InfoGrid: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Box
    sx={{
      display: "grid",
      gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
      gap: { xs: 2, sm: 2.5 },
      pt: 1,
    }}
  >
    {children}
  </Box>
);

const formatDate = (value?: string | null): string => {
  if (!value) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
};

// Convierte "YYYY-MM-DD" a un Date local (medianoche) para los DatePickers.
const parseStoredDate = (value: string | null | undefined): Date | null => {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : null;
};

// Valor inicial del formulario (estado editable) a partir del empleado. La
// cédula y los teléfonos se guardan solo con dígitos; aquí se muestran con su
// máscara y se vuelven a "limpiar" antes de comparar/guardar.
const buildFormFromEmployee = (employee: Employee) => ({
  firstName: employee.firstName ?? "",
  lastName: employee.lastName ?? "",
  preferredName: employee.preferredName ?? "",
  email: employee.email ?? "",
  primaryPhone: maskPhone(employee.primaryPhone ?? ""),
  secondaryPhone: maskPhone(employee.secondaryPhone ?? ""),
  positions: getEmployeePositions(employee),
  gender: employee.gender ?? "",
  nationalIdType: (employee.nationalIdType ?? "cedula") as NationalIdType,
  nationalId: formatNationalId(
    (employee.nationalIdType ?? "cedula") as NationalIdType,
    employee.nationalId ?? "",
  ),
  nationality: employee.nationality ?? DEFAULT_NATIONALITY,
  birthDate: employee.birthDate ?? "",
  address: employee.address ?? "",
  vehicles: (employee.vehicles ?? (employee.vehiclePlates ?? []).map((p) => ({ plate: p, type: DEFAULT_VEHICLE_TYPE as VehicleType }))) as VehicleEntry[],
  contractStartDate: employee.contractStartDate ?? "",
  terminationDate: employee.terminationDate ?? "",
  terminationReason: employee.terminationReason ?? "",
  terminationNotes: employee.terminationNotes ?? "",
  scheduledTerminationDate: employee.scheduledTerminationDate ?? "",
  scheduledTerminationReason: employee.scheduledTerminationReason ?? "",
  hourlyRate: employee.hourlyRate != null ? String(employee.hourlyRate) : "",
  vacationDays: employee.vacationDays != null ? String(employee.vacationDays) : "",
});

// "X años Y meses Z días" entre dos fechas YYYY-MM-DD (calculado al vuelo).
// Devuelve null cuando no hay fecha de inicio o el rango no es válido, para que
// la interfaz pueda mostrar un texto claro en vez de un guion.
const formatTenure = (start?: string | null, end?: string | null): string | null => {
  const parse = (value?: string | null): Date | null => {
    const match = value ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null;
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
  };
  // Suma meses conservando el día, sin desbordar (31 ene + 1 mes = 28/29 feb).
  const addMonths = (date: Date, months: number): Date => {
    const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(date.getDate(), lastDay));
    return target;
  };
  const daysBetween = (from: Date, to: Date): number =>
    Math.round((to.getTime() - from.getTime()) / 86_400_000);

  const from = parse(start);
  const to = parse(end) ?? new Date();
  if (!from || to.getTime() < from.getTime()) return null;

  let months =
    (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  let days = daysBetween(addMonths(from, months), to);
  if (days < 0) {
    months -= 1;
    days = daysBetween(addMonths(from, months), to);
  }
  if (months < 0 || days < 0) return null;

  const years = Math.floor(months / 12);
  const restMonths = months % 12;
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} año${years === 1 ? "" : "s"}`);
  if (restMonths > 0) parts.push(`${restMonths} mes${restMonths === 1 ? "" : "es"}`);
  if (days > 0) parts.push(`${days} día${days === 1 ? "" : "s"}`);
  return parts.length > 0 ? parts.join(" ") : "0 días";
};

// Read-only personal data plus the pay-related fields and the contract /
// termination data (only Gerencia/Administrativo can edit the latter).
const PersonalInfoTab: React.FC<PersonalInfoTabProps> = ({
  employee,
  onEmployeeUpdated,
  onEmployeeRefresh,
  selfService = false,
}) => {
  const dispatch = useDispatch<AppDispatch>();
  const theme = useTheme();
  const isSmallScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const { currentUser, userPermissions } = useAuthContext();
  const { showNotification } = useAppNotifications();

  const canEdit = userPermissions.includes(PERMISSION_CODES.EDIT_EMPLOYEES);
  // Autoservicio: cuando la ficha es la del propio usuario, puede mantener sus
  // datos personales aunque no administre la planilla (misma vía que su panel).
  // En Mi Panel ya es sus propios datos, así que el autoservicio es implícito.
  const isSelf = currentUser?.employeeId != null && currentUser.employeeId === employee.id;
  const canEditOwnData =
    selfService || (isSelf && userPermissions.includes(PERMISSION_CODES.VIEW_MY_PANEL));
  // Sin permiso de planilla, el empleado solo puede tocar sus secciones propias.
  const selfOnly = selfService || (canEditOwnData && !canEdit);
  const canManageUser = userPermissions.includes(PERMISSION_CODES.EDIT_USER) || userPermissions.includes(PERMISSION_CODES.CREATE_USERS);
  // Estas columnas llegan vacías cuando el backend las oculta, así que sin el
  // permiso no se muestran: si se mostraran, "no hay dato" se confundiría con
  // "no te lo puedo mostrar".
  const canSeePayroll = userPermissions.includes(PERMISSION_CODES.VIEW_PAYMENTS);
  const canSeeVacationBalance = userPermissions.includes(PERMISSION_CODES.VIEW_VACATIONS);
  const canSeeCompensation = canSeePayroll || canSeeVacationBalance;
  // En su propio panel el empleado ve siempre su nombre preferido y dirección;
  // el backend solo omite esos campos a roles que no pueden ver la planilla.
  const canSeePrivateData =
    selfService || userPermissions.includes(PERMISSION_CODES.VIEW_EMPLOYEES);
  // El nombre preferido se muestra solo si llegó y el rol puede verlo; el
  // backend lo omite, así que sin permiso vendría vacío y no habría nada que
  // ocultar salvo el hueco en el grid.
  const showPreferredName = canSeePrivateData && Boolean(employee.preferredName);
  const showAddress = canSeePrivateData;
  // La tarjeta de cuenta de acceso solo aplica a quien administra usuarios o ve
  // planilla; para el propio empleado su ficha no la necesita.
  const canViewAccount = !selfService && (canSeePrivateData || canManageUser);

  const [form, setForm] = useState(() => buildFormFromEmployee(employee));
  const [hasTermination, setHasTermination] = useState(Boolean(employee.terminationDate));
  const [isSaving, setIsSaving] = useState(false);
  const [editingSection, setEditingSection] = useState<EditSection | null>(null);
  const [isActivatingAccess, setIsActivatingAccess] = useState(false);
  const [isAssigningRole, setIsAssigningRole] = useState(false);
  // Cuenta de acceso del empleado (usuario + roles). Permite avisar cuando la
  // cuenta quedó sin rol, que deja al usuario sin ver nada en la app.
  const [access, setAccess] = useState<EmployeeAccess | null>(null);
  // Credenciales temporales recién creadas: mientras no sean null, el diálogo
  // que las muestra permanece abierto (solo se entregan una vez).
  const [credentials, setCredentials] = useState<{
    username?: string;
    tempPassword?: string;
  } | null>(null);

  // Secciones que el propio empleado puede mantener (contacto, documento,
  // residencia y vehículos). Puesto, contrato y compensación siguen siendo de
  // administración.
  const SELF_SERVICE_SECTIONS: readonly EditSection[] = ["personal", "identity", "vehicles"];
  const canEditSection = (section: EditSection) =>
    canEdit || (canEditOwnData && SELF_SERVICE_SECTIONS.includes(section));
  // Los campos de una sección solo aceptan cambios cuando esa sección está en
  // edición (botón "Editar" en su encabezado).
  const isEditing = (section: EditSection) => canEditSection(section) && editingSection === section;

  useEffect(() => {
    setForm(buildFormFromEmployee(employee));
    setHasTermination(Boolean(employee.terminationDate));
  }, [employee]);

  // Estado de la cuenta de acceso (se recarga al cambiar de empleado).
  useEffect(() => {
    if (!canViewAccount) {
      setAccess(null);
      return undefined;
    }
    let cancelled = false;
    getEmployeeAccess(employee.id)
      .then((data) => {
        if (!cancelled) setAccess(data);
      })
      .catch(() => {
        if (!cancelled) setAccess(null);
      });
    return () => {
      cancelled = true;
    };
  }, [employee.id, canViewAccount]);

  // Vuelve a los valores guardados y sale del modo edición.
  const resetForm = () => {
    setForm(buildFormFromEmployee(employee));
    setHasTermination(Boolean(employee.terminationDate));
    setEditingSection(null);
  };

  const update = (field: Exclude<keyof typeof form, "positions" | "vehicles" | "vehiclePlates" | "nationalIdType">, value: string) =>
    setForm((prev) => ({ ...prev, [field]: value }));

  const birthAge = (() => {
    const birth = parseStoredDate(employee.birthDate);
    if (!birth) return null;
    const today = new Date();
    let age = today.getFullYear() - birth.getFullYear();
    if (
      today.getMonth() < birth.getMonth() ||
      (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate())
    ) {
      age -= 1;
    }
    return age >= 0 ? age : null;
  })();

  const rateValue = form.hourlyRate.trim() === "" ? null : Number(form.hourlyRate);
  const daysValue = form.vacationDays.trim() === "" ? null : Number(form.vacationDays);
  const rateInvalid = rateValue !== null && (!Number.isFinite(rateValue) || rateValue < 0);
  const daysInvalid = daysValue !== null && (!Number.isInteger(daysValue) || daysValue < 0);
  // Nombre y apellido son NOT NULL en la base; el correo es opcional pero debe
  // tener formato válido si se ingresa.
  const firstNameInvalid = form.firstName.trim() === "";
  const lastNameInvalid = form.lastName.trim() === "";
  const emailInvalid =
    form.email.trim() !== "" &&
    !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(form.email.trim());
  const contactInvalid = firstNameInvalid || lastNameInvalid || emailInvalid;
  const terminationInvalid =
    hasTermination &&
    Boolean(form.terminationDate && form.contractStartDate) &&
    new Date(form.terminationDate).getTime() < new Date(form.contractStartDate).getTime();

  // Si el empleado no tiene fecha de ingreso registrada se usa la fecha en que
  // se creó el registro como referencia.
  const tenureStart = form.contractStartDate || employee.createdAt || null;
  const tenure = useMemo(
    () =>
      formatTenure(
        tenureStart,
        hasTermination ? form.terminationDate : undefined,
      ),
    [tenureStart, form.terminationDate, hasTermination],
  );

  const savedVehicles = (employee.vehicles ?? (employee.vehiclePlates ?? []).map((p) => ({ plate: p, type: DEFAULT_VEHICLE_TYPE }))) as VehicleEntry[];

  const isDirty =
    (form.firstName.trim() || null) !== (employee.firstName ?? null) ||
    (form.lastName.trim() || null) !== (employee.lastName ?? null) ||
    (form.preferredName.trim() || null) !== (employee.preferredName ?? null) ||
    (form.email.trim() || null) !== (employee.email ?? null) ||
    (normalizeNationalId(form.nationalIdType, form.nationalId) || null) !==
      (employee.nationalId ?? null) ||
    form.nationalIdType !== (employee.nationalIdType ?? "cedula") ||
    form.nationality !== (employee.nationality ?? DEFAULT_NATIONALITY) ||
    (form.birthDate || null) !== (employee.birthDate ?? null) ||
    (form.address.trim() || null) !== (employee.address ?? null) ||
    JSON.stringify(form.vehicles) !== JSON.stringify(savedVehicles) ||
    (digitsOnly(form.primaryPhone) || null) !== (employee.primaryPhone ?? null) ||
    (digitsOnly(form.secondaryPhone) || null) !== (employee.secondaryPhone ?? null) ||
    form.positions.join(",") !== getEmployeePositions(employee).join(",") ||
    (form.gender.trim() || null) !== (employee.gender ?? null) ||
    (form.contractStartDate || null) !== (employee.contractStartDate ?? null) ||
    (hasTermination ? form.terminationDate || null : null) !==
      (employee.terminationDate ?? null) ||
    (hasTermination ? form.terminationReason || null : null) !==
      (employee.terminationReason ?? null) ||
    (hasTermination ? form.terminationNotes.trim() || null : null) !==
      (employee.terminationNotes ?? null) ||
    (form.scheduledTerminationDate || null) !== (employee.scheduledTerminationDate ?? null) ||
    (form.scheduledTerminationReason || null) !== (employee.scheduledTerminationReason ?? null) ||
    (rateValue ?? null) !== (employee.hourlyRate ?? null) ||
    (daysValue ?? null) !== (employee.vacationDays ?? null);

  const handleSave = async () => {
    if (form.positions.length === 0) {
      showNotification("Elige al menos un puesto", { severity: "warning" });
      return;
    }
    if (rateInvalid || daysInvalid || terminationInvalid || contactInvalid || identityError(form) !== "") {
      showNotification("Revisa los valores ingresados", { severity: "warning" });
      return;
    }
    setIsSaving(true);
    try {
      // Autoservicio: el empleado guarda solo sus campos propios por la vía de
      // Mi Panel (el servidor filtra por lista blanca).
      if (selfOnly) {
        await updateMyProfile({
          email: form.email.trim() || null,
          preferredName: form.preferredName.trim() || null,
          primaryPhone: digitsOnly(form.primaryPhone) || null,
          secondaryPhone: digitsOnly(form.secondaryPhone) || null,
          gender: form.gender.trim() || null,
          nationalIdType: form.nationalIdType,
          nationalId: normalizeNationalId(form.nationalIdType, form.nationalId) || null,
          nationality: form.nationality,
          birthDate: form.birthDate || null,
          address: form.address.trim() || null,
          vehicles: form.vehicles,
        });
        await onEmployeeRefresh();
        setEditingSection(null);
        showNotification("Datos guardados", { severity: "success" });
        return;
      }
      const updated = await dispatch(
        updateEmployee({
          id: employee.id,
          updatedEmployee: {
            firstName: form.firstName.trim(),
            lastName: form.lastName.trim(),
            preferredName: form.preferredName.trim() || null,
            email: form.email.trim() || null,
            primaryPhone: digitsOnly(form.primaryPhone) || null,
            secondaryPhone: digitsOnly(form.secondaryPhone) || null,
            position: form.positions[0],
            positions: form.positions,
            gender: (form.gender.trim() || null) as Employee["gender"],
            nationalIdType: form.nationalIdType,
            nationalId: normalizeNationalId(form.nationalIdType, form.nationalId) || null,
            nationality: form.nationality,
            birthDate: form.birthDate || null,
            address: form.address.trim() || null,
            vehicles: form.vehicles,
            contractStartDate: form.contractStartDate || null,
            terminationDate: hasTermination ? form.terminationDate || null : null,
            terminationReason: hasTermination ? form.terminationReason || null : null,
            terminationNotes: hasTermination ? form.terminationNotes.trim() || null : null,
            scheduledTerminationDate: !hasTermination ? form.scheduledTerminationDate || null : null,
            scheduledTerminationReason: !hasTermination ? form.scheduledTerminationReason || null : null,
            hourlyRate: rateValue,
            vacationDays: daysValue,
          } as Partial<Employee>,
        }),
      ).unwrap();
      await onEmployeeRefresh();
      if (updated) onEmployeeUpdated(updated);
      setEditingSection(null);
      showNotification("Datos guardados", { severity: "success" });
      // Cambiar el puesto mueve la cuenta al rol de ese puesto: se vuelve a leer.
      getEmployeeAccess(employee.id)
        .then(setAccess)
        .catch(() => undefined);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "No se pudieron guardar los datos";
      showNotification(message, { severity: "error" });
    } finally {
      setIsSaving(false);
    }
  };

  // Crea (o recupera) la cuenta de login del empleado. La contraseña temporal
  // solo llega en la respuesta cuando la cuenta es nueva.
  const handleActivateAccess = async () => {
    if (!canEdit || isActivatingAccess) return;
    setIsActivatingAccess(true);
    try {
      const result = await linkEmployeeToUser(employee.id);
      if (result.created && result.tempPassword) {
        setCredentials({ username: result.username, tempPassword: result.tempPassword });
      } else {
        showNotification("El empleado ya tiene acceso al sistema", { severity: "info" });
      }
      // La cuenta pudo quedar sin rol (o haberse reparado al re-vincular).
      setAccess(await getEmployeeAccess(employee.id));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "No se pudo activar el acceso al sistema";
      showNotification(message, { severity: "error" });
    } finally {
      setIsActivatingAccess(false);
    }
  };

  // Roles de acceso que le corresponden a sus puestos (uno por puesto).
  const expectedRoleName = getRoleNamesForPositions(getEmployeePositions(employee)).join(", ");
  const hasSeveralPositions = getEmployeePositions(employee).length > 1;

  // Asigna el rol de su puesto cuando la cuenta quedó sin rol.
  const handleAssignDefaultRole = async () => {
    if (!canEdit || isAssigningRole) return;
    setIsAssigningRole(true);
    try {
      const updated = await assignDefaultEmployeeRole(employee.id);
      setAccess(updated);
      showNotification(
        `Se ${updated.roles.length > 1 ? "asignaron los roles" : "asignó el rol"} "${updated.roles.map((role) => role.name).join(", ") || expectedRoleName}" a la cuenta`,
        { severity: "success" },
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "No se pudo asignar el rol";
      showNotification(message, { severity: "error" });
    } finally {
      setIsAssigningRole(false);
    }
  };

  // Botón "Editar" a la derecha del título de cada sección.
  const editAction = (section: EditSection) =>
    canEditSection(section) && editingSection !== section ? (
      <Button
        size="small"
        variant="text"
        startIcon={<IconPencil size={16} />}
        onClick={() => setEditingSection(section)}
        disabled={isSaving}
        sx={{ textTransform: "none", fontWeight: 600, flexShrink: 0 }}
      >
        Editar
      </Button>
    ) : undefined;

  return (
    <>
      <Box sx={cardStackStyles}>
        {/* ── Información personal ── */}
        <Paper elevation={0} sx={sectionPaperStyles(theme)}>
          <SectionHeader
            icon={<IconId size={20} stroke={1.5} />}
            title="Información personal"
            description="Datos de contacto y perfil laboral del empleado."
            actions={editAction("personal")}
          />

          {!isEditing("personal") ? (
            <InfoGrid>
              {/* El span del nombre deja el hueco al nombre preferido; si el apodo
                  no se puede ver, el nombre completo ocupa la fila entera. */}
              <InfoCell label="Nombre completo" icon={<IconUser size={13} />} span={showPreferredName ? 1 : 2}>
                {employee.firstName} {employee.lastName}
              </InfoCell>
              {showPreferredName && (
                <InfoCell label="Nombre preferido" icon={<IconUser size={13} />}>
                  {employee.preferredName}
                </InfoCell>
              )}
              <InfoCell label="Puesto" icon={<IconBriefcase size={13} />}>
                {getEmployeePositionsLabel(
                  employee,
                  (employee.gender || null) as EmployeeGender | null,
                ) || "Sin puesto"}
              </InfoCell>
              <InfoCell label="Género" icon={<IconUserCircle size={13} />}>
                {employee.gender || "Sin especificar"}
              </InfoCell>
              <InfoCell label="Teléfono" icon={<IconPhone size={13} />}>
                {employee.primaryPhone
                  ? maskPhone(employee.primaryPhone)
                  : "Sin teléfono registrado"}
                {employee.secondaryPhone ? (
                  <Typography component="span" sx={{ color: "text.secondary", fontWeight: 500 }}>
                    {" · "}{maskPhone(employee.secondaryPhone)}
                  </Typography>
                ) : null}
              </InfoCell>
              <InfoCell label="Correo electrónico" icon={<IconMail size={13} />}>
                {employee.email || "Sin correo registrado"}
              </InfoCell>
            </InfoGrid>
          ) : (
          <Grid container spacing={{ xs: 2, sm: 2.5 }}>
            <Grid item xs={12} sm={6}>
              <TextfieldComponent
                name="firstName"
                label="Nombre"
                placeholder="Ej: Juan"
                icon={<IconUser size={20} color={theme.palette.text.secondary} />}
                value={form.firstName}
                onChange={(event) => update("firstName", event.target.value)}
                disabled={!isEditing("personal") || isSaving || selfOnly}
                error={firstNameInvalid}
                helperText={firstNameInvalid ? "El nombre es obligatorio" : undefined}
                inputProps={{ maxLength: 100 }}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextfieldComponent
                name="lastName"
                label="Apellido"
                placeholder="Ej: Pérez"
                icon={<IconUser size={20} color={theme.palette.text.secondary} />}
                value={form.lastName}
                onChange={(event) => update("lastName", event.target.value)}
                disabled={!isEditing("personal") || isSaving || selfOnly}
                error={lastNameInvalid}
                helperText={lastNameInvalid ? "El apellido es obligatorio" : undefined}
                inputProps={{ maxLength: 100 }}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <PlaceholderSelect
                label="Género"
                placeholder="Selecciona"
                icon={<IconUserCircle size={20} color={theme.palette.text.secondary} />}
                value={form.gender}
                disabled={!isEditing("personal") || isSaving}
                onChange={(event) => update("gender", String(event.target.value))}
              >
                <MenuItem value="">Sin especificar</MenuItem>
                {EMPLOYEE_GENDERS.map((gen) => (
                  <MenuItem key={gen} value={gen}>
                    {gen}
                  </MenuItem>
                ))}
              </PlaceholderSelect>
            </Grid>
            <Grid item xs={12} sm={6}>
              <PositionSelect
                label="Puestos"
                placeholder="Selecciona"
                icon={<IconBriefcase size={20} color={theme.palette.text.secondary} />}
                value={form.positions}
                gender={form.gender}
                disabled={!isEditing("personal") || isSaving || selfOnly}
                onChange={(positions) => setForm((prev) => ({ ...prev, positions }))}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextfieldComponent
                name="primaryPhone"
                label="Teléfono principal"
                placeholder="Ej: 8312-3456"
                icon={<IconPhone size={20} color={theme.palette.text.secondary} />}
                value={form.primaryPhone}
                onChange={(event) => update("primaryPhone", maskPhone(event.target.value))}
                disabled={!isEditing("personal") || isSaving}
                inputProps={{ inputMode: "tel", maxLength: 9 }}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextfieldComponent
                name="secondaryPhone"
                label="Teléfono secundario"
                placeholder="Ej: 8312-3456"
                icon={<IconPhone size={20} color={theme.palette.text.secondary} />}
                value={form.secondaryPhone}
                onChange={(event) => update("secondaryPhone", maskPhone(event.target.value))}
                disabled={!isEditing("personal") || isSaving}
                inputProps={{ inputMode: "tel", maxLength: 9 }}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextfieldComponent
                name="email"
                label="Correo electrónico"
                placeholder="Ej: juan.perez@empresa.com"
                icon={<IconMail size={20} color={theme.palette.text.secondary} />}
                value={form.email}
                onChange={(event) => update("email", event.target.value)}
                disabled={!isEditing("personal") || isSaving}
                error={emailInvalid}
                helperText={
                  emailInvalid
                    ? "Ingresa un correo válido"
                    : "Con este correo se crea la cuenta de acceso al sistema"
                }
                inputProps={{ maxLength: 150 }}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextfieldComponent
                name="preferredName"
                label="Nombre preferido (apodo)"
                placeholder="Ej: Juancho"
                icon={<IconUser size={20} color={theme.palette.text.secondary} />}
                value={form.preferredName}
                onChange={(event) => update("preferredName", event.target.value)}
                disabled={!isEditing("personal") || isSaving}
                helperText="Cómo prefiere que le llamen. Se usa en listas y notificaciones."
                inputProps={{ maxLength: 100 }}
              />
            </Grid>
          </Grid>
          )}
        </Paper>

        {/* ── Identificación y residencia ── */}
        <Paper elevation={0} sx={sectionPaperStyles(theme)}>
          <SectionHeader
            icon={<IconId size={20} stroke={1.5} />}
            title="Identificación y residencia"
            description="Documento (cédula, DIMEX o pasaporte), nacionalidad, nacimiento y dirección."
            actions={editAction("identity")}
          />

          {!isEditing("identity") ? (
            <InfoGrid>
              <InfoCell
                label={NATIONAL_ID_TYPE_LABELS[(employee.nationalIdType ?? "cedula") as NationalIdType].split(" (")[0]}
                icon={<IconId size={13} />}
              >
                {employee.nationalId
                  ? formatNationalId(
                      (employee.nationalIdType ?? "cedula") as NationalIdType,
                      employee.nationalId,
                    )
                  : "Sin documento"}
              </InfoCell>
              <InfoCell label="Nacionalidad" icon={<IconWorld size={13} />}>
                <Box component="span" aria-hidden sx={{ mr: 0.5 }}>
                  {getFlagEmoji(employee.nationality ?? DEFAULT_NATIONALITY)}
                </Box>
                {countryLabel(employee.nationality ?? DEFAULT_NATIONALITY).split(" ").slice(1).join(" ")}
              </InfoCell>
              <InfoCell label="Fecha de nacimiento" icon={<IconCake size={13} />}>
                {employee.birthDate ? (
                  <>
                    {formatDate(employee.birthDate)}
                    {birthAge !== null && (
                      <Typography component="span" sx={{ color: "text.secondary", fontWeight: 500 }}>
                        {" · "}{birthAge} años
                      </Typography>
                    )}
                  </>
                ) : (
                  "Sin registrar"
                )}
              </InfoCell>
              {showAddress && (
                <InfoCell label="Dirección" icon={<IconMapPin size={13} />}>
                  {employee.address || "Sin dirección registrada"}
                </InfoCell>
              )}
            </InfoGrid>
          ) : (
            <Grid container spacing={{ xs: 2, sm: 2.5 }}>
              <IdentityFields
                value={{
                  nationalIdType: form.nationalIdType,
                  nationalId: form.nationalId,
                  nationality: form.nationality,
                }}
                onChange={(identity) => setForm((prev) => ({ ...prev, ...identity }))}
                disabled={isSaving}
                iconColor={theme.palette.text.secondary}
              />
              <Grid item xs={12} sm={6}>
                <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={es}>
                  <DatePicker
                    label="Fecha de nacimiento"
                    value={parseStoredDate(form.birthDate)}
                    onChange={(date) =>
                      update("birthDate", date && !Number.isNaN(date.getTime()) ? format(date, "yyyy-MM-dd") : "")
                    }
                    format="d MMM yyyy"
                    maxDate={new Date()}
                    minDate={new Date(1900, 0, 1)}
                    openTo="year"
                    views={["year", "month", "day"]}
                    slots={{ toolbar: () => null }}
                    disabled={isSaving}
                    slotProps={{ textField: { size: "small", fullWidth: true } }}
                  />
                </LocalizationProvider>
              </Grid>
              <Grid item xs={12}>
                <TextfieldComponent
                  name="address"
                  label="Dirección"
                  placeholder="Provincia, cantón, distrito y otras señas"
                  icon={<IconMapPin size={20} color={theme.palette.text.secondary} />}
                  value={form.address}
                  onChange={(event) => update("address", event.target.value)}
                  disabled={isSaving}
                  multiline
                  minRows={2}
                  inputProps={{ maxLength: 500 }}
                />
              </Grid>
            </Grid>
          )}
        </Paper>

        {/* ── Contrato y egreso ── (no aplica al autoservicio) */}
        {!selfService && (
        <Paper elevation={0} sx={sectionPaperStyles(theme)}>
          <SectionHeader
            icon={<IconFileText size={20} stroke={1.5} />}
            title="Contrato y egreso"
            description="Fechas de ingreso y finalización, con el motivo del egreso."
            actions={editAction("contract")}
          />

          {!isEditing("contract") ? (
            <>
              {/* Scheduled termination banner */}
              {employee.scheduledTerminationDate && !employee.terminationDate && (() => {
                const { colors } = theme.tokens;
                const target = parseStoredDate(employee.scheduledTerminationDate);
                const daysLeft = target ? differenceInCalendarDays(target, new Date()) : null;
                const countdown =
                  daysLeft === null
                    ? null
                    : daysLeft <= 0
                      ? "Hoy"
                      : daysLeft === 1
                        ? "Mañana"
                        : `En ${daysLeft} días`;
                const reason = employee.scheduledTerminationReason
                  ? TERMINATION_REASON_LABELS[
                      employee.scheduledTerminationReason as keyof typeof TERMINATION_REASON_LABELS
                    ] ?? employee.scheduledTerminationReason
                  : null;
                return (
                  <Box
                    role="status"
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1.5,
                      mb: 2,
                      p: 1.5,
                      borderRadius: "12px",
                      border: `1px solid ${colors.warning}55`,
                      backgroundColor: colors.warningSoft,
                    }}
                  >
                    <Box
                      aria-hidden
                      sx={{
                        width: 36,
                        height: 36,
                        flexShrink: 0,
                        display: "grid",
                        placeItems: "center",
                        borderRadius: "10px",
                        color: colors.warningDark,
                        backgroundColor: `${colors.warning}26`,
                      }}
                    >
                      <IconCalendarClock size={20} stroke={1.75} />
                    </Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography
                        sx={{
                          fontSize: "0.6875rem",
                          fontWeight: 700,
                          letterSpacing: "0.06em",
                          textTransform: "uppercase",
                          color: colors.warningDark,
                        }}
                      >
                        Finalización programada
                      </Typography>
                      <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "text.primary" }}>
                        {formatDate(employee.scheduledTerminationDate)}
                      </Typography>
                      {reason && (
                        <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary" }}>
                          Motivo: {reason}
                        </Typography>
                      )}
                    </Box>
                    {countdown && (
                      <Box
                        sx={{
                          flexShrink: 0,
                          px: 1.25,
                          py: 0.5,
                          borderRadius: 999,
                          fontSize: "0.75rem",
                          fontWeight: 700,
                          color: colors.warningDark,
                          backgroundColor: `${colors.warning}26`,
                        }}
                      >
                        {countdown}
                      </Box>
                    )}
                  </Box>
                );
              })()}
              <InfoGrid>
                {/* Estado laboral: lo deriva la fecha de egreso, no la cuenta.
                    Ocupa la fila entera para que el grid cierre parejo con y
                            sin egreso: estado(2) + ingreso/antigüedad + egreso/motivo + notas(2). */}
                <InfoCell label="Estado" icon={<IconActivity size={13} />} span={2}>
                  <StatusBadge
                    size="small"
                    tone={employee.isActive === false ? "default" : "success"}
                    label={employee.isActive === false ? "Inactivo" : "Activo"}
                  />
                </InfoCell>
                <InfoCell label="Fecha de ingreso" icon={<IconCalendarCheck size={13} />}>
                  {employee.contractStartDate
                    ? formatDate(employee.contractStartDate)
                    : "Sin fecha registrada"}
                </InfoCell>
                <InfoCell label="Antigüedad" icon={<IconClockHour3 size={13} />}>
                  {tenure ?? "Sin registrar"}
                </InfoCell>
                {employee.terminationDate && (
                  <>
                    <InfoCell label="Fecha de egreso" icon={<IconCalendarX size={13} />}>
                      {formatDate(employee.terminationDate)}
                    </InfoCell>
                    <InfoCell label="Motivo del egreso" icon={<IconFileText size={13} />}>
                      {employee.terminationReason
                        ? TERMINATION_REASON_LABELS[
                            employee.terminationReason as keyof typeof TERMINATION_REASON_LABELS
                          ] ?? employee.terminationReason
                        : "No registrado"}
                    </InfoCell>
                    {employee.terminationNotes && (
                      <InfoCell label="Notas" icon={<IconFileText size={13} />} span={2}>
                        {employee.terminationNotes}
                      </InfoCell>
                    )}
                  </>
                )}
              </InfoGrid>
            </>
          ) : (
          <>
          <Grid container spacing={{ xs: 2, sm: 2.5 }}>
            <Grid item xs={12} sm={6}>
              <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={es}>
                <DatePicker
                  label="Fecha de ingreso"
                  value={parseStoredDate(form.contractStartDate)}
                  onChange={(date) =>
                    update("contractStartDate", date ? format(date, "yyyy-MM-dd") : "")
                  }
                  format="d MMM yyyy"
                  slots={{ toolbar: () => null }}
                  disabled={!isEditing("contract") || isSaving}
                  slotProps={{ textField: { size: "small", fullWidth: true } }}
                />
              </LocalizationProvider>
            </Grid>
            <Grid item xs={12} sm={6}>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  height: "100%",
                  minHeight: 40,
                }}
              >
                <IconClockHour3 size={16} style={{ color: "text.secondary", flexShrink: 0 }} />
                <Typography variant="body2" sx={{ color: "text.secondary" }}>
                  Antigüedad:{" "}
                  {tenure ? (
                    <Box component="span" sx={{ fontWeight: 700, color: "text.primary" }}>
                      {tenure}
                    </Box>
                  ) : (
                    <Box component="span" sx={{ fontWeight: 500 }}>
                      {form.contractStartDate || employee.createdAt
                        ? "Revisa las fechas"
                        : "Sin fecha de registro"}
                    </Box>
                  )}
                </Typography>
              </Box>
            </Grid>
          </Grid>

          <Divider sx={{ my: 2.5 }} />

          {canEdit && (
            <FormControlLabel
              control={
                <Switch
                  checked={hasTermination}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setHasTermination(checked);
                    if (checked && !form.terminationDate) {
                      update("terminationDate", new Date().toISOString().slice(0, 10));
                    }
                  }}
                  disabled={!isEditing("contract") || isSaving}
                />
              }
              label="El empleado finalizó labores"
            />
          )}

          {hasTermination && (
            <>
              <Grid container spacing={{ xs: 2, sm: 2.5 }} sx={{ mt: 0.5 }}>
                <Grid item xs={12} sm={6}>
                  <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={es}>
                    <DatePicker
                      label="Fecha de finalización"
                      value={parseStoredDate(form.terminationDate)}
                      onChange={(date) =>
                        update("terminationDate", date ? format(date, "yyyy-MM-dd") : "")
                      }
                      format="d MMM yyyy"
                      slots={{ toolbar: () => null }}
                      disabled={!isEditing("contract") || isSaving}
                      slotProps={{
                        textField: {
                          size: "small",
                          fullWidth: true,
                          error: terminationInvalid,
                          helperText: terminationInvalid
                            ? "No puede ser anterior a la fecha de ingreso"
                            : undefined,
                        },
                      }}
                    />
                  </LocalizationProvider>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <PlaceholderSelect
                    label="Motivo del egreso"
                    placeholder="Selecciona"
                    icon={<IconFileText size={20} color={theme.palette.text.secondary} />}
                    formatValue={(value) =>
                      TERMINATION_REASON_LABELS[value as keyof typeof TERMINATION_REASON_LABELS] ?? String(value)
                    }
                    value={form.terminationReason}
                    disabled={!isEditing("contract") || isSaving}
                    onChange={(event) => update("terminationReason", event.target.value)}
                  >
                    {EMPLOYEE_TERMINATION_REASONS.map((reason) => (
                      <MenuItem key={reason} value={reason}>
                        {TERMINATION_REASON_LABELS[reason]}
                      </MenuItem>
                    ))}
                  </PlaceholderSelect>
                </Grid>
                <Grid item xs={12}>
                  <TextfieldComponent
                    name="terminationNotes"
                    label="Notas del egreso"
                    placeholder="Detalles adicionales (opcional)"
                    icon={<IconFileText size={20} color={theme.palette.text.secondary} />}
                    value={form.terminationNotes}
                    onChange={(event) => update("terminationNotes", event.target.value)}
                    disabled={!isEditing("contract") || isSaving}
                    multiline
                    minRows={2}
                    inputProps={{ maxLength: 2000 }}
                  />
                </Grid>
              </Grid>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  mt: 1.5,
                  color: theme.palette.text.secondary,
                }}
              >
                <IconInfoCircle size={16} />
                <Typography variant="caption">
                  Al guardar con fecha de finalización, el empleado queda como inactivo.
                </Typography>
              </Box>
            </>
          )}

          {!hasTermination && employee.terminationDate && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, color: "text.secondary" }}>
              <IconInfoCircle size={16} />
              <Typography variant="body2">
                Empleado activo. Último egreso registrado: {formatDate(employee.terminationDate)}
              </Typography>
            </Box>
          )}

          {/* Scheduled (future) termination — only visible when not already terminated */}
          {!hasTermination && (
            <>
              <Divider sx={{ my: 2.5 }} />
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5 }}>
                <IconCalendarClock size={17} style={{ color: theme.palette.warning.main, flexShrink: 0 }} />
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  Programar finalización de labores
                </Typography>
              </Box>
              <Grid container spacing={{ xs: 2, sm: 2.5 }}>
                <Grid item xs={12} sm={6}>
                  <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={es}>
                    <DatePicker
                      label="Fecha de finalización programada"
                      value={parseStoredDate(form.scheduledTerminationDate)}
                      onChange={(date) =>
                        update("scheduledTerminationDate", date ? format(date, "yyyy-MM-dd") : "")
                      }
                      format="d MMM yyyy"
                      minDate={new Date()}
                      slots={{ toolbar: () => null }}
                      disabled={!isEditing("contract") || isSaving}
                      slotProps={{ textField: { size: "small", fullWidth: true } }}
                    />
                  </LocalizationProvider>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <PlaceholderSelect
                    label="Motivo (opcional)"
                    placeholder="Selecciona"
                    icon={<IconFileText size={20} color={theme.palette.text.secondary} />}
                    formatValue={(value) =>
                      TERMINATION_REASON_LABELS[value as keyof typeof TERMINATION_REASON_LABELS] ?? String(value)
                    }
                    value={form.scheduledTerminationReason}
                    disabled={!isEditing("contract") || isSaving || !form.scheduledTerminationDate}
                    onChange={(event) => update("scheduledTerminationReason", event.target.value)}
                  >
                    <MenuItem value="">Sin especificar</MenuItem>
                    {EMPLOYEE_TERMINATION_REASONS.map((reason) => (
                      <MenuItem key={reason} value={reason}>
                        {TERMINATION_REASON_LABELS[reason]}
                      </MenuItem>
                    ))}
                  </PlaceholderSelect>
                </Grid>
                {form.scheduledTerminationDate && (
                  <Grid item xs={12}>
                    <Button
                      size="small"
                      variant="text"
                      startIcon={<IconX size={15} />}
                      onClick={() => {
                        update("scheduledTerminationDate", "");
                        update("scheduledTerminationReason", "");
                      }}
                      disabled={!isEditing("contract") || isSaving}
                      sx={{ color: "text.secondary", textTransform: "none" }}
                    >
                      Quitar programación
                    </Button>
                  </Grid>
                )}
              </Grid>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 1.5, color: "text.secondary" }}>
                <IconInfoCircle size={16} />
                <Typography variant="caption">
                  El sistema desactivará automáticamente al empleado en esa fecha.
                </Typography>
              </Box>
            </>
          )}
          </>
          )}
        </Paper>
        )}

        {/* ── Vehículos propios y restricción vehicular ── */}
        <Paper elevation={0} sx={sectionPaperStyles(theme)}>
          <SectionHeader
            icon={<IconCar size={20} stroke={1.5} />}
            title="Vehículos propios"
            description="Placas de sus carros, para saber si les aplica la restricción vehicular de San José."
            actions={editAction("vehicles")}
          />
          <VehiclePlates
            vehicles={form.vehicles}
            onChange={
              isEditing("vehicles")
                ? (vehicles) => setForm((prev) => ({ ...prev, vehicles }))
                : undefined
            }
            disabled={isSaving}
          />
        </Paper>

        {/* ── Datos de pago y vacaciones ── */}
        {/* Sin permisos de compensación la tarjeta no se muestra: no hay dato
            que ver y no es asunto del rol que la consulta. */}
        {!selfService && canSeeCompensation && (
        <Paper elevation={0} sx={sectionPaperStyles(theme)}>
          <SectionHeader
            icon={<IconCash size={20} stroke={1.5} />}
            title="Datos de pago y vacaciones"
            description="Valores que alimentan el cálculo quincenal y la acumulación de vacaciones."
            actions={editAction("payment")}
          />

          {!isEditing("payment") ? (
            <InfoGrid>
              {canSeePayroll && (
                <InfoCell label="Tarifa por hora" icon={<IconCash size={13} />}>
                  {employee.hourlyRate != null
                    ? formatMoney(Number(employee.hourlyRate), "CRC")
                    : "Sin tarifa registrada"}
                </InfoCell>
              )}
              {canSeeVacationBalance && (
                <InfoCell label="Vacaciones disponibles" icon={<IconBeach size={13} />}>
                  {employee.vacationDays != null
                    ? `${employee.vacationDays} ${employee.vacationDays === 1 ? "día" : "días"}`
                    : "Sin saldo"}
                </InfoCell>
              )}
            </InfoGrid>
          ) : (
          <>
          <Grid container spacing={{ xs: 2, sm: 2.5 }}>
            <Grid item xs={12} sm={6}>
              <TextfieldComponent
                name="hourlyRate"
                label="Tarifa por hora (₡)"
                placeholder="Ej: 2500"
                type="number"
                icon={<IconCash size={20} color={theme.palette.text.secondary} />}
                value={form.hourlyRate}
                onChange={(event) => update("hourlyRate", event.target.value)}
                disabled={!isEditing("payment") || isSaving}
                error={rateInvalid}
                helperText={
                  rateInvalid
                    ? "Debe ser un número mayor o igual a 0"
                    : "Se usa para calcular el salario quincenal (horas × tarifa)"
                }
                inputProps={{ min: 0, step: "0.01" }}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextfieldComponent
                name="vacationDays"
                label="Saldo de vacaciones (días)"
                placeholder="Ej: 10"
                type="number"
                icon={<IconBeach size={20} color={theme.palette.text.secondary} />}
                value={form.vacationDays}
                onChange={(event) => update("vacationDays", event.target.value)}
                disabled={!isEditing("payment") || isSaving}
                error={daysInvalid}
                helperText={
                  daysInvalid
                    ? "Debe ser un número entero mayor o igual a 0"
                    : "Días hábiles disponibles; se descuenta al aprobar vacaciones"
                }
                inputProps={{ min: 0, step: 1 }}
              />
            </Grid>
          </Grid>

          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              mt: 2.5,
              color: theme.palette.text.secondary,
            }}
          >
            <IconInfoCircle size={16} />
            <Typography variant="caption">
              Los datos de contrato alimentan la acumulación de vacaciones y el estado del empleado.
            </Typography>
          </Box>
          </>
          )}
        </Paper>
        )}

        {/* ── Acceso al sistema ── */}
        {!selfService && canViewAccount && (
        <Paper elevation={0} sx={sectionPaperStyles(theme)}>
          <SectionHeader
            icon={<IconKey size={20} stroke={1.5} />}
            title="Acceso al sistema"
            description={
              canManageUser
                ? "Crea la cuenta de login del empleado y entrega una contraseña temporal. El rol de la cuenta es el de su puesto."
                : "Cuenta de login del empleado y roles que tiene asignados."
            }
          />

          {/* Solo quien puede administrar usuarios recibe las instrucciones y el
              botón; el resto ve el estado de la cuenta, sin llamadas a la acción
              que no puede ejecutar. */}
          {canManageUser && (
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 1,
                mb: 2.5,
                color: theme.palette.text.secondary,
              }}
            >
              <IconInfoCircle size={16} />
              <Typography variant="caption">
                El usuario es su correo electrónico. Si ya tiene cuenta, no se crea otra. La cuenta
                recibe {hasSeveralPositions ? "los roles" : "el rol"} &quot;{expectedRoleName}&quot;
                {getEmployeePositions(employee).includes("supervisor")
                  ? " (un supervisor siempre tiene el de Supervisor)"
                  : ""}{" "}
                y {hasSeveralPositions ? "cambian" : "cambia"} si {hasSeveralPositions ? "cambian sus puestos" : "cambia su puesto"}.
              </Typography>
            </Box>
          )}

          {access?.hasUser && (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, mb: 2.5 }}>
              {/* Estado de la cuenta: usuario vinculado, si el login está
                  habilitado y sus roles. */}
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                <StatusBadge size="small" tone="default" variant="outlined" label={`@${access.username}`} />
                <StatusBadge
                  size="small"
                  tone={access.isActive ? "success" : "danger"}
                  icon={
                    access.isActive ? (
                      <IconLockOpen size={12} stroke={2} />
                    ) : (
                      <IconLock size={12} stroke={2} />
                    )
                  }
                  label={access.isActive ? "Acceso habilitado" : "Acceso bloqueado"}
                />
                {access.roles.length > 0 ? (
                  access.roles.map((role) => (
                    <StatusBadge
                      key={role.id}
                      size="small"
                      tone="accent"
                      variant="outlined"
                      label={role.name}
                    />
                  ))
                ) : (
                  <StatusBadge size="small" tone="danger" variant="outlined" label="Sin rol" />
                )}
              </Box>

              {!access.isActive && (
                <Typography
                  variant="caption"
                  sx={{ color: "text.secondary", lineHeight: 1.45, mb: 2.5 }}
                >
                  La cuenta existe pero está deshabilitada: el login se rechaza aunque tenga rol.
                  Se habilita o deshabilita desde Usuarios.
                </Typography>
              )}

              {/* El aviso con su botón es una tarea de quien administra usuarios;
                  los demás solo necesitan saber que la cuenta quedó sin rol. */}
              {access.needsRole && canManageUser && (
                <Box
                  sx={{
                    display: "flex",
                    flexDirection: { xs: "column", sm: "row" },
                    alignItems: { xs: "flex-start", sm: "center" },
                    gap: 1.5,
                    p: 1.75,
                    borderRadius: "12px",
                    backgroundColor: theme.tokens.colors.warningSoft,
                    border: `1px solid ${theme.tokens.colors.warning}`,
                  }}
                >
                  <IconAlertTriangle
                    size={20}
                    color={theme.tokens.colors.warning}
                    style={{ flexShrink: 0 }}
                  />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography
                      sx={{
                        fontWeight: 600,
                        fontSize: "0.8125rem",
                        color: theme.tokens.colors.text,
                      }}
                    >
                      Esta cuenta no tiene ningún rol
                    </Typography>
                    <Typography
                      sx={{
                        fontSize: "0.75rem",
                        color: theme.tokens.colors.textMuted,
                        lineHeight: 1.45,
                      }}
                    >
                      Sin un rol el usuario no ve ninguna sección de la app. Asígnale{" "}
                      {hasSeveralPositions ? "los roles" : "el rol"} &quot;{expectedRoleName}&quot;
                      ({hasSeveralPositions ? "los de sus puestos" : "el de su puesto"}) para que pueda
                      entrar.
                    </Typography>
                  </Box>
                  {canManageUser && (
                    <Button
                      size="small"
                      variant="text"
                      startIcon={
                        isAssigningRole ? (
                          <IconLoader2 size={16} className="animate-spin" />
                        ) : (
                          <IconKey size={16} />
                        )
                      }
                      onClick={() => void handleAssignDefaultRole()}
                      disabled={isAssigningRole}
                      sx={{
                        flexShrink: 0,
                        fontWeight: 600,
                        color: theme.tokens.colors.text,
                        backgroundColor: theme.palette.background.paper,
                        "&:hover": { backgroundColor: theme.tokens.colors.hover },
                      }}
                    >
                      Asignar {hasSeveralPositions ? "roles" : "rol"} {expectedRoleName}
                    </Button>
                  )}
                </Box>
              )}
            </Box>
          )}

          {!access && (
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              Cargando estado de la cuenta…
            </Typography>
          )}

          {access && !access.hasUser && (
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              Este empleado no tiene cuenta de acceso al sistema.
            </Typography>
          )}

          {canManageUser && (
            <Button
              variant="outlined"
              startIcon={
                isActivatingAccess ? (
                  <IconLoader2 size={18} className="animate-spin" />
                ) : (
                  <IconKey size={18} />
                )
              }
              onClick={() => void handleActivateAccess()}
              disabled={isActivatingAccess}
              fullWidth={isSmallScreen}
            >
              {isActivatingAccess ? "Activando…" : "Activar acceso al sistema"}
            </Button>
          )}
        </Paper>
        )}

        {editingSection !== null && (
          <Box sx={[actionsBox(theme), { mb: { xs: 1, sm: 2 } }]}>
            <Button
              variant="text"
              startIcon={<IconRotate size={18} />}
              onClick={resetForm}
              disabled={isSaving || !isDirty}
              fullWidth={isSmallScreen}
              sx={clearButton}
            >
              Descartar cambios
            </Button>
            <Box sx={actionsInnerBox}>
              <Button
                variant="text"
                startIcon={<IconCheck size={18} />}
                onClick={() => void handleSave()}
                disabled={
                  isSaving || !isDirty || rateInvalid || daysInvalid || terminationInvalid || contactInvalid
                }
                fullWidth={isSmallScreen}
                sx={submitButton}
              >
                Guardar cambios
              </Button>
            </Box>
          </Box>
        )}

        {/* Espacio al final del tab. */}
        <Box aria-hidden sx={{ height: { xs: 8, sm: 20 }, flexShrink: 0 }} />
      </Box>

      <TempPasswordDialog
        open={credentials !== null}
        onClose={() => setCredentials(null)}
        employeeName={`${employee.firstName} ${employee.lastName}`}
        username={credentials?.username}
        tempPassword={credentials?.tempPassword}
      />
    </>
  );
};

export default PersonalInfoTab;
