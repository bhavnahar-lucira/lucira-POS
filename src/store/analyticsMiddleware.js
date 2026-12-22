// src/store/analyticsMiddleware.js
// Tracks cart/customer actions at the Redux level rather than inside
// individual hooks — attachCustomer/detachCustomer are dispatched from more
// than one call site (useCustomerSession.js and useCart.js), so catching
// them here guarantees every dispatch is tracked exactly once.

import { REHYDRATE } from 'redux-persist';
import tracker from '@/lib/analytics/tracker';
import EVENTS, { WEBENGAGE_EVENTS } from '@/lib/analytics/events';
import { buildRemoveFromCartData, buildViewCartData, buildUserEventData, cartItemsToCheckoutItems } from '@/lib/analytics/webengageEvents';
import { getPromotionDiscountType } from '@/lib/normalizers/promotion';
import { isMaskedValue } from '@/lib/normalizers/customer';

// OrnaVerse masks customerMobile ("******9991") for store (non-admin) logins, and WebEngage keys a
// customer on their real mobile. The cart keeps the full number staff typed (mobile search / new
// customer) as customerContactMobile; prefer that, then an unmasked customerMobile. With neither, the
// tracker sends the masked number and the server looks the real one up (customerMobileResolver.js).
function realMobile(...candidates) {
  return candidates.find((m) => m && !isMaskedValue(String(m))) ?? null;
}

// Looks up the full cart line (with its `attributes`) from the pre-dispatch cart,
// since the reducer has already applied add/remove/qty changes by the time this
// middleware runs. Lets CART_ITEM_REMOVED/CART_ITEM_QTY_CHANGED carry full product
// detail, not just the bare itemId/sizeId/styleId identifiers on the action payload.
function findCartItem(preCart, { itemId, sizeId, styleId }) {
  return preCart?.items?.find(
    (i) => i.itemId === itemId && i.sizeId === sizeId && i.styleId === styleId
  ) ?? null;
}

export const analyticsMiddleware = (store) => (next) => (action) => {
  // Captured before next(action) — detachCustomer's reducer resets cart to
  // initialState synchronously, so this is the only place the outgoing
  // customer's identity (and any about-to-be-removed cart line) is still readable.
  const preCart = store.getState().cart;

  const result = next(action);

  switch (action.type) {
    // The attached customer survives a closed tab (redux-persist → localStorage) but the tracker session
    // lives in sessionStorage and doesn't, which left every later event for that customer unsent.
    // Restart it quietly — no login event, the customer didn't log in again.
    case REHYDRATE: {
      const cart = action.payload?.cart;
      if (!cart?.customerId || !action.payload?.auth?.isAuthenticated) break;
      if (tracker.getSession()?.customerId === cart.customerId) break;
      const state = store.getState();
      tracker.startSession({
        customerId:     cart.customerId,
        customerName:   cart.customerName,
        customerMobile: realMobile(cart.customerContactMobile, cart.customerMobile) ?? cart.customerMobile,
        agentUsername:  state.auth?.user?.username ?? null,
        storeId:        state.store?.activeStoreId   ?? null,
        storeName:      state.store?.activeStoreName ?? null,
        storeCode:      state.store?.activeStoreCode ?? null,
      });
      break;
    }

    case 'cart/attachCustomer': {
      const state = store.getState();
      const { customerId, customerName } = action.payload;
      const customerMobile = realMobile(state.cart?.customerContactMobile, action.payload.customerMobile)
        ?? action.payload.customerMobile;
      tracker.startSession({
        customerId,
        customerName,
        customerMobile,
        agentUsername: state.auth?.user?.username ?? null,
        storeId:        state.store?.activeStoreId   ?? null,
        storeName:      state.store?.activeStoreName ?? null,
        storeCode:      state.store?.activeStoreCode ?? null,
      });
      tracker.trackWebEngage(WEBENGAGE_EVENTS.LOGIN, buildUserEventData({ mobile: customerMobile, name: customerName }));
      break;
    }

    case 'cart/detachCustomer': {
      // Still inside the tracker session here, so with no real number the session's party id is used.
      const outgoingMobile = realMobile(preCart?.customerContactMobile, preCart?.customerMobile);
      if (preCart?.customerId) {
        tracker.trackWebEngage(
          WEBENGAGE_EVENTS.LOGOUT,
          buildUserEventData({ mobile: outgoingMobile, name: preCart.customerName }),
          outgoingMobile ? { identityMobile: outgoingMobile } : {},
        );
      }
      tracker.endSession('manual');
      // endSession() above already clears the tracker's own session, so track()'s
      // usual session-derived customer_id is gone by now — read it from preCart instead.
      tracker.track(EVENTS.CUSTOMER_DETACHED, {
        customer_id: preCart?.customerId ?? undefined,
      });
      break;
    }

    case 'cart/removeItem': {
      const item = findCartItem(preCart, action.payload);
      tracker.track(EVENTS.CART_ITEM_REMOVED, {
        ...action.payload,
        item_name:  item?.itemName ?? null,
        unit_price: item?.unitPrice ?? null,
        quantity:   item?.quantity ?? null,
        image:      item?.image ?? null,
        ...item?.attributes,
      });
      if (item) {
        tracker.trackWebEngage(
          WEBENGAGE_EVENTS.REMOVE_FROM_CART,
          buildRemoveFromCartData(item.attributes, { price: item.unitPrice, quantity: item.quantity }),
        );
      }
      break;
    }

    case 'cart/updateQuantity': {
      const item = findCartItem(preCart, action.payload);
      // action.payload already carries the new quantity.
      tracker.track(EVENTS.CART_ITEM_QTY_CHANGED, {
        ...action.payload,
        item_name:  item?.itemName ?? null,
        unit_price: item?.unitPrice ?? null,
        ...item?.attributes,
      });
      break;
    }

    case 'ui/openCart': {
      const state = store.getState();
      tracker.track(EVENTS.CART_OPENED, {
        item_count: state.cart?.items?.length ?? 0,
        value:      state.cart?.total ?? null,
        store_id:   state.store?.activeStoreId ?? null,
      });
      tracker.trackWebEngage(WEBENGAGE_EVENTS.VIEW_CART, buildViewCartData({
        value: state.cart?.total ?? null,
        items: cartItemsToCheckoutItems(state.cart?.items ?? []),
      }));
      break;
    }

    case 'cart/clearCart': {
      // reason distinguishes a completed sale / explicit clear / logout's
      // 'session_reset' (see abandonedCartMiddleware's matching case) so a
      // GA4/WebEngage funnel can tell those apart instead of one undifferentiated event.
      tracker.track(EVENTS.CART_CLEARED, {
        reason: action.payload?.reason ?? 'manual',
        item_count: preCart?.items?.length ?? undefined,
      });
      break;
    }

    case 'cart/applyPromo': {
      // Only the identifying fields — promoDetails is the full promotion
      // entity and too large/noisy to send as an event property.
      const { promoCode, discountAmount, promoDetails } = action.payload;
      tracker.track(EVENTS.PROMO_APPLIED, {
        promoCode,
        discountAmount,
        // %-off vs flat-₹-off — same helper usePromoValidation groups "similar promo" by.
        discountType: promoDetails ? getPromotionDiscountType(promoDetails) : undefined,
      });
      break;
    }

    default:
      break;
  }

  return result;
};
