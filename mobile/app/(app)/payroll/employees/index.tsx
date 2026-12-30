import { useState } from 'react';
import { useRouter } from 'expo-router';
import { employeesApi } from '@/api/payroll';
import { salaryTotals, useDepartments, useDesignations } from '@/components/payroll/shared';
import { Badge, Button, CanAccess, Card, DateField, FieldShell, ListScreen, Row, Segmented, Select, Sheet, Txt } from '@/components/ui';
import { formatCurrency } from '@/lib/utils';
import type { Employee } from '@/types';
import { useT } from '@/hooks/useT';

const NO_FILTERS = { department_id: '', designation_id: '', is_active: '', joining_date_from: '', joining_date_to: '' };

export default function Employees() {
  const tr = useT();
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
      <ListScreen<Employee> title={tr('Employees')} queryKey="employees" fetch={employeesApi.list} params={params} searchPlaceholder={tr('Search name, code or phone')} emptyText={tr('No employees found')}
        header={
          <Row style={{ marginBottom: 12 }}>
            <Button small variant="secondary" icon="filter" title={count ? tr('Filters ({count})', { count }) : tr('Filters')} style={{ flex: 1 }} onPress={() => setOpen(true)} />
            <CanAccess permission="payroll.create"><Button small icon="plus" title={tr('Add employee')} style={{ flex: 1 }} onPress={() => router.push('/payroll/employees/new')} /></CanAccess>
          </Row>}
        renderItem={(e) => (
          <Card onPress={() => router.push(`/payroll/employees/${e.id}`)}>
            <Row><Txt bold style={{ flex: 1 }}>{e.name}</Txt>{e.is_active ? null : <Badge label={tr('Inactive')} tone="warning" />}
              {e.salary_structure ? <Txt bold>{formatCurrency(salaryTotals(e.salary_structure).net)}</Txt> : <Badge label={tr('No salary')} />}</Row>
            <Txt muted size={13}>{[e.employee_code, e.designation?.name, e.department?.name].filter(Boolean).join(' · ')}</Txt>
          </Card>
        )} />
      <Sheet visible={open} title={tr('Filters')} onClose={() => setOpen(false)} footer={
        <Row><Button title={tr('Clear')} variant="secondary" style={{ flex: 1 }} onPress={() => setFilters(NO_FILTERS)} /><Button title={tr('Show')} style={{ flex: 1 }} onPress={() => setOpen(false)} /></Row>}>
        <Select label={tr('Department')} allowClear options={departments.map((d) => ({ value: d.id, label: d.name }))} value={filters.department_id} onChange={set('department_id')} />
        <Select label={tr('Designation')} allowClear options={designations.map((d) => ({ value: d.id, label: d.name }))} value={filters.designation_id} onChange={set('designation_id')} />
        <FieldShell label={tr('Status')}><Segmented value={filters.is_active} onChange={set('is_active')} options={[{ value: '', label: tr('All') }, { value: '1', label: tr('Active') }, { value: '0', label: tr('Inactive') }]} /></FieldShell>
        <DateField label={tr('Joined from')} allowClear value={filters.joining_date_from} onChange={set('joining_date_from')} />
        <DateField label={tr('Joined up to')} allowClear value={filters.joining_date_to} onChange={set('joining_date_to')} />
      </Sheet>
    </>
  );
}
