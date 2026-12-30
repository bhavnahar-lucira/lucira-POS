// HR / Employee lookups.
// All functions are pure HTTP wrappers — no business logic.

import axiosInstance from '@/lib/axios/axiosInstance';
import API from '@/constants/apiEndpoints';
import { storeJcListRequest, uniqueJcs } from '@/lib/storeJcs';

/**
 * The jewelry consultants (JCs) of a store, exactly as OrnaVerse's own POS lists them
 * (its listPosCompanySalesExecutives): the employee ↔ store links with the sales-executive
 * role that are not disabled. Removing a JC from a store in OrnaVerse (or linking one from
 * another store) shows here on the next fetch — HR/Employee/List kept every employee whose
 * home store this is, removed or not, and missed JCs linked in from another store.
 * @param {number} companyId
 * @returns {Promise<{ Entities: { employee_id: number, employee_name: string, employee_code: string }[] }>}
 */
export async function getEmployeesByCompany(companyId) {
  const response = await axiosInstance.post(API.HR.EMPLOYEE_COMPANY_LIST, storeJcListRequest(companyId));
  return { Entities: uniqueJcs(response.data?.Entities) };
}

