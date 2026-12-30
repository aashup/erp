import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { ColumnDef } from '@tanstack/react-table';
import { usePageTitle } from '@/hooks/usePageTitle';
import { usePermissions } from '@/hooks/usePermissions';
import { employeesApi, departmentsApi, designationsApi } from '@/api/payroll';
import type { Employee, Department, Designation } from '@/types';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { DataTable } from '@/components/ui/DataTable';
import { Modal } from '@/components/ui/Modal';
import { SlideSelect } from '@/components/ui/SlideSelect';
import { FilterPanel } from '@/components/ui/FilterPanel';
import { DepartmentFormModal } from '@/components/ui/DepartmentFormModal';
import { DesignationFormModal } from '@/components/ui/DesignationFormModal';
import { SalaryStructureModal } from './SalaryStructureModal';
import EmployeeAdvancePanel from './EmployeeAdvancePanel';
import { Plus, Pencil, Trash2, IndianRupee, Filter } from 'lucide-react';
import { formatDate, todayLocalDate } from '@/lib/utils';
import { tr } from '@/i18n';

const schema = z.object({
  name:              z.string().min(1, tr('Name is required')),
  gender:            z.enum(['male', 'female', 'other']).optional(),
  date_of_birth:     z.string().optional(),
  phone:             z.string().optional(),
  email:             z.string().email().optional().or(z.literal('')),
  address:           z.string().optional(),
  city:              z.string().optional(),
  state:             z.string().optional(),
  department_id:     z.string().optional(),
  designation_id:    z.string().optional(),
  joining_date:      z.string().min(1, tr('Joining date is required')),
  employment_type:   z.enum(['permanent', 'contract', 'part_time']).optional(),
  bank_account_name: z.string().optional(),
  bank_account_no:   z.string().optional(),
  bank_ifsc:         z.string().optional(),
  bank_name:         z.string().optional(),
  pan:               z.string().optional(),
  pf_number:         z.string().optional(),
  esi_number:        z.string().optional(),
  is_pf_applicable:  z.boolean().optional(),
  is_esi_applicable: z.boolean().optional(),
  is_active:         z.boolean().optional(),
});
type EmployeeForm = z.infer<typeof schema>;

const GENDER_OPTIONS = [
  { value: 'male', label: tr('Male') },
  { value: 'female', label: tr('Female') },
  { value: 'other', label: tr('Other') },
];
const EMP_TYPE_OPTIONS = [
  { value: 'permanent', label: tr('Permanent') },
  { value: 'contract', label: tr('Contract') },
  { value: 'part_time', label: tr('Part Time') },
];

