const API = {

  // ─────────────────────────────────────────────────────────────────────────
  // AUTHENTICATION
  // ─────────────────────────────────────────────────────────────────────────
  AUTH: {
    GENERATE_TOKEN: 'connect/token',
    REFRESH_TOKEN:  'connect/token',
    SWITCH_COMPANY: 'Account/SwitchCompany',
  },

  // Not under Services/ — Serenity's generic file-upload endpoint, used by
  // the Interstore Return photo-attach flow (see interstoreReturnService.js).
  FILES: {
    TEMPORARY_UPLOAD: 'File/TemporaryUpload',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // STORES
  // ─────────────────────────────────────────────────────────────────────────
  STORES: {
    GET_USER_STORES: 'Services/Administration/Stores/GetUserStores',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // HR — EMPLOYEE
  // ─────────────────────────────────────────────────────────────────────────
  HR: {
    EMPLOYEE_LIST: 'Services/HR/Employee/List',
    // A store's jewelry consultants as OrnaVerse's own POS lists them (employee ↔ store links).
    EMPLOYEE_COMPANY_LIST: 'Services/HR/EmployeesCompanyRel/List',
  },

  SETTINGS: {
    GET_PAYMENT_MODES:        'Services/Administration/PaymentReceiptMode/List',
    GET_PAYMENT_MODES_REFUND: 'Services/Administration/PaymentReceiptMode/PaymentModesForRefund',
    GET_BANK_POS_ACCOUNTS:    'Services/Administration/BankPOS/List',
    GET_TAXES:                'Services/Common/GetTaxes',
    CHECK_METAL_RATE_TODAY:   'Services/Common/Common/CheckMetalRateForToday',
    GET_REASON_CODES:         'Services/Administration/Reason/List',
    GET_CONFIG:               'Services/Administration/Configuration/GetConfig',
    USER_DATA:                'DynamicData/RemoteData.UserData',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // LOCATION MASTER
  // ─────────────────────────────────────────────────────────────────────────
  LOCATION: {
    COUNTRIES: 'Services/Master/Countries/List',
    STATES:    'Services/Master/States/List',
    CITIES:    'Services/Master/Cities/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // CATEGORIES
  // ─────────────────────────────────────────────────────────────────────────
  CATEGORIES: {
    GET_TYPES:       'Services/Master/Type/List',
    GET_SUBTYPES:    'Services/Master/SubType/List',
    GET_SUBTYPE_DETAILS: 'Services/Master/SubTypeDetails/List',
    GET_ITEM_GROUPS: 'Services/Master/ItemGroups/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ITEMS / PRODUCTS (Master data)
  // ─────────────────────────────────────────────────────────────────────────
  ITEMS: {
    LIST:          'Services/Master/Items/List',
    URD_LIST:      'Services/Master/AllItems/List',
    RETRIEVE:      'Services/Master/Items/Retrieve',
    SIZES:         'Services/Master/ItemsSizes/List',
    ATTRIBUTES:    'Services/Master/Attributes/List',
    DESIGNS:       'Services/Master/Style/GetDesigns',
    DESIGN_DETAIL: 'Services/Master/Style/Retrieve',
    STYLE_LIST:            'Services/Master/Style/List',
    STYLE_CREATE:          'Services/Master/Style/Create',
    STYLE_CREATE_VARIANTS: 'Services/Master/Style/CreateVariants',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // CATALOG (Live store inventory)
  // ─────────────────────────────────────────────────────────────────────────
  CATALOG: {
    GET_PRODUCTS:              'Services/Inventory/ProductCatalog/List',
    GET_STOCK_BY_STORES:       'Services/Inventory/ProductCatalog/GetStockByStores',
    GET_STOCK_BY_STORES_BATCH: 'Services/Inventory/ProductCatalog/GetStockByStoresBatch',
  },

  INVENTORY: {
    GET_STOCK:          'Services/Inventory/GetStock',
    STOCK_JOURNAL_LIST: 'Services/Inventory/StockJournal/List',
    STOCK_JOURNAL_BOM_LIST: 'Services/Inventory/StockJournalBOM/List',
    ITEM_ENQUIRIES_CREATE: 'Services/POS/ItemEnquiries/Create',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // HELPERS (rate calculation)
  // ─────────────────────────────────────────────────────────────────────────
  HELPERS: {
    GET_RATE:           'Services/Helpers/GetRate',
    GET_LABOUR_RATE:    'Services/Helpers/GetLabourRate',
    GET_METAL_RATE:     'Services/Helpers/GetMetalRate',
    GET_ATTRIBUTE:      'Services/Helpers/GetAttribute',
    SET_SALES_ITEMS:    'Services/Helpers/SetSalesItems',
    SET_RETURN_ITEMS:   'Services/Helpers/SetReturnItems',
    SET_BUYBACK_ITEMS:  'Services/Helpers/SetBuyBackItems',
    SET_EXCHANGE_ITEMS: 'Services/Helpers/SetExchangeItems',
    UPDATE_ITEM_RATES:  'Services/Helpers/UpdateItemRates',
    SET_URD_ITEMS:      'Services/Helpers/SetURDItems',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // CUSTOMERS
  // ─────────────────────────────────────────────────────────────────────────
  CUSTOMERS: {
    GET_CUSTOMER: 'Services/POS/Customer/GetCustomer',
    LIST:         'Services/POS/Customer/List',
    RETRIEVE:     'Services/POS/Customer/Retrieve',
    CREATE:       'Services/POS/Customer/Create',
    UPDATE:       'Services/POS/Customer/Update',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // WALK-IN
  // ─────────────────────────────────────────────────────────────────────────
  WALKIN: {
    REGISTER: 'Services/POS/WalkIn/Register',
    LOOKUP: 'Services/POS/WalkIn/Lookup',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // PARTY (Customer 360)
  // ─────────────────────────────────────────────────────────────────────────
  PARTY: {
    RETRIEVE: 'Services/Master/Party/PartyRetrieve',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ORDERS (POS native)
  // Flow: Create → (optional Update) → Post
  // Key: transaction_id | Number: document_no | Date: document_date
  // Amount: net_amount | Status DERIVED (not a field):
  //   balance_amount <= 0                        → "paid"
  //   balance_amount > 0 && receipt_amount > 0   → "partial"
  //   balance_amount > 0 && receipt_amount == 0  → "due"
  // ─────────────────────────────────────────────────────────────────────────
  ORDERS: {
    CREATE:         'Services/POS/Order/Create',
    UPDATE:         'Services/POS/Order/Update',
    POST:           'Services/POS/Order/Post',
    CANCEL:         'Services/POS/Order/Cancel',
    UNUSED_ADVANCE: 'Services/POS/Order/UnusedAdvance',
    RETRIEVE:       'Services/POS/Order/Retrieve',
    RECEIPT_LIST:   'Services/POS/OrderReceipt/List',
    LIST:           'Services/POS/Order/List',
    APPLY_DISCOUNT: 'Services/POS/Order/ApplyAdditionalDiscount',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ORDER FULFILLMENT
  // ─────────────────────────────────────────────────────────────────────────
  ORDER_FULFILLMENT: {
    READY_TO_INVOICE: 'Services/POS/OrderItems/List',
    ALL_OPEN:          'Services/Inventory/OrderItemFulfilment/List',
    RETRIEVE:          'Services/Inventory/OrderItemFulfilment/Retrieve',
    UPDATE:            'Services/Inventory/OrderItemFulfilment/Update',
    STATUS_COUNTS:     'Services/Inventory/OrderItemFulfilment/GetStatusCounts',
    SUGGEST_STORE:     'Services/Inventory/OrderItemFulfilment/SuggestStore',
    ROUTE_TO_STORE:    'Services/Inventory/OrderItemFulfilment/RouteToStore',
    REJECT_ITEM:       'Services/Inventory/OrderItemFulfilment/RejectItem',
    HISTORY_LIST:      'Services/Inventory/FulfilmentItemHistory/List',
    HISTORY_CREATE:    'Services/Inventory/FulfilmentItemHistory/Create',
    REASONS:           'Services/Administration/ReasonStatus/List',
    POS_ORDER_ITEM:    'Services/POS/OrderItems/Retrieve',
    SALES_ORDER_ITEM:  'Services/Sales/OrderItems/Retrieve',
    WO_GET_ITEMS:      'Services/Production/WorkOrderDetails/GetWorkOrders',
    WO_CREATE:         'Services/Production/WorkOrder/Create',
    BAG_FORMAT:        'Services/Common/Common/GetFormat',
    KARIGARS:          'Services/HR/EmployeeLocation/List',
    SUPPLIERS:         'Services/Master/PreferredSupplier/List',
    SET_PURCHASE_ITEMS: 'Services/Helpers/SetPurchaseItems',
    PO_CREATE:         'Services/Purchase/Order/Create',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // INVOICES 
  // ─────────────────────────────────────────────────────────────────────────
  INVOICES: {
    CREATE:         'Services/POS/Invoice/Create',
    UPDATE:         'Services/POS/Invoice/Update',
    POST:           'Services/POS/Invoice/Post',
    CANCEL:         'Services/POS/Invoice/Cancel',
    RETRIEVE:       'Services/POS/Invoice/Retrieve',
    LIST:           'Services/POS/Invoice/List',
    ITEMS_LIST:     'Services/POS/InvoiceItems/List',
    GENERATE_PDF:   'Services/POS/Invoice/GeneratePDF',
    APPLY_DISCOUNT: 'Services/POS/Invoice/ApplyAdditionalDiscount',
  },

  RESERVES: {
    CREATE:   'Services/POS/Reserve/Create',
    UPDATE:   'Services/POS/Reserve/Update',
    POST:     'Services/POS/Reserve/Post',
    CANCEL:   'Services/POS/Reserve/Cancel',
    RETRIEVE: 'Services/POS/Reserve/Retrieve',
    LIST:     'Services/POS/Reserve/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // INVOICE RECEIPTS
  // ─────────────────────────────────────────────────────────────────────────
  INVOICE_RECEIPTS: {
    CREATE:           'Services/POS/InvoiceReceipt/Create',
    LIST:             'Services/POS/InvoiceReceipt/List',
    VALIDATE_VOUCHER: 'Services/POS/InvoiceReceipt/ValidateVoucher',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // INVOICE HELPERS
  // ─────────────────────────────────────────────────────────────────────────
  INVOICE_HELPERS: {
    RECEIPTS_SELECT:      'Services/POS/POSReceiptsSelect/List',
    GET_PARTY_DAILY_CASH: 'Services/POS/POSInvoice/GetPartyDailyCash', // unaffected — confirmed working on its own
  },

  // ─────────────────────────────────────────────────────────────────────────
  // RETURNS
  // ─────────────────────────────────────────────────────────────────────────
  RETURNS: {
    CREATE:     'Services/POS/Return/Create',
    POST:       'Services/POS/Return/Post',
    CANCEL:     'Services/POS/Return/Cancel',
    RETRIEVE:   'Services/POS/Return/Retrieve',
    LIST:       'Services/POS/Return/List',
    SOLD_ITEMS: 'Services/POS/InvoiceItems/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // REFUNDS
  // ─────────────────────────────────────────────────────────────────────────
  REFUNDS: {
    CREATE:           'Services/POS/Refund/Create',
    UPDATE:           'Services/POS/Refund/Update',
    DELETE:           'Services/POS/Refund/Delete', // no longer in OrnaVerse's Refund service — use CANCEL
    CANCEL:           'Services/POS/Refund/Cancel',
    RETRIEVE:         'Services/POS/Refund/Retrieve',
    LIST:             'Services/POS/Refund/List',
    CUSTOMER_CREDITS: 'Services/POS/POSReceiptsSelect/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // CREDIT NOTES
  // ─────────────────────────────────────────────────────────────────────────
  CREDIT_NOTES: {
    CREATE:   'Services/POS/CreditNote/Create',
    POST:     'Services/POS/CreditNote/Post',
    CANCEL:   'Services/POS/CreditNote/Cancel',
    RETRIEVE: 'Services/POS/CreditNote/Retrieve',
    LIST:     'Services/POS/CreditNote/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ADVANCE RECEIPT — a pure prepayment (no items, no linked invoice yet),
  // confirmed live 2026-10-16 by capturing OrnaVerse's own POS "Advance F8"
  // tab. Genuinely a different document from Credit Note (which is an
  // item-level Return, document_id 55) — this is document_id 57 ("PRC",
  // the same as APP_CONFIG.DOCUMENT_TYPES.POS_RECEIPT), flagged with
  // is_advance:true. One Create call fully commits it — no separate Post
  // step, confirmed live (the created receipt's document_status was already
  // 1/Completed with no Post call made).
  // ─────────────────────────────────────────────────────────────────────────
  ADVANCE_RECEIPT: {
    CREATE:   'Services/POS/Receipt/Create',
    CANCEL:   'Services/POS/Receipt/Cancel',
    RETRIEVE: 'Services/POS/Receipt/Retrieve',
    LIST:     'Services/POS/Receipt/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // EXCHANGE
  // ─────────────────────────────────────────────────────────────────────────
  EXCHANGE: {
    CREATE:   'Services/POS/Exchange/Create',
    POST:     'Services/POS/Exchange/Post',
    CANCEL:   'Services/POS/Exchange/Cancel',
    RETRIEVE: 'Services/POS/Exchange/Retrieve',
    LIST:     'Services/POS/Exchange/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // BUY BACK
  // ─────────────────────────────────────────────────────────────────────────
  BUYBACK: {
    CREATE:   'Services/POS/BuyBack/Create',
    POST:     'Services/POS/BuyBack/Post',
    CANCEL:   'Services/POS/BuyBack/Cancel',
    RETRIEVE: 'Services/POS/BuyBack/Retrieve',
    LIST:     'Services/POS/BuyBack/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // URD PURCHASE (Old Gold / Unregistered Dealer)
  // ─────────────────────────────────────────────────────────────────────────
  URD_PURCHASE: {
    CREATE:   'Services/POS/URDPurchase/Create',
    POST:     'Services/POS/URDPurchase/Post',
    CANCEL:   'Services/POS/URDPurchase/Cancel',
    RETRIEVE: 'Services/POS/URDPurchase/Retrieve',
    LIST:     'Services/POS/URDPurchase/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // REPAIR
  // ─────────────────────────────────────────────────────────────────────────
  REPAIR: {
    REPAIR_ORDER_LIST:     'Services/Inventory/Repair/List',
    REPAIR_ORDER_RETRIEVE: 'Services/Inventory/Repair/Retrieve',
    REPAIR_ORDER_CREATE:   'Services/Inventory/Repair/Create',
    REPAIR_ORDER_POST:     'Services/Inventory/Repair/Post',
    REPAIR_ORDER_CANCEL:   'Services/Inventory/Repair/Cancel',
    REPAIR_SOLD_ITEMS:     'Services/POS/InvoiceItems/List',
    COMPANY_LOCATIONS:     'Services/Administration/CompanyWiseLocations/List',
    REPAIR_IN_CREATE:      'Services/POS/RepairIn/Create',
    REPAIR_IN_POST:        'Services/POS/RepairIn/Post',
    REPAIR_IN_CANCEL:      'Services/POS/RepairIn/Cancel',
    REPAIR_IN_RETRIEVE:    'Services/POS/RepairIn/Retrieve',
    REPAIR_IN_LIST:        'Services/POS/RepairIn/List',
    REPAIR_OUT_CREATE:     'Services/POS/RepairOut/Create',
    REPAIR_OUT_POST:       'Services/POS/RepairOut/Post',
    REPAIR_OUT_LIST:       'Services/POS/RepairOut/List',
    REPAIR_INVOICE_CREATE:   'Services/POS/RepairInvoice/Create',
    REPAIR_INVOICE_POST:     'Services/POS/RepairInvoice/Post',
    REPAIR_INVOICE_RETRIEVE: 'Services/POS/RepairInvoice/Retrieve',
    REPAIR_INVOICE_LIST:     'Services/POS/RepairInvoice/List',
    REPAIR_INVOICE_RECEIPT:  'Services/POS/RepairInvoiceReceipt/Create',
    REPAIR_INVOICE_HELPERS_GET_ADVANCES:  'Services/POS/POSRepairInvoice/GetAdvances',
    REPAIR_INVOICE_HELPERS_GET_SCHEME:    'Services/POS/POSRepairInvoice/GetScheme',
    REPAIR_INVOICE_HELPERS_GET_CREDIT:    'Services/POS/POSRepairInvoice/GetCreditNote',
    REPAIR_INVOICE_HELPERS_GET_EXCHANGE:  'Services/POS/POSRepairInvoice/GetExchange',
    REPAIR_ORDER_TRANSFER:   'Services/Inventory/Repair/Transfer',
    REPAIR_ORDER_RECALL:     'Services/Inventory/Repair/Recall',
    REPAIR_IN_AUTHORIZE:     'Services/POS/RepairIn/AuthorizeAndPost',
    REPAIR_OUT_RETRIEVE:     'Services/POS/RepairOut/Retrieve',
    REPAIR_RECEIPT_LIST:     'Services/POS/RepairReceipt/List',
    REPAIR_RECEIPT_RETRIEVE: 'Services/POS/RepairReceipt/Retrieve',
    REPAIR_RECEIPT_AUTHORIZE:'Services/POS/RepairReceipt/AuthorizeAndPost',
    REPAIRED_ITEMS:          'Services/POS/RepairItemsFromStock/List',
    REPAIRED_ITEMS_PRICE:    'Services/POS/RepairItemsFromStock/SetSalesItems',
    COMPANY_RETRIEVE:        'Services/Administration/Company/Retrieve',
    CUSTOMER_RETRIEVE:       'Services/POS/Customer/Retrieve',
    DOCUMENT_BY_ID:          'Services/Administration/Documents/GetDocumentById',
    DOCUMENT_NUMBERING:      'Services/Administration/DocumentNumbering/List',
    ITEM_MASTER_LIST:        'Services/Master/Items/List',
    COMPANY_LIST:            'Services/Administration/Company/List',
    PARTY_RETRIEVE:          'Services/Master/Party/Retrieve',
    REPAIR_IN_ITEMS:         'Services/POS/RepairInItems/List',
    BAG_BOM:                 'Services/Production/WIPJournal/GetSCRBOM',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // INTERSTORE RETURN (IRR)
  // ─────────────────────────────────────────────────────────────────────────
  BRANCH_TRANSFER: {
    DESTINATIONS:        'Services/Master/Party/List',
    PARTY_RETRIEVE:      'Services/Master/Party/Retrieve',
    COMPANY_LIST:        'Services/Administration/Company/List',
    COMPANY_RETRIEVE:    'Services/Administration/Company/Retrieve',
    COMPANY_LOCATIONS:   'Services/Administration/CompanyWiseLocations/List',
    FREIGHTS:            'Services/Master/Freight/List',
    STOCK:               'Services/Inventory/StockJournal/List',
    PRICE_COST:          'Services/Helpers/SetOutboundItemsWithCostPrice',
    PRICE_SALES:         'Services/Helpers/SetSalesItems',
    OUT_CREATE:          'Services/Inventory/BranchOut/Create',
    OUT_POST:            'Services/Inventory/BranchOut/Post',
    OUT_CANCEL:          'Services/Inventory/BranchOut/Cancel',
    OUT_RETRIEVE:        'Services/Inventory/BranchOut/Retrieve',
    OUT_LIST:            'Services/Inventory/BranchOut/List',
    IN_LIST:             'Services/Inventory/BranchIn/List',
    IN_RETRIEVE:         'Services/Inventory/BranchIn/Retrieve',
    IN_AUTHORIZE:        'Services/Inventory/BranchIn/AuthorizeAndPost',
  },

  STOCK_ALLOCATION: {
    CREATE:            'Services/Inventory/StockAllocation/Create',
    UPDATE:            'Services/Inventory/StockAllocation/Update',
    POST:              'Services/Inventory/StockAllocation/Post',
    RETRIEVE:          'Services/Inventory/StockAllocation/Retrieve',
    LIST:              'Services/Inventory/StockAllocation/List',
    CANCEL:            'Services/Inventory/StockAllocation/Cancel',
    ITEMS_LIST:        'Services/Inventory/StockAllocationItems/List',
    POS_ORDER_LINES:   'Services/POS/OrderItems/List',
    SALES_ORDER_LINES: 'Services/Sales/OrderItems/List',
    STOCK:             'Services/Inventory/StockJournal/List',
    SET_ITEMS:         'Services/Helpers/SetReturnItems',
    DOCUMENT_BY_ID:    'Services/Administration/Documents/GetDocumentById',
    DOCUMENT_NUMBERING: 'Services/Administration/DocumentNumbering/List',
  },

  INTERSTORE_RETURN: {
    CREATE:               'Services/POS/InterstoreReturn/Create',
    UPDATE:               'Services/POS/InterstoreReturn/Update',
    DELETE:               'Services/POS/InterstoreReturn/Delete',
    RETRIEVE:             'Services/POS/InterstoreReturn/Retrieve',
    LIST:                 'Services/POS/InterstoreReturn/List',
    SUBMIT_FOR_APPROVAL:  'Services/POS/InterstoreReturn/SubmitForApproval',
    APPROVE:              'Services/POS/InterstoreReturn/Approve',
    REJECT:               'Services/POS/InterstoreReturn/Reject',
    RESUBMIT:             'Services/POS/InterstoreReturn/Resubmit',
    RETURN_TO_ORIGIN:     'Services/POS/InterstoreReturn/ReturnToOrigin',
    LOCAL_ABSORPTION:     'Services/POS/InterstoreReturn/LocalAbsorption',
    ADD_ITEM_IMAGE:       'Services/POS/InterstoreReturn/AddItemImage',
    REMOVE_ITEM_IMAGE:    'Services/POS/InterstoreReturn/RemoveItemImage',
    SOLD_ITEMS:           'Services/POS/InvoiceItems/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // ESTIMATION / QUOTATION
  // ─────────────────────────────────────────────────────────────────────────
  ESTIMATION: {
    CREATE:   'Services/POS/Estimation/Create',
    UPDATE:   'Services/POS/Estimation/Update',
    POST:     'Services/POS/Estimation/Post',
    CANCEL:   'Services/POS/Estimation/Cancel',
    RETRIEVE: 'Services/POS/Estimation/Retrieve',
    LIST:     'Services/POS/Estimation/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // DAILY CLOSING
  // ─────────────────────────────────────────────────────────────────────────
  DAILY_CLOSING: {
    CREATE:   'Services/POS/DailyClosing/Create',
    RETRIEVE: 'Services/POS/DailyClosing/Retrieve',
    LIST:     'Services/POS/DailyClosing/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // CRM
  // Promotions, gift vouchers, walk-in leads/visits
  // ─────────────────────────────────────────────────────────────────────────
  CRM: {
    GET_PROMOTION:                'Services/CRM/Promotion/GetPromotion',
    LIST:                         'Services/CRM/Promotion/List',
    APPLY_PROMOTIONS:             'Services/Helper/ApplyPromotions',
    REVERSE_PROMOTION:            'Services/Helper/ReversePromotion',
    GIFT_VOUCHER_CHECK_UTILIZATION: 'Services/CRM/GiftVoucherTransactions/CheckUtilization',
    GIFT_VOUCHER_REDEEM:          'Services/CRM/GiftVoucherTransactions/CheckRedeem',
    CUSTOMER_LIST:                'Services/CRM/Customer/List',
    CUSTOMER_UPDATE:              'Services/CRM/Customer/Update',
    SOURCES_LIST:                 'Services/CRM/Sources/List',
    CUSTOMER_VISITS_LIST:         'Services/CRM/CustomerVisits/List',
    CUSTOMER_VISITS_CREATE:       'Services/CRM/CustomerVisits/Create',
    LOYALTY_CHECKOUT_SETTINGS:    'Services/CRM/LoyaltyCheckout/GetSettings',
    LOYALTY_CHECKOUT_PREVIEW:     'Services/CRM/LoyaltyCheckout/Preview',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // CUSTOMER HISTORY
  // ─────────────────────────────────────────────────────────────────────────
  CUSTOMER_HISTORY: {
    TRANSACTIONS:      'Services/Reports/CustomerHistory/Transactions',
    ITEM_TRANSACTIONS: 'Services/Reports/CustomerHistory/ItemTransactions',
    TOTAL_RECEIPTS:    'Services/Reports/CustomerHistory/TotalReceipts',
    TOTAL_PROMOTIONS:  'Services/Reports/CustomerHistory/TotalPromotions',
    PARTY_TRANSACTIONS: 'Services/Reports/CustomerHistory/GetPartyTransactions',
    SALES_INSIGHTS:     'Services/Reports/CustomerHistory/GetSalesInsights',
  },
  
  REWARDS: {
    GET_POINTS:      'Services/CRM/CustomerRewards/GetCustomerPoints',
    LOYALTY_HISTORY: 'Services/CRM/CustomerRewards/LoyaltyHistories',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // SCHEMES (Jewellery savings/instalment schemes)
  // ─────────────────────────────────────────────────────────────────────────
  SCHEMES: {
    LIST:                'Services/CRM/Schemes/List',
    ENROLLMENTS_LIST:    'Services/POS/SchemeEnrollment/List',
    ENROLL:              'Services/POS/SchemeEnrollment/Create',
    ENROLLMENT_RETRIEVE: 'Services/POS/SchemeEnrollment/Retrieve',
    ENROLLMENT_UPDATE:   'Services/POS/SchemeEnrollment/Update',
    RECEIPT_CREATE:      'Services/POS/SchemeReceipt/Create',
    RECEIPT_LIST:        'Services/POS/SchemeReceipt/List',
    MONTHLY_DETAILS:     'Services/POS/SchemeMonthlyDetails/List',
    MATURITY_BENEFIT:    'Services/Helper/GetSchemeMaturityBenefit',
    FORECLOSE_BENEFIT:   'Services/Helper/GetSchemeForcloseBenefit',
    CANCELLATION:        'Services/Helper/GetSchemeCancellation',
    RULES_LIST:          'Services/CRM/SchemesRules/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // DOCUMENT CONFIG 
  // ─────────────────────────────────────────────────────────────────────────
  DOCUMENT_CONFIG: {
    FINANCIAL_YEAR_LIST:   'Services/Administration/FinancialYear/List',
    DOCUMENT_NUMBERING_LIST: 'Services/Administration/DocumentNumbering/List',
    DOCUMENT_REPORTS_LIST: 'Services/Administration/DocumentReports/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // REPORT RENDERING
  // ─────────────────────────────────────────────────────────────────────────
  REPORT_RENDER: {
    RENDER:       'Print/Render',
    PRINT_RENDER: 'Print/PrintRender',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // REPORTS — curated reports from OrnaVerse's own Reporting module, each
  // confirmed live 2026-10-16 by capturing its real network call. Every one
  // here is its own dedicated, purpose-built endpoint — NOT the generic
  // Ad-hoc Report engine (a separate query-builder system, Services/
  // Reporting/AdhocReport/Run, wired separately when that's prioritized).
  // ─────────────────────────────────────────────────────────────────────────
  REPORTS: {
    POS_DASHBOARD:           'Services/Reports/POSDashbaord/List', // sic — real upstream typo, confirmed live
    CATEGORY_WISE_SALES:     'Services/Reports/CategoryWiseSalesReport/List',
    SALES_PERSON_WISE_SALES: 'Services/POS/SalesPersonWiseSales/List',
    SKU_VELOCITY:            'Services/Analytics/SKUVelocity', // no /List suffix — confirmed live; /List 404s
    OPEN_POS_ORDERS:         'Services/Reports/OpenPOSOrdersReport/List',
    ORDER_BIFURCATION:       'Services/Reports/OrderBifurcationReport/List',
    INVOICE_LINES:           'Services/POS/InvoiceItems/List',
  },

  // Generic ad-hoc report engine — confirmed live 2026-10-16. 111 user-built
  // reports behind one self-describing Run call ({Table: {Columns,
  // ColumnInfos, Rows}}); no company/date scoping built in (FilterOverrides
  // is empty on OrnaVerse's own default view too).
  ADHOC_REPORTS: {
    LIST: 'Services/Reporting/AdhocReport/List',
    RUN:  'Services/Reporting/AdhocReport/Run',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // EXCHANGE RATE
  // ─────────────────────────────────────────────────────────────────────────
  EXCHANGE_RATE: {
    GET: 'Services/Administration/ExchangeRate/GetExchangeRate',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // COSTING — metal rates + tenant-wide policy configuration (return
  // window, cash limits, credit limits, etc. — see complianceService.js)
  // ─────────────────────────────────────────────────────────────────────────
  COSTING: {
    ADD_METAL_RATE: 'Services/Costing/MetalRates/Create',
    POLICY_LIST:    'Services/Costing/Policy/List',
  },

  // ─────────────────────────────────────────────────────────────────────────
  // CUSTOM
  // ─────────────────────────────────────────────────────────────────────────
  CUSTOM: {
    ATTRIBUTES_DEFINITION_LIST: 'Services/Master/CustomAttributesDefinition/List',
    ATTRIBUTES_OPTIONS_LIST: 'Services/Master/CustomAttributesOptions/List',
    ATTRIBUTES_VALUES_LIST: 'Services/Master/CustomAttributesValues/List',
    CREATE_TEMP_VOUCHER: 'Services/POS/POSEstimationItems/CreateTempVoucher',
    TYPE_DETAILS_LIST: 'Services/Master/TypeDetails/List'
  },
};

export default API;