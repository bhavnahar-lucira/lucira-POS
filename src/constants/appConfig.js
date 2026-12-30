const APP_CONFIG = {

  // ── METAL TYPE IDs ────────────────────────────────────────────────────────
  METAL_TYPES: {
    GOLD:      106,
    SILVER:    107,
    PLATINUM:  108,
    PALLADIUM: 109,
    ALLOY:     111,
  },

  // ── ATTRIBUTE TYPE IDs (Services/Master/Attributes/List's attribute_type_id) ─
  // Confirmed live 2026-09-30 against OrnaVerse's own real POS client (the
  // catalog Filters panel's Karat/Metal Color/Diamond Shape/Collection
  // dropdowns each fire this same endpoint with one of these ids).
  ATTRIBUTE_TYPES: {
    KARAT:         17,
    METAL_COLOR:   18,
    DIAMOND_SHAPE: 19,
    COLLECTION:    12,
    // Custom Estimate's stone table (Diamonds/stones) — CONFIRMED LIVE 2026-10-02.
    STONE_QUALITY: 20,
    STONE_COLOR:   23,
  },

  // ── CUSTOM ESTIMATE ────────────────────────────────────────────────────────
  // Stone item-group options are item groups whose base_item_id is 13 (raw
  // stone), filtered client-side from the full ItemGroups/List response —
  // CONFIRMED LIVE 2026-10-02 (Diamond/Color Stone/Cubic Zirconia on this
  // tenant). Not an attribute_type_id lookup like the others above.
  CUSTOM_ESTIMATE_STONE_BASE_ITEM_ID: 13,
  // OrnaVerse role of a jewelry consultant ("sales executive") — what its POS filters the JC list by. CONFIRMED LIVE 2026-12-30.
  JC_ROLE_ID: 9,
  // Ticket diamond / gemstone dropdowns are built from OrnaVerse's raw stone items in these item groups
  // (ItemGroups/List: 112 "Diamond", 113 "Color Stone") — CONFIRMED LIVE 2026-12-28.
  TICKET_STONE_GROUPS: { DIAMOND: 112, GEMSTONE: 113 },

  // ── URD PURCHASE MASTER ITEMS ─────────────────────────────────────────────
  URD_MASTER_ITEMS: {
    GOLD: 46875,
  },

  CURRENCY: {
    INR_ID:     103,
    INR_CODE:   'INR',
    INR_SYMBOL: '₹',
  },

  // ── DOCUMENT TYPES ────────────────────────────────────────────────────────
  DOCUMENT_TYPES: {
    POS_INVOICE:     54,  // prefix "LJ"
    POS_ORDER:       53,  // prefix "RPO"
    RETURN:          55,  // prefix "PSR"
    CREDIT_NOTE:     55,  // prefix "PSR" — confirmed live 2026-10-16: OrnaVerse
                           // has no separate Credit Note document series on this
                           // tenant; Credit Notes are issued as Return (PSR)
                           // documents. The old value (123, "CRN") matched zero
                           // real DocumentNumbering rows for any store, which
                           // made useOrderHeaderConfig's isConfigMissing guard
                           // correctly but silently block every Credit Note
                           // submission — the actual major bug reported.
    REFUND:          126, // prefix "RFD"
    POS_RECEIPT:     57,  // prefix "PRC"
    EXCHANGE:        56,  // prefix "EXC"
    BUYBACK:         97,  // prefix "BYB"
    URD_PURCHASE:    104, // prefix "URD"
    REPAIR_IN:       117, // prefix "REPI"
    REPAIR_OUT:      118, // prefix "RPO" (distinct document_id from POS_ORDER
                           // despite the same prefix text — this store's own config)
    REPAIR_INVOICE:  119, // prefix "RIN"
    SCHEME_RECEIPT:  99,  // prefix "SPY"
    SCHEME_ENROLLMENT: 125, // prefix "HO-SEN"
    ESTIMATION:      52,  // prefix "QTN" — same constant pricingService.js
    INTERSTORE_RETURN: 128,
    BRANCH_OUT:      32,  // prefix "BOT"
    BRANCH_IN:       33,  // prefix "BIT"
    STOCK_ALLOCATION: 37, // prefix "SAL"
    RESERVE:         141, // prefix "RSV"
  },

  // ── INTERSTORE RETURN ──────────────────────────────────────────────────────
  INTERSTORE_RETURN_STATUS: {
    DRAFT:                 0,
    PENDING_APPROVAL:      1,
    APPROVED:              2,
    PENDING_SETTLEMENT:    3,
    CLOSED:                4,
    REJECTED:              5,
    PERMANENTLY_CLOSED:    6,
    DEEMED_SUPPLY:         7,
  },
  INTERSTORE_RETURN_PATHWAY: {
    SAME_STORE:              1,
    COCO_CROSS_STORE:        2,
    FRANCHISEE_MEDIATED:     3,
  },
  INTERSTORE_RETURN_TRANSACTION_TYPE: {
    RETURN:   1,
    EXCHANGE: 2,
    BUYBACK:  3,
  },
  INTERSTORE_RETURN_SOURCE_PROCUREMENT_TYPE: {
    CONSIGNMENT_BASED: 1,
    PURCHASE_BASED:    2,
    PRE_ORNAVERSE:     3,
  },

  // ── COMPLIANCE ────────────────────────────────────────────────────────────
  // OrnaVerse's own default delivery date on a POS Order line when none is
  // sent — observed live 2026-12-02 (order dated 02/12 got 17/12). Only used
  // to show the default at checkout; the POS doesn't send it unless changed.
  ORDER_DEFAULT_DELIVERY_DAYS: 15,

  COMPLIANCE: {
    PAN_MANDATORY_THRESHOLD: 200000,
    CASH_DAILY_LIMIT: 199999,
  },

  // ── TAX ───────────────────────────────────────────────────────────────────
  TAX: {
    GST_RATE: 0.03,
  },

  // ── PAGINATION ────────────────────────────────────────────────────────────
  // Take: 0 = fetch all (use only for small/static datasets)
  PAGINATION: {
    DEFAULT_TAKE:       50,
    CATALOG_TAKE:       16,
    ORDERS_TAKE:        50,
    INVOICES_TAKE:      100,
    TRANSACTIONS_TAKE:  50,   // returns, refunds, exchange, buyback, URD, repair
    SCHEMES_TAKE:       0,    // fetch all — small dataset
    CATEGORIES_TAKE:    0,    // fetch all — small static dataset
    CUSTOMERS_TAKE:     50,   // paginated browse
    CUSTOMERS_ALL_TAKE: 5000, // cap per live API search (useCustomerSearch) result page
    EMPLOYEES_ALL_TAKE: 5000, // one-off full fetch for name search
    ANALYTICS_TAKE:     12,   // months for revenue charts
  },

  // ── STALE TIMES (milliseconds) ────────────────────────────────────────────
  STALE_TIME: {
    STATIC:    30 * 60 * 1000, // 30 min — categories, payment modes, schemes, location
    CATALOG:    5 * 60 * 1000, // 5 min  — product catalog, item detail
    CUSTOMER:   5 * 60 * 1000, // 5 min  — customer data
    ORDERS:     2 * 60 * 1000, // 2 min  — orders, invoices, transactions
    STOCK:      1 * 60 * 1000, // 1 min  — live stock levels
    ANALYTICS: 10 * 60 * 1000, // 10 min — analytics charts (slow-changing)
    MASTER_DATA: 24 * 60 * 60 * 1000,
  },

  // ── SESSION ───────────────────────────────────────────────────────────────
  SESSION: {
    IDLE_TIMEOUT_MS:       10 * 60 * 1000,
    STAFF_IDLE_TIMEOUT_MS: 20 * 60 * 1000,
    WARNING_BEFORE:        30 * 1000,
  },

  SEARCH: {
    DEBOUNCE_MS:      300,
    MIN_QUERY_LENGTH:   2,
  },

  // ── PAYMENT MODES ─────────────────────────────────────────────────────────
  PAYMENT_MODES: {
    LOYALTY_MODE_TYPE: 11,
    // Matched against each mode's code and name, ignoring case, spaces and punctuation
    // (so "COD-Amazon", "COD - Amazon" and "COD Amazon" are the same entry).
    ALLOWLIST: ['Cash', 'Credit Card', 'Debit Card', 'UPI', 'District - Zomato'],
    DENYLIST: [
      'COD-Amazon',
      'Exchange',
      'Return',
      'Old Gold',
      'Order Advance',
      'Scheme Payment',
      'scheme Enrollment',
      'Spin the Wheel',
      'Spin the Wheel :-Coin',
      'GoKwik',
      'Razorpay',
    ],
  },

  // ── REPAIR STAGES ─────────────────────────────────────────────────────────
  REPAIR: {
    STAGES: {
      INTAKE:   'intake',   // RepairIn created
      WORKSHOP: 'workshop', // RepairOut posted (with craftsman)
      READY:    'ready',    // RepairOut received back (RepairIn returned)
      INVOICED: 'invoiced', // RepairInvoice created and posted
    },
  },

  // ── ESTIMATION STATUSES ───────────────────────────────────────────────────
  ESTIMATION: {
    STATUSES: {
      DRAFT:     'draft',     // created, not yet posted
      CONVERTED: 'converted', // posted → became an invoice/order
      CANCELLED: 'cancelled', // customer declined
    },
  },

  // ── ORDER STATUS ───────────────────────────────────────────────────────────
  // document_status: 2 (Cancelled)              → CANCELLED
  // document_status: 0 (Draft)                  → DRAFT
  // document_status: 1 (Posted), balance <= 0                        → PAID
  // document_status: 1 (Posted), balance > 0 && receipt_amount > 0   → PARTIAL
  // document_status: 1 (Posted), balance > 0 && receipt_amount == 0  → DUE
  // POS order with every item billed (fulfilment Shipped, or on an invoice that used its advance) → INVOICED
  // POS order with only some items billed                                                         → PART_INVOICED
  ORDER_STATUS: {
    PAID:      'paid',
    PARTIAL:   'partial',
    DUE:       'due',
    INVOICED:  'invoiced',
    PART_INVOICED: 'part_invoiced',
    CANCELLED: 'cancelled',
    DRAFT:     'draft',
  },

};

export default APP_CONFIG;