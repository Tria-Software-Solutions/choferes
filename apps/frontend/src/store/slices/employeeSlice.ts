import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import * as EmployeeService from "../../services/employeeService";
import { Employee } from "../../models/Employee";
import { RootState } from "../store";
import { getApiErrorMessage } from "../../utils/apiError";

// employeeSlice manages the state and async logic for employee data
// Includes fetching, creating, updating, and deleting employees
// State: employees array, total count, loading state, error
interface EmployeeState {
  employees: Employee[];
  // Plantilla completa, sin filtros de búsqueda ni estado. Se usa para los
  // indicadores globales (p. ej. empleados sin tarifa o con licencias vencidas).
  allEmployees: Employee[];
  totalCountEmployees: number;
  isLoadingEmployees: boolean;
  error: string | null;
}

const initialState: EmployeeState = {
  employees: [],
  allEmployees: [],
  totalCountEmployees: 0,
  isLoadingEmployees: false,
  error: null,
};

export const fetchEmployees = createAsyncThunk(
  "employees/fetchEmployees",
  async (
    params: { search?: string; isActive?: boolean } = {},
    { rejectWithValue },
  ) => {
    // Fetches employees from the API, optionally filtered by search/status
    try {
      const response = await EmployeeService.getEmployees(params.search, params.isActive);
      if (Array.isArray(response)) {
        return response;
      } else if (response && Array.isArray(response.employees)) {
        return response.employees;
      } else {
        return [];
      }
    } catch (error: unknown) {
      return rejectWithValue(getApiErrorMessage(error, "Failed to fetch employees"));
    }
  },
);

export const fetchAllEmployees = createAsyncThunk(
  "employees/fetchAllEmployees",
  async (_: void | undefined, { rejectWithValue }) => {
    // Fetches the full roster, ignoring any search/status filters
    try {
      const response = await EmployeeService.getEmployees();
      if (Array.isArray(response)) {
        return response;
      } else if (response && Array.isArray(response.employees)) {
        return response.employees;
      } else {
        return [];
      }
    } catch (error: unknown) {
      return rejectWithValue(getApiErrorMessage(error, "Failed to fetch employees"));
    }
  },
);

export const createEmployee = createAsyncThunk(
  "employees/createEmployee",
  async (newEmployee: Omit<Employee, "id">, { rejectWithValue }) => {
    // Creates a new employee via the API
    try {
      const createdEmployee = await EmployeeService.createEmployee(newEmployee);
      return createdEmployee;
    } catch (error: unknown) {
      return rejectWithValue(getApiErrorMessage(error, "Failed to create employee"));
    }
  },
);

export const updateEmployee = createAsyncThunk(
  "employees/updateEmployee",
  async (
    { id, updatedEmployee }: { id: number; updatedEmployee: Partial<Employee> },
    { rejectWithValue },
  ) => {
    // Updates an employee by id via the API
    try {
      await EmployeeService.updateEmployee(id, updatedEmployee);
      // Fetch fresh data from server to ensure consistency
      const refreshedEmployee = await EmployeeService.getEmployeeById(id);
      return refreshedEmployee;
    } catch (error: unknown) {
      const errorMessage = getApiErrorMessage(error, "Failed to update employee");
      return rejectWithValue(errorMessage);
    }
  },
);

export const deleteEmployee = createAsyncThunk(
  "employees/deleteEmployee",
  async (id: number, { rejectWithValue }) => {
    // Deletes an employee by id via the API
    try {
      await EmployeeService.deleteEmployee(id);
      return id;
    } catch (error: unknown) {
      return rejectWithValue(getApiErrorMessage(error, "Failed to delete employee"));
    }
  },
);

export const updateEmployeeAvatar = createAsyncThunk(
  "employees/updateEmployeeAvatar",
  async (
    { id, file }: { id: number; file: File },
    { rejectWithValue },
  ) => {
    // Uploads an avatar image for an employee
    try {
      const result = await EmployeeService.uploadEmployeeAvatar(id, file);
      return { id, avatar: result.avatar };
    } catch (error: unknown) {
      return rejectWithValue(getApiErrorMessage(error, "Failed to update employee avatar"));
    }
  },
);

