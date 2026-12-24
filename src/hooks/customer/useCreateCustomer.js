import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { toast } from 'sonner';
import tracker from '@/lib/analytics/tracker';
import { WEBENGAGE_EVENTS } from '@/lib/analytics/events';
import { buildUserEventData } from '@/lib/analytics/webengageEvents';
import { createCustomer, getCustomer } from '@/services/customerService';
import { buildCustomerCreatePayload, normalizeCustomer } from '@/lib/normalizers/customer';
import { selectActiveStoreId } from '@/store/slices/storeSlice';
import { QUERY_KEYS } from '@/constants/queryKeys';
import TOAST from '@/constants/toastMessages';

function syncCustomerToShopify({ party_id, party_name, mobile, email }) {
  fetch('/api/customers/shopify-sync', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ party_id, party_name, mobile, email }),
  }).catch((err) => console.warn('[syncCustomerToShopify] failed', err));
}

export function useCreateCustomer() {
  const queryClient   = useQueryClient();
  const activeStoreId = useSelector(selectActiveStoreId);

  const mutation = useMutation({
    mutationFn: async (formValues) => {
      try {
        // Look up the number as OrnaVerse stores it (buildCustomerCreatePayload drops +91): GetCustomer only
        // matches the stored 10 digits, so "+91…" never found an existing customer (checked live 2026-12-23).
        const mobile = String(formValues.mobile ?? '');
        const lookupResponse = await getCustomer(mobile.startsWith('+91') ? mobile.slice(3) : mobile);
        const existing = lookupResponse?.data?.Entities?.[0] ?? null;
        if (existing) {
          return { _existing: true, customer: normalizeCustomer(existing) };
        }
      } catch (err) {
        // Lookup failed — proceed to create (fail-open, not fail-closed),
        // but log it: this is the only duplicate-mobile guard, so a silent
        // miss here right before a cashier retry is how duplicates happen.
        console.warn('[useCreateCustomer] duplicate-mobile lookup failed, proceeding to create', err);
      }

      const entity = buildCustomerCreatePayload({
        ...formValues,
        company_id: activeStoreId,
      });
      const response = await createCustomer(entity);
      return { _existing: false, response };
    },

    onSuccess: (result, formValues) => {
      const customerName   = formValues.party_name;
      const customerMobile = formValues.mobile;

      if (result._existing) {
        toast.info(`Customer ${customerName} already exists. Using existing record.`);
      } else {
        const customerId = result.response?.data?.EntityId;
        toast.success(TOAST.CUSTOMER.CREATED(customerName));
        tracker.trackWebEngage(
          WEBENGAGE_EVENTS.SIGNUP,
          buildUserEventData({ mobile: customerMobile, email: formValues.email, name: customerName }),
          { identityMobile: customerMobile },
        );
        syncCustomerToShopify({
          party_id:   customerId,
          party_name: customerName,
          mobile:     customerMobile,
          email:      formValues.email,
        });

        queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.CUSTOMERS.LOOKUP(customerMobile),
        });
        queryClient.invalidateQueries({ queryKey: ['customers'] });
      }
    },
    
    onError: (error) => {
      toast.error(error?.serverMessage ?? TOAST.CUSTOMER.CREATE_FAILED);
    },
  });

  // Wrap mutateAsync to always return { customerId, customerName, customerMobile }
  const wrappedMutation = {
    ...mutation,
    mutateAsync: async (formValues) => {
      const result = await mutation.mutateAsync(formValues);

      if (result._existing) {
        return {
          customerId:     result.customer.customerId,
          customerName:   result.customer.customerName,
          customerMobile: result.customer.customerMobile,
          _existing:      true,
        };
      }

      return {
        customerId:     result.response?.data?.EntityId,
        customerName:   formValues.party_name,
        customerMobile: formValues.mobile,
        _existing:      false,
      };
    },
  };

  return wrappedMutation;
}