export default function Employees() {
  usePageTitle(tr('Employees'));
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const canCreate = hasPermission('payroll.create');
  const canEdit   = hasPermission('payroll.edit');
  const canDelete = hasPermission('payroll.delete');

  const [showModal, setShowModal]           = useState(false);
  const [editEmployee, setEditEmployee]     = useState<Employee | null>(null);
  const [salaryEmployee, setSalaryEmployee] = useState<Employee | null>(null);
  const [advanceEmployee, setAdvanceEmployee] = useState<Employee | null>(null);
  const [showAddDept, setShowAddDept]   = useState(false);
  const [showAddDesg, setShowAddDesg]   = useState(false);
  const [search, setSearch]             = useState('');
  const [page, setPage]                 = useState(1);

  // Filter states
  const [showFilterPanel, setShowFilterPanel]     = useState(false);
  const [departmentFilter, setDepartmentFilter]   = useState('');
  const [designationFilter, setDesignationFilter] = useState('');
  const [joiningDateFrom, setJoiningDateFrom]     = useState('');
  const [joiningDateTo, setJoiningDateTo]         = useState('');
  const [statusFilter, setStatusFilter]           = useState('');

  const activeFilterCount = [departmentFilter, designationFilter, joiningDateFrom, joiningDateTo, statusFilter].filter(Boolean).length;

  const { data, isLoading } = useQuery({
    queryKey: ['employees', search, departmentFilter, designationFilter, joiningDateFrom, joiningDateTo, statusFilter, page],
    queryFn: () => employeesApi.list({
      ...(search            ? { search }                             : {}),
      ...(departmentFilter  ? { department_id: departmentFilter }    : {}),
      ...(designationFilter ? { designation_id: designationFilter }  : {}),
      ...(joiningDateFrom   ? { joining_date_from: joiningDateFrom } : {}),
      ...(joiningDateTo     ? { joining_date_to: joiningDateTo }     : {}),
      ...(statusFilter      ? { is_active: statusFilter }            : {}),
      page: String(page),
    }),
    select: (res) => res.data,
  });

  const { data: deptData } = useQuery({
    queryKey: ['departments', 'all'],
    queryFn: () => departmentsApi.list({ active_only: 'true', per_page: '200' }),
    select: (res) => res.data.data,
  });

  const { data: desgData } = useQuery({
    queryKey: ['designations', 'all'],
    queryFn: () => designationsApi.list({ active_only: 'true', per_page: '200' }),
    select: (res) => res.data.data,
  });

  const createMutation = useMutation({
    mutationFn: (d: EmployeeForm) => employeesApi.create(d),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['employees'] }); setShowModal(false); },
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<EmployeeForm> }) => employeesApi.update(id, data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['employees'] }); setShowModal(false); },
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => employeesApi.delete(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['employees'] }),
  });

  const { register, handleSubmit, reset, watch, setValue, formState: { errors } } = useForm<EmployeeForm>({ resolver: zodResolver(schema) });

  const openCreate = () => {
    setEditEmployee(null);
    reset({ name: '', joining_date: todayLocalDate(), employment_type: 'permanent', is_pf_applicable: true, is_esi_applicable: true });
    setShowModal(true);
  };
  const openEdit = (e: Employee) => {
    setEditEmployee(e);
    reset({
      name: e.name,
      gender: e.gender ?? undefined,
      date_of_birth: e.date_of_birth ?? '',
      phone: e.phone ?? '',
      email: e.email ?? '',
      address: e.address ?? '',
      city: e.city ?? '',
      state: e.state ?? '',
      department_id: e.department_id ?? '',
      designation_id: e.designation_id ?? '',
      joining_date: e.joining_date,
      employment_type: e.employment_type,
      bank_account_name: e.bank_account_name ?? '',
      bank_account_no: e.bank_account_no ?? '',
      bank_ifsc: e.bank_ifsc ?? '',
      bank_name: e.bank_name ?? '',
      pan: e.pan ?? '',
      pf_number: e.pf_number ?? '',
      esi_number: e.esi_number ?? '',
      is_pf_applicable: e.is_pf_applicable,
      is_esi_applicable: e.is_esi_applicable,
      is_active: e.is_active,
    });
    setShowModal(true);
  };

  const onSubmit = (fd: EmployeeForm) => {
    if (editEmployee) updateMutation.mutate({ id: editEmployee.id, data: fd });
    else createMutation.mutate(fd);
  };

  const deptOptions = (deptData ?? []).map((d: Department) => ({ value: d.id, label: d.name }));
  const desgOptions = (desgData ?? []).map((d: Designation) => ({ value: d.id, label: d.name }));

  const clearAllFilters = () => {
    setDepartmentFilter('');
    setDesignationFilter('');
    setJoiningDateFrom('');
    setJoiningDateTo('');
    setStatusFilter('');
    setPage(1);
  };

  const columns: ColumnDef<Employee, unknown>[] = [
    { id: 'employee_code', accessorKey: 'employee_code', header: tr('Code'), cell: ({ getValue }) => getValue() || '—' },
    {
      id: 'name', accessorKey: 'name', header: tr('Name'),
      cell: ({ row }) => (
        <button
          onClick={() => setAdvanceEmployee(row.original)}
          className="text-left font-medium text-blue-600 hover:underline dark:text-blue-400"
        >
          {row.original.name}
        </button>
      ),
    },
    {
      id: 'designation', header: tr('Designation'),
      cell: ({ row }) => row.original.designation?.name ?? '—',
    },
    {
      id: 'department', header: tr('Department'),
      cell: ({ row }) => row.original.department?.name ?? '—',
    },
    {
      id: 'joining_date', accessorKey: 'joining_date', header: tr('Joining'),
      cell: ({ getValue }) => formatDate(getValue() as string),
    },
    {
      id: 'pf_esi', header: tr('PF/ESI'),
      cell: ({ row }) => (
        <div className="flex gap-1">
          <Badge variant={row.original.is_pf_applicable ? 'info' : 'default'}>{tr('PF')}</Badge>
          <Badge variant={row.original.is_esi_applicable ? 'info' : 'default'}>{tr('ESI')}</Badge>
        </div>
      ),
    },
    {
      id: 'salary', header: tr('Net Salary'),
      cell: ({ row }) => {
        const s = row.original.salary_structure;
        if (!s) return <span className="text-xs text-gray-400">{tr('Not set')}</span>;
        const customEarnings = (s.custom_components ?? [])
          .filter((c) => c.type === 'earning')
          .reduce((sum, c) => sum + Number(c.amount), 0);
        const customDeductions = (s.custom_components ?? [])
          .filter((c) => c.type === 'deduction')
          .reduce((sum, c) => sum + Number(c.amount), 0);
        const gross = Number(s.basic) + Number(s.hra) + Number(s.da) + Number(s.conveyance) + Number(s.medical) + Number(s.special_allowance) + customEarnings;
        const net = gross - Number(s.professional_tax) - Number(s.tds_amount) - customDeductions;
        return `₹${net.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
      },
    },
    {
      id: 'is_active', accessorKey: 'is_active', header: tr('Status'),
      cell: ({ getValue }) => <Badge variant={getValue() ? 'success' : 'danger'}>{getValue() ? tr('Active') : tr('Inactive')}</Badge>,
    },
    {
      id: 'actions', header: '',
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <button
            onClick={() => setSalaryEmployee(row.original)}
            className="rounded p-1 hover:bg-gray-100 dark:hover:bg-gray-700"
            title={tr('Salary Structure')}
          >
            <IndianRupee className="h-4 w-4 text-green-600" />
          </button>
          {canEdit && (
            <button onClick={() => openEdit(row.original)} className="rounded p-1 hover:bg-gray-100 dark:hover:bg-gray-700">
              <Pencil className="h-4 w-4 text-gray-500 dark:text-gray-400" />
            </button>
          )}
          {canDelete && (
            <button onClick={() => { if (confirm(tr('Delete employee?'))) deleteMutation.mutate(row.original.id); }} className="rounded p-1 hover:bg-gray-100 dark:hover:bg-gray-700">
              <Trash2 className="h-4 w-4 text-red-500" />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{tr('Employees')}</h1>
        <div className="flex items-center gap-3">
          <input
            type="text"
            placeholder={tr('Search name or code...')}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          />
          <button
            onClick={() => setShowFilterPanel(true)}
            className="relative flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
          >
            <Filter className="h-4 w-4" />
            {tr('Filters')}
            {activeFilterCount > 0 && (
              <span className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                {activeFilterCount}
              </span>
            )}
          </button>
          {canCreate && <Button onClick={openCreate}><Plus className="mr-2 h-4 w-4" /> {tr('Add Employee')}</Button>}
        </div>
      </div>

      <Card>
        <CardHeader><p className="text-sm text-gray-500 dark:text-gray-400">{tr('Manage employees and salary structures')}</p></CardHeader>
        <DataTable columns={columns} data={data?.data ?? []} loading={isLoading} />
      </Card>

      {/* Salary Structure Modal */}
      {salaryEmployee && (
        <SalaryStructureModal
          employee={salaryEmployee}
          open={!!salaryEmployee}
          onClose={() => setSalaryEmployee(null)}
        />
      )}

      {/* Employee Form Modal */}
      <Modal open={showModal} onClose={() => setShowModal(false)} title={editEmployee ? tr('Edit Employee') : tr('New Employee')} size="lg">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {editEmployee && (
            <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-800">
              <span className="text-xs text-gray-500 dark:text-gray-400">{tr('Employee Code')}</span>
              <span className="ml-auto font-mono text-sm font-semibold text-gray-800 dark:text-gray-100">{editEmployee.employee_code}</span>
            </div>
          )}
          <div className={editEmployee ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-4'}>
            <Input id="name" label={tr('Name *')} error={errors.name?.message} {...register('name')} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <SlideSelect name="gender" label={tr('Gender')} options={GENDER_OPTIONS}
              value={watch('gender') ?? ''} onChange={(v) => setValue('gender', v as 'male'|'female'|'other')} />
            <Input id="date_of_birth" label={tr('Date of Birth')} type="date" {...register('date_of_birth')} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input id="phone" label={tr('Phone')} {...register('phone')} />
            <Input id="email" label={tr('Email')} type="email" error={errors.email?.message} {...register('email')} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <SlideSelect name="department_id" label={tr('Department')} options={deptOptions}
              value={watch('department_id') ?? ''} onChange={(v) => setValue('department_id', v)}
              onAddNew={() => setShowAddDept(true)} addNewLabel={tr('Add New Department')} />
            <SlideSelect name="designation_id" label={tr('Designation')} options={desgOptions}
              value={watch('designation_id') ?? ''} onChange={(v) => setValue('designation_id', v)}
              onAddNew={() => setShowAddDesg(true)} addNewLabel={tr('Add New Designation')} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input id="joining_date" label={tr('Joining Date *')} type="date" error={errors.joining_date?.message} {...register('joining_date')} />
            <SlideSelect name="employment_type" label={tr('Employment Type')} options={EMP_TYPE_OPTIONS}
              value={watch('employment_type') ?? 'permanent'} onChange={(v) => setValue('employment_type', v as 'permanent'|'contract'|'part_time')} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input id="pan" label={tr('PAN')} {...register('pan')} />
            <Input id="city" label={tr('City')} {...register('city')} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input id="pf_number" label={tr('PF Number')} {...register('pf_number')} />
            <Input id="esi_number" label={tr('ESI Number')} {...register('esi_number')} />
          </div>
          <div className="flex gap-6">
            <div className="flex items-center gap-2">
              <input type="checkbox" id="is_pf_applicable" {...register('is_pf_applicable')} className="rounded" />
              <label htmlFor="is_pf_applicable" className="text-sm text-gray-700 dark:text-gray-300">{tr('PF Applicable')}</label>
            </div>
            <div className="flex items-center gap-2">
              <input type="checkbox" id="is_esi_applicable" {...register('is_esi_applicable')} className="rounded" />
              <label htmlFor="is_esi_applicable" className="text-sm text-gray-700 dark:text-gray-300">{tr('ESI Applicable')}</label>
            </div>
            {editEmployee && (
              <div className="flex items-center gap-2">
                <input type="checkbox" id="is_active" {...register('is_active')} className="rounded" />
                <label htmlFor="is_active" className="text-sm text-gray-700 dark:text-gray-300">{tr('Active')}</label>
              </div>
            )}
          </div>
          <div className="flex justify-end gap-3 border-t pt-4 dark:border-gray-700">
            <Button type="button" variant="secondary" onClick={() => setShowModal(false)}>{tr('Cancel')}</Button>
            <Button type="submit" loading={createMutation.isPending || updateMutation.isPending}>
              {editEmployee ? tr('Update') : tr('Create')}
            </Button>
          </div>
        </form>
      </Modal>

      <DepartmentFormModal
        open={showAddDept}
        onClose={() => setShowAddDept(false)}
        onCreated={(dept) => {
          queryClient.invalidateQueries({ queryKey: ['departments', 'all'] });
          setValue('department_id', dept.id);
        }}
      />

      <DesignationFormModal
        open={showAddDesg}
        onClose={() => setShowAddDesg(false)}
        onCreated={(desg) => {
          queryClient.invalidateQueries({ queryKey: ['designations', 'all'] });
          setValue('designation_id', desg.id);
        }}
      />

      {advanceEmployee && (
        <EmployeeAdvancePanel
          employee={advanceEmployee}
          onClose={() => setAdvanceEmployee(null)}
        />
      )}

      {/* Filter Panel */}
      <FilterPanel open={showFilterPanel} onClose={() => setShowFilterPanel(false)}>

        {/* Department */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-gray-700 dark:text-gray-300">{tr('Department')}</label>
          <SlideSelect
            name="filter_department"
            placeholder={tr('All Departments')}
            panelTitle={tr('Filter by Department')}
            options={deptOptions}
            value={departmentFilter}
            onChange={(v) => { setDepartmentFilter(v); setPage(1); }}
          />
          {departmentFilter && (
            <button
              onClick={() => { setDepartmentFilter(''); setPage(1); }}
              className="text-xs text-blue-600 hover:underline dark:text-blue-400"
            >
              {tr('Clear')}
            </button>
          )}
        </div>

        {/* Designation */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-gray-700 dark:text-gray-300">{tr('Designation')}</label>
          <SlideSelect
            name="filter_designation"
            placeholder={tr('All Designations')}
            panelTitle={tr('Filter by Designation')}
            options={desgOptions}
            value={designationFilter}
            onChange={(v) => { setDesignationFilter(v); setPage(1); }}
          />
          {designationFilter && (
            <button
              onClick={() => { setDesignationFilter(''); setPage(1); }}
              className="text-xs text-blue-600 hover:underline dark:text-blue-400"
            >
              {tr('Clear')}
            </button>
          )}
        </div>

        {/* Joining Date Range */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-gray-700 dark:text-gray-300">{tr('Joining Date')}</label>
          <div className="flex flex-col gap-2">
            <div>
              <span className="mb-1 block text-xs text-gray-500 dark:text-gray-400">{tr('From')}</span>
              <input
                type="date"
                value={joiningDateFrom}
                onChange={(e) => { setJoiningDateFrom(e.target.value); setPage(1); }}
                className="w-full rounded border border-gray-300 px-2 py-1.5 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
              />
            </div>
            <div>
              <span className="mb-1 block text-xs text-gray-500 dark:text-gray-400">{tr('To')}</span>
              <input
                type="date"
                value={joiningDateTo}
                onChange={(e) => { setJoiningDateTo(e.target.value); setPage(1); }}
                className="w-full rounded border border-gray-300 px-2 py-1.5 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
              />
            </div>
          </div>
          {(joiningDateFrom || joiningDateTo) && (
            <button
              onClick={() => { setJoiningDateFrom(''); setJoiningDateTo(''); setPage(1); }}
              className="text-xs text-blue-600 hover:underline dark:text-blue-400"
            >
              {tr('Clear')}
            </button>
          )}
        </div>

        {/* Status */}
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-gray-700 dark:text-gray-300">{tr('Status')}</label>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="w-full rounded border border-gray-300 px-2 py-1.5 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          >
            <option value="">{tr('All')}</option>
            <option value="1">{tr('Active')}</option>
            <option value="0">{tr('Inactive')}</option>
          </select>
        </div>

        {/* Clear All */}
        {activeFilterCount > 0 && (
          <button
            onClick={clearAllFilters}
            className="w-full rounded-lg border border-red-200 py-2 text-sm text-red-600 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/20"
          >
            {tr('Clear All Filters')}
          </button>
        )}
      </FilterPanel>
    </div>
  );
}
