import { useState } from 'react';
import { useRouter } from 'expo-router';
import { employeesApi } from '@/api/payroll';
import { salaryTotals, useDepartments, useDesignations } from '@/components/payroll/shared';
import { Badge, Button, CanAccess, Card, DateField, FieldShell, ListScreen, Row, Segmented, Select, Sheet, Txt } from '@/components/ui';
import { formatCurrency } from '@/lib/utils';
import type { Employee } from '@/types';

const NO_FILTERS = { department_id: '', designation_id: '', is_active: '', joining_date_from: '', joining_date_to: '' };

export default function Employees() {
  const router = useRouter();
  const [filters, setFilters] = useState(NO_FILTERS);
  const [open, setOpen] = useState(false);
  const { data: departments = [] } = useDepartments();
  const { data: designations = [] } = useDesignations();
  const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const count = Object.keys(params).length;
  const set = (key: keyof typeof NO_FILTERS) => (value: string) => setFilters((f) => ({ ...f, [key]: value }));
  return (
    <>
      <ListScreen<Employee> title="Employees" queryKey="employees" fetch={employeesApi.list} params={params} searchPlaceholder="Search name, code or phone" emptyText="No employees found"
        header={
          <Row style={{ marginBottom: 12 }}>
            <Button small variant="secondary" icon="filter" title={count ? `Filters (${count})` : 'Filters'} style={{ flex: 1 }} onPress={() => setOpen(true)} />
            <CanAccess permission="payroll.create"><Button small icon="plus" title="Add employee" style={{ flex: 1 }} onPress={() => router.push('/payroll/employees/new')} /></CanAccess>
          </Row>}
        renderItem={(e) => (
          <Card onPress={() => router.push(`/payroll/employees/${e.id}`)}>
            <Row><Txt bold style={{ flex: 1 }}>{e.name}</Txt>{e.is_active ? null : <Badge label="Inactive" tone="warning" />}
              {e.salary_structure ? <Txt bold>{formatCurrency(salaryTotals(e.salary_structure).net)}</Txt> : <Badge label="No salary" />}</Row>
            <Txt muted size={13}>{[e.employee_code, e.designation?.name, e.department?.name].filter(Boolean).join(' · ')}</Txt>
          </Card>
        )} />
      <Sheet visible={open} title="Filters" onClose={() => setOpen(false)} footer={
        <Row><Button title="Clear" variant="secondary" style={{ flex: 1 }} onPress={() => setFilters(NO_FILTERS)} /><Button title="Show" style={{ flex: 1 }} onPress={() => setOpen(false)} /></Row>}>
        <Select label="Department" allowClear options={departments.map((d) => ({ value: d.id, label: d.name }))} value={filters.department_id} onChange={set('department_id')} />
        <Select label="Designation" allowClear options={designations.map((d) => ({ value: d.id, label: d.name }))} value={filters.designation_id} onChange={set('designation_id')} />
        <FieldShell label="Status"><Segmented value={filters.is_active} onChange={set('is_active')} options={[{ value: '', label: 'All' }, { value: '1', label: 'Active' }, { value: '0', label: 'Inactive' }]} /></FieldShell>
        <DateField label="Joined from" allowClear value={filters.joining_date_from} onChange={set('joining_date_from')} />
        <DateField label="Joined up to" allowClear value={filters.joining_date_to} onChange={set('joining_date_to')} />
      </Sheet>
    </>
  );
}
