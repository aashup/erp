import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { ColumnDef } from '@tanstack/react-table';
import { usePageTitle } from '@/hooks/usePageTitle';
import { usePermissions } from '@/hooks/usePermissions';
import { usersApi } from '@/api/users';
import api from '@/lib/axios';
import type { User, Branch, PaginatedResponse } from '@/types';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { SlideSelect } from '@/components/ui/SlideSelect';
import { Badge } from '@/components/ui/Badge';
import { DataTable } from '@/components/ui/DataTable';
import { Modal } from '@/components/ui/Modal';
import { Pagination } from '@/components/ui/Pagination';
import { Plus, Filter, Pencil, Trash2, ArrowUp, ArrowDown, UserCheck } from 'lucide-react';
import { FilterPanel } from '@/components/ui/FilterPanel';
import { useAuthStore } from '@/store/authStore';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { tr } from '@/i18n';

const schema = z.object({
  name: z.string().min(1, tr('Name is required')),
  email: z.string().email(tr('Valid email is required')),
  phone: z.string().optional(),
  role: z.enum(['admin', 'manager', 'accountant', 'salesman']),
  branch_id: z.string().optional().nullable(),
  is_active: z.boolean().default(true),
  password: z.string().refine((v) => !v || v.length >= 8, tr('Use at least 8 characters')).optional(),
});

type UserForm = z.infer<typeof schema>;

const ROLES = [
  { value: 'admin', label: tr('Admin') },
  { value: 'manager', label: tr('Manager') },
  { value: 'accountant', label: tr('Accountant') },
  { value: 'salesman', label: tr('Salesman') },
];

const roleColors: Record<string, 'info' | 'success' | 'warning' | 'danger'> = {
  admin: 'danger',
  manager: 'warning',
  accountant: 'success',
  salesman: 'info',
};