export const removeEmployeeAvatar = createAsyncThunk(
  "employees/removeEmployeeAvatar",
  async (id: number, { rejectWithValue }) => {
    // Deletes the avatar of an employee
    try {
      await EmployeeService.deleteEmployeeAvatar(id);
      return { id, avatar: null };
    } catch (error: unknown) {
      return rejectWithValue(getApiErrorMessage(error, "Failed to delete employee avatar"));
    }
  },
);

const sortByFirstName = (list: Employee[]): Employee[] =>
  [...list].sort((a, b) =>
    `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "es", {
      sensitivity: "base",
    }),
  );

const employeeSlice = createSlice({
  name: "employees",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    // Handles async actions for employees
    builder
      .addCase(fetchEmployees.pending, (state) => {
        state.isLoadingEmployees = true;
        state.error = null;
      })
      .addCase(
        fetchEmployees.fulfilled,
        (state, action: PayloadAction<Employee[]>) => {
          state.employees = action.payload;
          state.totalCountEmployees = action.payload.length;
          state.isLoadingEmployees = false;
        },
      )
      .addCase(fetchEmployees.rejected, (state, action) => {
        state.isLoadingEmployees = false;
        state.error =
          (action.payload as string | null) || "Failed to fetch employees";
      })
      .addCase(
        fetchAllEmployees.fulfilled,
        (state, action: PayloadAction<Employee[]>) => {
          state.allEmployees = action.payload;
        },
      )
      .addCase(
        createEmployee.fulfilled,
        (state, action: PayloadAction<Employee>) => {
          state.employees = sortByFirstName([...state.employees, action.payload]);
          state.allEmployees = sortByFirstName([...state.allEmployees, action.payload]);
          state.totalCountEmployees += 1;
        },
      )
      .addCase(
        updateEmployee.fulfilled,
        (state, action: PayloadAction<Employee>) => {
          // Update a employee in the state after editing with fresh data from server
          const updatedEmployee = action.payload;
          state.employees = sortByFirstName(
            state.employees.map((employee) =>
              employee.id === updatedEmployee.id ? updatedEmployee : employee,
            ),
          );
          state.allEmployees = sortByFirstName(
            state.allEmployees.map((employee) =>
              employee.id === updatedEmployee.id ? updatedEmployee : employee,
            ),
          );
        },
      )
      .addCase(
        deleteEmployee.fulfilled,
        (state, action: PayloadAction<number>) => {
          state.employees = state.employees.filter(
            (employee) => employee.id !== action.payload,
          );
          state.allEmployees = state.allEmployees.filter(
            (employee) => employee.id !== action.payload,
          );
          state.totalCountEmployees -= 1;
        },
      )
      .addCase(
        updateEmployeeAvatar.fulfilled,
        (state, action: PayloadAction<{ id: number; avatar: string | null }>) => {
          state.employees = state.employees.map((employee) =>
            employee.id === action.payload.id
              ? { ...employee, avatar: action.payload.avatar ?? undefined }
              : employee,
          );
        },
      )
      .addCase(
        removeEmployeeAvatar.fulfilled,
        (state, action: PayloadAction<{ id: number; avatar: null }>) => {
          state.employees = state.employees.map((employee) =>
            employee.id === action.payload.id
              ? { ...employee, avatar: undefined }
              : employee,
          );
        },
      );
  },
});

export const selectEmployees = (state: RootState) => state.employees.employees;
export const selectAllEmployees = (state: RootState) => state.employees.allEmployees;
export const selectTotalCountEmployees = (state: RootState) =>
  state.employees.totalCountEmployees;
export const selectIsLoadingEmployees = (state: RootState) =>
  state.employees.isLoadingEmployees;
export const selectEmployeeError = (state: RootState) => state.employees.error;

export default employeeSlice.reducer;
