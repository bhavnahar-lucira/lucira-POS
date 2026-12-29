'use client';

import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useSalesPersonOptions } from '@/hooks/schemes/useSalesPersonOptions';

/**
 * @param {{ companyId: number|null, value: number|null, onChange: (employeeId: number) => void }} props
 */
export default function SalesPersonSelect({ companyId, value, onChange, placeholder = 'Select jewelry consultant', cacheMs }) {
  const { salesPersons, isLoading } = useSalesPersonOptions(companyId, { cacheMs });

  return (
    <Select
      value={value != null ? String(value) : ''}
      onValueChange={(v) => onChange(Number(v))}
      disabled={isLoading}
    >
      <SelectTrigger className="w-full data-[size=default]:h-11">
        <SelectValue placeholder={isLoading ? 'Loading…' : placeholder} />
      </SelectTrigger>
      <SelectContent className="max-h-56 overflow-y-auto">
        {salesPersons.map((p) => (
          <SelectItem key={p.employee_id} value={String(p.employee_id)}>
            {p.employee_name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