export default function Users() {
  usePageTitle(tr('Users'));
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { hasPermission } = usePermissions();
  const { user: currentUser, beginImpersonation } = useAuthStore();
  const isSuperAdmin = currentUser?.email === 'aashu@xtrox.com';
  // Creating a user or setting a password is for admins only; the API enforces this
  const isAdmin = currentUser?.role === 'admin';
  const canEdit = hasPermission('user.edit');
  const canDelete = hasPermission('user.delete');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const [editUser, setEditUser] = useState<User | null>(null);
  const [newLogin, setNewLogin] = useState<{ name: string; email: string; password: string } | null>(null);
  const [sortBy, setSortBy] = useState('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const { data, isLoading } = useQuery({
    queryKey: ['users', page, search, roleFilter, statusFilter, branchFilter, sortBy, sortOrder],
    queryFn: () => usersApi.list({
      page: String(page),
      search,
      sort_by: sortBy,
      sort_order: sortOrder,
      ...(roleFilter ? { role: roleFilter } : {}),
      ...(statusFilter ? { is_active: statusFilter === 'active' ? 'true' : 'false' } : {}),
      ...(branchFilter ? { branch_id: branchFilter } : {}),
    }),
    select: (res) => res.data,
  });

  const { data: branches } = useQuery({
    queryKey: ['branches-select'],
    queryFn: () => api.get<PaginatedResponse<Branch>>('/branches', { params: { per_page: '1000' } }),
    select: (res) => res.data.data,
  });

  const createMutation = useMutation({
    mutationFn: (data: UserForm) => usersApi.create(data),
    onSuccess: ({ data: { data: created, temporary_password } }) => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setShowModal(false);
      if (temporary_password) setNewLogin({ name: created.name, email: created.email, password: temporary_password });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<UserForm> }) => usersApi.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setShowModal(false);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => usersApi.delete(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  });

  const impersonateMutation = useMutation({
    mutationFn: (userId: string) => usersApi.impersonate(userId),
    onSuccess: (res) => {
      const { token, user, permissions } = res.data.data;
      beginImpersonation({ ...user, permissions }, token);
      toast.success(tr('Now impersonating {name}', { name: user.name }));
      navigate('/');
    },
    onError: () => toast.error(tr('Failed to impersonate user')),
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { register, handleSubmit, reset, watch, setValue, formState: { errors } } = useForm<UserForm>({ resolver: zodResolver(schema) as any });

  const openCreate = () => {
    setEditUser(null);
    reset({ name: '', email: '', phone: '', role: 'salesman', branch_id: null, is_active: true, password: '' });
    setShowModal(true);
  };

  const openEdit = (u: User) => {
    setEditUser(u);
    reset({ name: u.name, email: u.email, phone: u.phone ?? '', role: u.role, branch_id: u.branch_id ?? null, is_active: u.is_active, password: '' });
    setShowModal(true);
  };

  const onSubmit = ({ password, ...rest }: UserForm) => {
    const formData: UserForm = password ? { ...rest, password } : rest;
    if (editUser) updateMutation.mutate({ id: editUser.id, data: formData });
    else createMutation.mutate(formData);
  };

  const handleSort = (column: string) => {
    if (sortBy === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(column);
      setSortOrder('asc');
    }
    setPage(1);
  };

  const renderSortIcon = (column: string) => {
    if (sortBy !== column) return null;
    return sortOrder === 'asc' ? <ArrowUp className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />;
  };

  const columns: ColumnDef<User, unknown>[] = [
    {
      id: 'name',
      header: () => (
        <button
          onClick={() => handleSort('name')}
          className="flex items-center gap-1 hover:text-primary-600 dark:hover:text-primary-400"
          title={tr('Click to sort by name')}
        >
          {tr('Name')}
          {renderSortIcon('name')}
        </button>
      ),
      accessorKey: 'name',
    },
    {
      id: 'email',
      header: () => (
        <button
          onClick={() => handleSort('email')}
          className="flex items-center gap-1 hover:text-primary-600 dark:hover:text-primary-400"
          title={tr('Click to sort by email')}
        >
          {tr('Email')}
          {renderSortIcon('email')}
        </button>
      ),
      accessorKey: 'email',
    },
    {
      id: 'role',
      header: () => (
        <button
          onClick={() => handleSort('role')}
          className="flex items-center gap-1 hover:text-primary-600 dark:hover:text-primary-400"
          title={tr('Click to sort by role')}
        >
          {tr('Role')}
          {renderSortIcon('role')}
        </button>
      ),
      cell: ({ row }) => <Badge variant={roleColors[row.original.role]}>{row.original.role}</Badge>,
    },
    {
      id: 'branch',
      header: tr('Branch'),
      accessorKey: 'branch.name',
    },
    {
      id: 'status',
      header: () => (
        <button
          onClick={() => handleSort('is_active')}
          className="flex items-center gap-1 hover:text-primary-600 dark:hover:text-primary-400"
          title={tr('Click to sort by status')}
        >
          {tr('Status')}
          {renderSortIcon('is_active')}
        </button>
      ),
      cell: ({ row }) => <Badge variant={row.original.is_active ? 'success' : 'warning'}>{row.original.is_active ? tr('Active') : tr('Inactive')}</Badge>,
    },
    ...(canEdit || canDelete ? [{
      id: 'actions',
      header: '',
      cell: ({ row }: { row: { original: User } }) => (
        <div className="flex items-center gap-1">
          {canEdit && <button onClick={() => openEdit(row.original)} className="rounded p-1 hover:bg-gray-100 dark:hover:bg-gray-700"><Pencil className="h-4 w-4 text-gray-500 dark:text-gray-400" /></button>}
          {canDelete && <button onClick={() => { if (confirm(tr('Delete?'))) deleteMutation.mutate(row.original.id); }} className="rounded p-1 hover:bg-gray-100 dark:hover:bg-gray-700"><Trash2 className="h-4 w-4 text-red-500" /></button>}
          {isSuperAdmin && row.original.email !== 'aashu@xtrox.com' && (
            <button
              onClick={() => impersonateMutation.mutate(row.original.id)}
              disabled={impersonateMutation.isPending}
              title={tr('Impersonate {name}', { name: row.original.name })}
              className="rounded p-1 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 disabled:opacity-50"
            >
              <UserCheck className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
            </button>
          )}
        </div>
      ),
    } as ColumnDef<User, unknown>] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{tr('Users')}</h1>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowFilterPanel(!showFilterPanel)}
            className="flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-400 dark:hover:bg-gray-800"
          >
            <Filter className="h-4 w-4" />
            {tr('Filters')}
          </button>
          {isAdmin && <Button onClick={openCreate}><Plus className="mr-2 h-4 w-4" /> {tr('Add User')}</Button>}
        </div>
      </div>
      <Card>
        <DataTable columns={columns} data={data?.data ?? []} loading={isLoading} />
        {data && <Pagination currentPage={data.current_page} lastPage={data.last_page} total={data.total} onPageChange={setPage} />}
      </Card>

      <Modal open={showModal} onClose={() => setShowModal(false)} title={editUser ? tr('Edit User') : tr('New User')} size="lg">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Input id="name" label={tr('Name')} error={errors.name?.message} {...register('name')} />
            <Input id="email" label={tr('Email')} type="email" error={errors.email?.message} {...register('email')} />
            <Input id="phone" label={tr('Phone')} {...register('phone')} />
            <SlideSelect
              name="role"
              label={tr('Role')}
              placeholder={tr('Select role')}
              panelTitle={tr('Select Role')}
              options={ROLES}
              value={watch('role')}
              onChange={(val) => setValue('role', val as any, { shouldValidate: true })}
              error={errors.role?.message}
            />
            <SlideSelect
              name="branch_id"
              label={tr('Branch')}
              placeholder={tr('Select branch')}
              panelTitle={tr('Select Branch')}
              options={
                branches?.map(b => ({ value: b.id, label: b.name })) ?? []
              }
              value={watch('branch_id') ?? ''}
              onChange={(val) => setValue('branch_id', val || null, { shouldValidate: true })}
            />
            {/* Your own password is changed in Settings, which asks for the current one */}
            {isAdmin && editUser?.id !== currentUser?.id && (
              <Input
                id="password"
                label={editUser ? tr('New password') : tr('Password')}
                type="password"
                autoComplete="new-password"
                placeholder={editUser ? tr('Leave blank to keep the current one') : tr('Leave blank to generate one')}
                error={errors.password?.message}
                {...register('password')}
              />
            )}
            {editUser && (
              <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input type="checkbox" className="rounded border-gray-300 dark:border-gray-600" {...register('is_active')} />
                {tr('Active')}
              </label>
            )}
          </div>
          <div className="flex justify-end gap-3 pt-4 border-t dark:border-gray-700">
            <Button type="button" variant="secondary" onClick={() => setShowModal(false)}>{tr('Cancel')}</Button>
            <Button type="submit" loading={createMutation.isPending || updateMutation.isPending}>{editUser ? tr('Update') : tr('Create')}</Button>
          </div>
        </form>
      </Modal>

      {/* Shown once: closes only with the button, so a stray click cannot lose the password */}
      <Modal open={!!newLogin} onClose={() => {}} title={tr('User created')} size="sm">
        <div className="space-y-4 text-sm">
          <p>{tr('Give these sign-in details to {name}. The password will not be shown again.', { name: newLogin?.name })}</p>
          <dl className="space-y-2 rounded-lg bg-gray-50 p-4 dark:bg-gray-900">
            <div><dt className="text-gray-500 dark:text-gray-400">{tr('Email')}</dt><dd className="select-all break-all font-medium">{newLogin?.email}</dd></div>
            <div><dt className="text-gray-500 dark:text-gray-400">{tr('Temporary password')}</dt><dd className="select-all break-all font-mono text-base font-semibold">{newLogin?.password}</dd></div>
          </dl>
          <div className="flex justify-end">
            <Button type="button" onClick={() => { setNewLogin(null); createMutation.reset(); }}>{tr('I\'ve saved it')}</Button>
          </div>
        </div>
      </Modal>

      {/* Filter Panel */}
      <FilterPanel
        open={showFilterPanel}
        onClose={() => setShowFilterPanel(false)}
      >
        {/* Search */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {tr('Search')}
            </label>
            {search && (
              <button onClick={() => { setSearch(''); setPage(1); }} className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300">
                {tr('Clear')}
              </button>
            )}
          </div>
          <input
            type="text"
            placeholder={tr('Search by name or email...')}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-primary-500 focus:ring-1 focus:ring-primary-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          />
        </div>

        {/* Role Filter */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {tr('Filter by Role')}
            </label>
            {roleFilter && (
              <button onClick={() => { setRoleFilter(''); setPage(1); }} className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300">
                {tr('Clear')}
              </button>
            )}
          </div>
          <select
            value={roleFilter}
            onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-primary-500 focus:ring-1 focus:ring-primary-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          >
            <option value="">{tr('All roles')}</option>
            {ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>

        {/* Status Filter */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {tr('Filter by Status')}
            </label>
            {statusFilter && (
              <button onClick={() => { setStatusFilter(''); setPage(1); }} className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300">
                {tr('Clear')}
              </button>
            )}
          </div>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-primary-500 focus:ring-1 focus:ring-primary-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          >
            <option value="">{tr('All statuses')}</option>
            <option value="active">{tr('Active')}</option>
            <option value="inactive">{tr('Inactive')}</option>
          </select>
        </div>

        {/* Branch Filter */}
        {branches && branches.length > 0 && (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {tr('Filter by Branch')}
              </label>
              {branchFilter && (
                <button onClick={() => { setBranchFilter(''); setPage(1); }} className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300">
                  {tr('Clear')}
                </button>
              )}
            </div>
            <select
              value={branchFilter}
              onChange={(e) => { setBranchFilter(e.target.value); setPage(1); }}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-primary-500 focus:ring-1 focus:ring-primary-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
            >
              <option value="">{tr('All branches')}</option>
              {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
        )}

        {/* Clear All Filters Button */}
        <button
          onClick={() => {
            setSearch('');
            setRoleFilter('');
            setStatusFilter('');
            setBranchFilter('');
            setPage(1);
          }}
          className="mt-4 w-full rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
        >
          {tr('Clear All Filters')}
        </button>
      </FilterPanel>
    </div>
  );
}
