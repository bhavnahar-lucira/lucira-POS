import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import {
  getFinancialYears,
  resolveCurrentFinancialYear,
  getDocumentNumberingList,
  resolveDocumentConfig,
} from '@/services/documentConfigService';
import { selectActiveStoreId, selectActiveStoreCode } from '@/store/slices/storeSlice';
import { QUERY_KEYS } from '@/constants/queryKeys';

/**
 * @param {number} documentId — the document TYPE constant for this flow
 *   (e.g. 54 = POS Invoice, 53 = POS Order — see DocumentNumbering rows).
 *
 * A store that has never raised this document type has no numbering row yet: OrnaVerse creates it on the
 * store's first save (confirmed live 2026-11-29, Somajiguda's first scheme enrollment). Posting config
 * (ledger, tax, auto-posting, editable number) is identical at every store for every document type, so
 * another store's row stands in until then instead of blocking the first document.
 */
export function useOrderHeaderConfig(documentId) {
  const companyId = useSelector(selectActiveStoreId);
  const storeCode = useSelector(selectActiveStoreCode);

  // Drives ledger_id/financial_year_id/auto_posting etc. directly on the
  // Invoice/Order Create entity — checkout data must always reflect live
  // state (see useCheckoutPricing/useActivePromotions/useRetrieveCustomer).
  const finYearQuery = useQuery({
    queryKey: QUERY_KEYS.DOCUMENT_CONFIG.FINANCIAL_YEARS(),
    queryFn:  getFinancialYears,
    staleTime: 10 * 1000,
    gcTime: 0,
  });

  const docNumQuery = useQuery({
    queryKey: QUERY_KEYS.DOCUMENT_CONFIG.DOCUMENT_NUMBERING(),
    queryFn:  getDocumentNumberingList,
    staleTime: 10 * 1000,
    gcTime: 0,
  });

  const now = new Date();

  const currentFinancialYear = finYearQuery.data
    ? resolveCurrentFinancialYear(finYearQuery.data, now)
    : null;

  const storeConfig = (docNumQuery.data && companyId)
    ? resolveDocumentConfig(docNumQuery.data, documentId, companyId, now)
    : null;
  const otherStoreRow = (!storeConfig && docNumQuery.data)
    ? docNumQuery.data.find((r) => r.document_id === documentId)
    : null;
  const docConfig = storeConfig
    ?? (otherStoreRow ? resolveDocumentConfig(docNumQuery.data, documentId, otherStoreRow.company_id, now) : null);
  const isConfigMissing = !!(
    docNumQuery.data && companyId && !docConfig &&
    !docNumQuery.data.some((r) => r.document_id === documentId && r.company_id === companyId)
  );

  return {
    financialYearId:        currentFinancialYear?.financial_year_id ?? null,
    ledgerId:                docConfig?.ledger_id ?? null,
    isTaxApplicable:         docConfig?.is_tax_applicable ?? true,
    autoPosting:             docConfig?.auto_posting ?? true,
    isDocumentNumberEditable:docConfig?.is_document_number_editable ?? false,
    payableLedgerId:         docConfig?.payable_ledger_id ?? null,
    receivableLedgerId:      docConfig?.receivable_ledger_id ?? null,
    numberOfBackdatedDays:   docConfig?.number_of_backdated_days ?? null,
    isLoading: finYearQuery.isLoading || docNumQuery.isLoading,
    isReady:   !!currentFinancialYear && !!docConfig,
    isError: finYearQuery.isError || docNumQuery.isError,
    isConfigMissing,
    refetch: () => {
      finYearQuery.refetch();
      docNumQuery.refetch();
    },
  };
}
