// src/lib/zoho/zohoCrmService.js
// SERVER-ONLY service for Zoho CRM Integration.
// Strictly protected: handles OAuth token refresh and deals/leads fetching server-side.

function clean(val, fallback = '') {
  if (!val) return fallback;
  return String(val).trim().replace(/^["']|["']$/g, '').trim();
}

// Global cache to persist across Fast Refresh and dev server recompilations
globalThis.__zohoCache = globalThis.__zohoCache || {
  token: null,
  expiresAt: 0,
  rateLimitedUntil: 0,
  inFlightPromise: null,
  resolvedAccountsUrl: null,
  resolvedApiUrl: null,
};

function getCredentials() {
  return {
    accountsUrl: clean(process.env.ZOHO_CRM_ACCOUNTS_URL, 'https://accounts.zoho.in'),
    apiUrl: clean(process.env.ZOHO_CRM_API_URL, 'https://www.zohoapis.in'),
    clientId: clean(process.env.ZOHO_CRM_CLIENT_ID),
    clientSecret: clean(process.env.ZOHO_CRM_CLIENT_SECRET),
    refreshToken: clean(process.env.ZOHO_CRM_REFRESH_TOKEN),
  };
}

/**
 * Attempts token refresh against a specific Zoho Accounts domain.
 * Zoho OAuth 2.0 expects parameters in the URL query string on POST /oauth/v2/token.
 */
async function requestTokenFromDomain(domain, clientId, clientSecret, refreshToken) {
  const params = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
  });

  const url = `${domain}/oauth/v2/token?${params.toString()}`;

  const res = await fetchWithRetry(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  });

  const rawText = await res.text();
  let json = {};
  try {
    json = JSON.parse(rawText);
  } catch {
    // not valid JSON
  }

  return { res, rawText, json };
}

/**
 * Retrieves a valid Zoho CRM access token, refreshing if expired.
 * Deduplicates concurrent calls via inFlightPromise and caches for 55 minutes.
 * Automatically tries .in and .com accounts domains if needed.
 * @returns {Promise<string>}
 */
export async function getZohoAccessToken() {
  const cache = globalThis.__zohoCache;
  const now = Date.now();

  // 1. Return cached token if still valid
  if (cache.token && now < cache.expiresAt) {
    return cache.token;
  }

  // 2. If a request is already in-flight, await the same promise
  if (cache.inFlightPromise) {
    return cache.inFlightPromise;
  }

  // 3. Cooldown check
  if (now < cache.rateLimitedUntil) {
    const remainingSec = Math.ceil((cache.rateLimitedUntil - now) / 1000);
    throw new Error(
      `Zoho CRM is cooling down from continuous requests. Please wait ${remainingSec}s before retrying.`
    );
  }

  const request = (async () => {
      const { accountsUrl, apiUrl, clientId, clientSecret, refreshToken } = getCredentials();

      if (!clientId || !clientSecret || !refreshToken) {
        throw new Error('Zoho CRM credentials (Client ID, Client Secret, Refresh Token) are missing in environment.');
      }

      // Try configured domain first (e.g. accounts.zoho.in)
      const primaryDomain = accountsUrl.replace(/\/+$/, '');
      const fallbackDomain = primaryDomain.includes('.in')
        ? 'https://accounts.zoho.com'
        : 'https://accounts.zoho.in';

      let result = await requestTokenFromDomain(primaryDomain, clientId, clientSecret, refreshToken);

      // Check for rate limit
      if (result.rawText.includes('too many requests') || result.rawText.includes('Access Denied')) {
        cache.rateLimitedUntil = Date.now() + 60 * 1000;
        throw new Error(
          'Zoho rate limit: Too many token requests made continuously. Zoho requires a 1–2 minute cooldown. Please wait a moment and try again.'
        );
      }

      // If invalid_client, try the alternate domain (.com vs .in) in case the app was registered in a different DC
      if (result.json?.error === 'invalid_client' || result.rawText.includes('invalid_client')) {
        console.warn(`[Zoho CRM] Domain (${primaryDomain}) returned invalid_client. Checking alternate domain (${fallbackDomain})...`);
        const altResult = await requestTokenFromDomain(fallbackDomain, clientId, clientSecret, refreshToken);
        if (altResult.json?.access_token) {
          result = altResult;
          cache.resolvedAccountsUrl = fallbackDomain;
          cache.resolvedApiUrl = fallbackDomain.includes('.in') ? 'https://www.zohoapis.in' : 'https://www.zohoapis.com';
        }
      }

      if (!result.res.ok && !result.json?.access_token) {
        throw new Error(`Failed to refresh Zoho token (${result.res.status}): ${result.rawText}`);
      }

      if (!result.json?.access_token) {
        const errDetail = result.json?.error_description || result.json?.error || result.rawText;
        throw new Error(`Zoho token error: ${errDetail}`);
      }

      cache.token = result.json.access_token;
      const expiresInSec = result.json.expires_in || result.json.expires_in_sec || 3600;
      // Cache for up to 55 minutes
      cache.expiresAt = Date.now() + (expiresInSec - 300) * 1000;
      if (!cache.resolvedAccountsUrl) {
        cache.resolvedAccountsUrl = primaryDomain;
        cache.resolvedApiUrl = result.json.api_domain || apiUrl;
      }

      return cache.token;
  })();
  cache.inFlightPromise = request.finally(() => { cache.inFlightPromise = null; });
  return cache.inFlightPromise;
}

/** Drops the cached token so the next call refreshes it (e.g. after Zoho rejects it with 401). */
function invalidateZohoToken() {
  const cache = globalThis.__zohoCache;
  cache.token = null;
  cache.expiresAt = 0;
}

// The connection to Zoho drops now and then ("fetch failed" — nothing reached Zoho), so a request is tried
// up to 3 times before giving up with a readable message.
async function fetchWithRetry(url, options, attempts = 3) {
  for (let i = 1; ; i += 1) {
    try {
      return await fetch(url, { ...options, signal: AbortSignal.timeout(20000) });
    } catch (err) {
      if (i >= attempts) {
        throw new Error('Could not reach Zoho CRM — the connection dropped. Please press Refresh in a moment.', { cause: err });
      }
      await new Promise((r) => setTimeout(r, 800 * i));
    }
  }
}

async function zohoGet(url) {
  let res = await fetchWithRetry(url, { headers: { Authorization: `Zoho-oauthtoken ${await getZohoAccessToken()}` } });
  if (res.status === 401) {
    invalidateZohoToken();
    res = await fetchWithRetry(url, { headers: { Authorization: `Zoho-oauthtoken ${await getZohoAccessToken()}` } });
  }
  return res;
}

export const UNASSIGNED_STORE = 'Unassigned';

/** A Zoho field as plain text — lookup fields arrive as { name, id }. */
function fieldText(v) {
  if (v == null) return '';
  if (typeof v === 'object') return String(v.name ?? '').trim();
  return String(v).trim();
}

/**
 * Zoho search criteria treat ( ) , and \ as syntax, so they're escaped in user text.
 * Name fields only support starts_with (matches the start of any word), not contains.
 */
function criteriaValue(text) {
  return text.replace(/([\\(),])/g, '\\$1');
}

/** Zoho criteria limiting records to these owners (user ids), or '' for every owner. */
function ownerCriteria(ownerIds) {
  if (!ownerIds?.length) return '';
  const parts = ownerIds.map((id) => `(Owner:equals:${id})`);
  return parts.length > 1 ? `(${parts.join('or')})` : parts[0];
}

const allOf = (parts) => {
  const list = parts.filter(Boolean);
  return list.length > 1 ? `(${list.join('and')})` : list[0] ?? '';
};

/**
 * Normalizes a raw Zoho CRM Deal or Lead object into a clean, flat structure.
 * Supports both Deals and Leads modules seamlessly.
 * @param {object} d
 * @returns {object}
 */
export function formatDealRow(d) {
  if (!d) return null;

  const contactName =
    d.Contact_Name?.name ||
    d.Full_Name ||
    `${d.First_Name || ''} ${d.Last_Name || ''}`.trim() ||
    '';

  const dealName =
    d.Deal_Name ||
    d.Full_Name ||
    (contactName ? `${contactName}'s Opportunity` : 'Untitled Deal');

  // Only the deal's own store fields — the record owner is a person, not a store.
  const storeAssigned = fieldText(d.Store_Assigned) || fieldText(d.Store_Name);

  return {
    id:                     String(d.id || ''),
    dealName,
    dealOwner:              d.Owner?.name || '',
    ownerId:                d.Owner?.id ? String(d.Owner.id) : null,
    dealOwnerEmail:         d.Owner?.email || '',
    contactName,
    contactId:              d.Contact_Name?.id || String(d.id || ''),
    stage:                  d.Stage || d.Lead_Status || 'New Lead',
    mobile:                 d.Mobile || d.Phone || '',
    alternateMobile:        d.Alternate_mobile || '',
    email:                  d.Email || '',
    customerActivityDate:   d.Customer_activity_date || null,
    dealTriggerEvent:       d.Deal_Trigger_Event || '',
    probability:            d.Probability != null ? Number(d.Probability) : null,
    lastActivityTime:       d.Last_Activity_Time || null,
    modifiedTime:           d.Modified_Time || null,
    dealScore:              d.Deal_Score != null ? Number(d.Deal_Score) : (d.Engagement_Score != null ? Number(d.Engagement_Score) : null),
    utmSource:              d.UTM_Source || '',
    utmMedium:              d.UTM_Medium || '',
    utmCampaign:            d.UTM_Campaign || '',
    storeAssigned,
    amount:                 d.Amount != null ? Number(d.Amount) : 0,
    closingDate:            d.Closing_Date || null,
    type:                   d.Type || d.Record_Type || '',
    expectedRevenue:        d.Expected_Revenue != null ? Number(d.Expected_Revenue) : 0,
    nextStep:               d.Next_Step || '',
    leadSource:             d.Lead_Source || '',
    campaignSource:         d.Campaign_Source || '',
    createdBy:              d.Created_By?.name || '',
    createdTime:            d.Created_Time || null,
    modifiedBy:             d.Modified_By?.name || '',
    leadConversionTime:     d.Lead_Conversion_Time || null,
    salesCycleDuration:     d.Sales_Cycle_Duration || null,
    overallSalesDuration:   d.Overall_Sales_Duration || null,
    tag:                    Array.isArray(d.Tag) ? d.Tag.map((t) => t?.name ?? t).filter(Boolean).join(', ') : (d.Tag || ''),
    description:            d.Description || '',
    reasonForLoss:          d.Reason_For_Loss__s || '',
    connectedTo:            d.Account_Name?.name || (typeof d.Account_Name === 'string' ? d.Account_Name : '') || d.Company || '',
    recordType:             d.Record_Type || '',
    firstActivityDate:      d.First_Activity_Date || null,
    lastActivityDate:       d.Last_Activity_date || null,
    intentStage:            d.Intent_Stage || '',
    assignedAt:             d.Assigned_At || null,
    assignmentStatus:       typeof d.Assignment_Status === 'boolean' ? (d.Assignment_Status ? 'Assigned' : 'Unassigned') : (d.Assignment_Status || ''),
    socialLeadId:           d.leadchain0__Social_Lead_ID || '',
    addressCoordinates:     d.Address_Coordinates || d.Coordinates || '',
    addressCountry:         d.Address_Country_Region || d.Country || '',
    addressFlat:            d.Address_Flat_House_No_Building_Apartment_Name || d.Flat_House_No_Building_Apartment_Name || '',
    addressStreet:          d.Address_Street_Address || d.Street || '',
    addressCity:            d.Address_City || d.City || '',
    addressState:           d.Address_State_Province || d.State || '',
    addressZip:             d.Address_Zip_Postal_Code || d.Zip_Code || '',
    fullAddress:            d.full_Address || d.Full_Address || d.Address || '',
    // Jewelry specific clienteling & scheme fields
    purchaseReason:         d.Purchase_Reason || '',
    storeExecutive:         fieldText(d.Store_Executive),
    appointmentDateTime:    d.Appointment_Date_Time || null,
    birthday:               d.Birthday || null,
    anniversary:            d.Anniversary || null,
    schemeId:               d.Scheme_ID || null,
    schemeMonthlyAmount:    d.Scheme_Monthly_Amount != null ? Number(d.Scheme_Monthly_Amount) : null,
    enrollmentCode:         d.Enrollment_code || '',
    schemeDueDate:          d.Scheme_Due_date || null,
    allocationType:         d.Allocation_Type || '',
    numberOfActivity:       d.Number_of_activity != null ? Number(d.Number_of_activity) : null,
    // Deals only
    workStatus:             fieldText(d.Work_Status) === '-None-' ? '' : fieldText(d.Work_Status),
    closedReason:           fieldText(d.Closed_Reason),
    reasonForWon:           fieldText(d.Reason_For_Won),
    latestProductName:      fieldText(d.Latest_Product_Name),
    stageModifiedTime:      d.Stage_Modified_Time || null,
  };
}

/** Thrown when the Zoho token in .env.local has no permission to read the Deals module. */
export const DEALS_NO_ACCESS = 'ZOHO_DEALS_NO_ACCESS';
const DEALS_MAX_PAGES = 10;

const DEAL_FIELDS = [
  'id', 'Deal_Name', 'Contact_Name', 'Mobile', 'Alternate_mobile', 'Email', 'Owner', 'Created_By',
  'Stage', 'Work_Status', 'Intent_Stage', 'Store_Assigned', 'Store_Name', 'Store_Executive', 'Assigned_At',
  'Assignment_Status', 'Amount', 'Closing_Date', 'Lead_Source', 'UTM_Source', 'UTM_Medium', 'UTM_Campaign',
  'Purchase_Reason', 'Appointment_Date_Time', 'Reason_For_Loss__s', 'Reason_For_Won', 'Closed_Reason',
  'Latest_Product_Name', 'Created_Time', 'Modified_Time', 'Stage_Modified_Time',
].join(',');

const LEAD_FIELDS = [
  'id', 'Full_Name', 'First_Name', 'Last_Name', 'Email', 'Mobile', 'Phone',
  'Owner', 'Lead_Status', 'Lead_Source', 'UTM_Source', 'UTM_Medium', 'UTM_Campaign',
  'Deal_Trigger_Event', 'Record_Type', 'Created_Time', 'Modified_Time',
  'City', 'State', 'Country', 'Store_Name', 'Engagement_Score', 'Intent_Stage',
  'Assignment_Status', 'Full_Address', 'Street', 'Coordinates',
  'Purchase_Reason', 'Store_Executive', 'Appointment_Date_Time', 'Birthday', 'Anniversary',
  'Scheme_Monthly_Amount', 'Scheme_ID', 'Enrollment_code', 'Scheme_Due_date',
  'Allocation_Type', 'Number_of_activity',
].join(',');

/**
 * Fetches Zoho CRM Leads (module 'Leads', the default) or Deals (module 'Deals').
 * Supports date-wise criteria filtering (fromDate, toDate) on Created_Time, India time.
 * Deals without the Deals scope on the token throws an Error whose message is DEALS_NO_ACCESS.
 * @param {{
 *   page?: number,
 *   perPage?: number,
 *   store?: string,
 *   stage?: string,
 *   search?: string,
 *   fromDate?: string,
 *   toDate?: string,
 * }} params
 */
export async function getZohoDeals({
  page = 1,
  perPage = 50,
  store = 'all',
  stage = 'all',
  search = '',
  fromDate = '',
  toDate = '',
  ownerIds = null,
  module: crmModule = 'Leads',
} = {}) {
  await getZohoAccessToken();
  const cache = globalThis.__zohoCache || {};
  const baseUrl = cache.resolvedApiUrl || clean(process.env.ZOHO_CRM_API_URL, 'https://www.zohoapis.in');


  // Zoho rejects a word search shorter than 2 characters.
  search = search?.trim().length >= 2 ? search.trim() : '';

  // Construct date criteria if date filter is active
  let dateCriteria = '';
  if (fromDate && toDate) {
    dateCriteria = `((Created_Time:greater_equal:${fromDate}T00:00:00+05:30)and(Created_Time:less_equal:${toDate}T23:59:59+05:30))`;
  } else if (fromDate) {
    dateCriteria = `(Created_Time:greater_equal:${fromDate}T00:00:00+05:30)`;
  } else if (toDate) {
    dateCriteria = `(Created_Time:less_equal:${toDate}T23:59:59+05:30)`;
  }

  const owners = ownerCriteria(ownerIds);
  const urlFor = (module, nameField, fields = '', pg = page) => {
    const criteria = allOf([dateCriteria, owners, (dateCriteria || owners) && search ? `(${nameField}:starts_with:${criteriaValue(search)})` : '']);
    if (criteria) return `${baseUrl}/crm/v8/${module}/search?criteria=${encodeURIComponent(criteria)}${fields}&per_page=${perPage}&page=${pg}`;
    if (search) return `${baseUrl}/crm/v8/${module}/search?word=${encodeURIComponent(search)}${fields}&per_page=${perPage}&page=${pg}`;
    return `${baseUrl}/crm/v8/${module}?${fields ? `${fields.slice(1)}&` : ''}per_page=${perPage}&page=${pg}`;
  };

  // Each tab reads its own module: Leads never switches to Deals when the token gains the Deals scope.
  let res;
  let json = null;
  if (crmModule === 'Deals') {
    // Deals load every page for the chosen dates so the table and counts are complete. Zoho search
    // returns at most 2,000 records (10 pages of 200); beyond that more_records stays true and the tab says so.
    const data = [];
    let more = false;
    for (let pg = 1; pg <= DEALS_MAX_PAGES; pg += 1) {
      res = await zohoGet(urlFor('Deals', 'Deal_Name', `&fields=${DEAL_FIELDS}`, pg));
      if (res.status === 204) { more = false; break; }
      if (!res.ok) {
        const errText = await res.text();
        if (/OAUTH_SCOPE_MISMATCH|invalid oauth scope/i.test(errText)) throw new Error(DEALS_NO_ACCESS);
        throw new Error(`Zoho API Deals fetch failed (${res.status}): ${errText.slice(0, 200)}`);
      }
      const body = await res.json();
      data.push(...(body.data ?? []));
      more = !!body.info?.more_records;
      if (!more) break;
    }
    json = { data, info: { page: 1, per_page: data.length, count: data.length, more_records: more } };
  } else {
    res = await zohoGet(urlFor('Leads', 'Full_Name', `&fields=${LEAD_FIELDS}`));
  }

  if (!json && res.status === 204) {
    return {
      deals: [],
      info: { page, per_page: perPage, count: 0, more_records: false },
      summary: { total: 0, totalValue: 0, wonCount: 0, lostCount: 0, stores: [], stages: [], utmSources: [] },
    };
  }

  if (!json && !res.ok) {
    const errorText = await res.text();
    throw new Error(`Zoho API fetch failed (${res.status}): ${errorText}`);
  }

  json ??= await res.json();
  const rawList = Array.isArray(json.data) ? json.data : [];
  const pageRows = rawList.map(formatDealRow);
  let formattedList = pageRows;

  // Store and stage filter the page Zoho returned; the dropdown options always come from the whole page.
  if (store && store !== 'all') {
    // Zoho's record owner is the store / team that works the lead.
    formattedList = formattedList.filter((d) =>
      (d.dealOwner || UNASSIGNED_STORE).toLowerCase() === store.toLowerCase()
    );
  }
  if (stage && stage !== 'all') {
    formattedList = formattedList.filter((d) =>
      d.stage?.toLowerCase() === stage.toLowerCase()
    );
  }

  // Summary KPIs for the page
  const totalValue = formattedList.reduce((acc, d) => acc + (d.amount || 0), 0);
  const wonCount   = formattedList.filter((d) =>
    d.stage?.toLowerCase().includes('won') ||
    d.stage?.toLowerCase().includes('closed won') ||
    d.stage?.toLowerCase().includes('converted')
  ).length;
  const lostCount  = formattedList.filter((d) =>
    d.stage?.toLowerCase().includes('lost') ||
    d.stage?.toLowerCase().includes('closed lost') ||
    d.stage?.toLowerCase().includes('junk') ||
    d.stage?.toLowerCase().includes('not interested')
  ).length;

  const storeMap = {};
  const stageMap = {};
  const utmMap   = {};

  for (const d of pageRows) {
    const storeKey = d.dealOwner || UNASSIGNED_STORE;
    storeMap[storeKey] = (storeMap[storeKey] || 0) + 1;
    if (d.stage) {
      stageMap[d.stage] = (stageMap[d.stage] || 0) + 1;
    }
  }
  for (const d of formattedList) {
    if (d.utmSource) {
      utmMap[d.utmSource] = (utmMap[d.utmSource] || 0) + 1;
    }
  }

  return {
    deals: formattedList,
    info: json.info || { page, per_page: perPage, count: formattedList.length, more_records: false },
    summary: {
      total: formattedList.length,
      totalValue,
      wonCount,
      lostCount,
      stores: Object.entries(storeMap).map(([name, count]) => ({ name, count })),
      stages: Object.entries(stageMap).map(([name, count]) => ({ name, count })),
      utmSources: Object.entries(utmMap).map(([name, count]) => ({ name, count })),
    },
  };
}

/**
 * Fetches a single deal or lead by Zoho ID.
 * @param {string} recordId
 * @returns {Promise<object|null>}
 */
export async function getSingleZohoDeal(recordId, { ownerIds = null } = {}) {
  if (!recordId) return null;
  await getZohoAccessToken();
  const cache = globalThis.__zohoCache || {};
  const baseUrl = cache.resolvedApiUrl || clean(process.env.ZOHO_CRM_API_URL, 'https://www.zohoapis.in');

  // Try Deals first
  let res = await zohoGet(`${baseUrl}/crm/v8/Deals/${recordId}`);

  if (!res.ok) {
    // If scope mismatch or 404, try Leads
    res = await zohoGet(`${baseUrl}/crm/v8/Leads/${recordId}`);
  }

  if (res.status === 404 || res.status === 204) return null;

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Zoho record fetch failed (${res.status}): ${errorText}`);
  }

  const json = await res.json();
  const item = json?.data?.[0];
  if (!item) return null;
  if (ownerIds && !ownerIds.includes(String(item.Owner?.id))) return null;
  return formatDealRow(item);
}

function zohoApiBase() {
  const cache = globalThis.__zohoCache || {};
  return cache.resolvedApiUrl || clean(process.env.ZOHO_CRM_API_URL, 'https://www.zohoapis.in');
}

async function zohoJson(url) {
  const res = await zohoGet(url);
  if (res.status === 204) return { data: [], info: { more_records: false } };
  if (!res.ok) throw new Error(`Zoho request failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

const EVENT_FIELDS = 'Event_Title,Start_DateTime,End_DateTime,Owner,Who_Id,What_Id,$se_module,Venue,Description,Created_Time,Store_Name,Store_Executive';
const PHONE_TTL_MS = 30 * 60 * 1000;
globalThis.__zohoPhoneCache = globalThis.__zohoPhoneCache || { map: new Map(), contactsDenied: false };

const leadPhone = (l) => fieldText(l?.Mobile) || fieldText(l?.Phone) || null;
const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

function cachedPhone(key) {
  const hit = globalThis.__zohoPhoneCache.map.get(key);
  return hit && hit.until > Date.now() ? hit : null;
}

function rememberPhone(key, phone) {
  globalThis.__zohoPhoneCache.map.set(key, { phone, until: Date.now() + PHONE_TTL_MS });
}

async function leadsByIds(base, ids) {
  const out = new Map();
  for (const part of chunks(ids, 100)) {
    const json = await zohoJson(`${base}/crm/v8/Leads?ids=${part.join(',')}&fields=Mobile,Phone`);
    for (const l of json.data ?? []) out.set(String(l.id), leadPhone(l));
  }
  return out;
}

async function contactsByIds(base, ids) {
  const out = new Map();
  if (globalThis.__zohoPhoneCache.contactsDenied) return out;
  for (const part of chunks(ids, 100)) {
    const res = await zohoGet(`${base}/crm/v8/Contacts?ids=${part.join(',')}&fields=Mobile,Phone`);
    if (res.status === 204) continue;
    if (!res.ok) {
      if (/OAUTH_SCOPE_MISMATCH|invalid oauth scope/i.test(await res.text())) globalThis.__zohoPhoneCache.contactsDenied = true;
      return out;
    }
    for (const c of (await res.json()).data ?? []) out.set(String(c.id), leadPhone(c));
  }
  return out;
}

// Without Contacts/Deals access, a deal's customer is found through the lead it was converted from.
async function convertedLeadsByNames(base, names) {
  const byContact = new Map();
  const byDeal = new Map();
  const collect = (rows) => {
    for (const l of rows) {
      const c = l.$converted_detail ?? {};
      if (c.contact) byContact.set(String(c.contact), leadPhone(l));
      if (c.deal) byDeal.set(String(c.deal), leadPhone(l));
    }
  };
  const search = async (group) => {
    const parts = group.map((n) => `(Full_Name:equals:${criteriaValue(n)})`);
    const criteria = encodeURIComponent(parts.length > 1 ? `(${parts.join('or')})` : parts[0]);
    const res = await zohoGet(`${base}/crm/v8/Leads/search?criteria=${criteria}&converted=both&fields=Mobile,Phone,$converted_detail&per_page=200`);
    if (res.status === 204) return true;
    if (!res.ok) return false;
    collect((await res.json()).data ?? []);
    return true;
  };
  const searchable = names.filter((n) => !/[()]/.test(n));
  for (const group of chunks(searchable, 10)) {
    if (!(await search(group)) && group.length > 1) {
      for (const n of group) await search([n]);
    }
  }
  return { byContact, byDeal };
}

/** Adds each meeting's customer mobile from the lead or contact it is linked to. */
async function attachMeetingPhones(base, raw, meetings) {
  const keys = raw.map((e) => {
    const what = e.What_Id?.id ? String(e.What_Id.id) : null;
    const who = e.Who_Id?.id ? String(e.Who_Id.id) : null;
    if (e.$se_module === 'Leads' && what) return { lead: what };
    return { contact: who, deal: e.$se_module === 'Deals' ? what : null, name: fieldText(e.Who_Id) || fieldText(e.What_Id).replace(/_\d+$/, '') };
  });
  const keyOf = (k) => (k.lead ? `lead:${k.lead}` : k.contact ? `contact:${k.contact}` : k.deal ? `deal:${k.deal}` : null);
  const pending = keys.filter((k) => keyOf(k) && !cachedPhone(keyOf(k)));

  try {
    const leadIds = [...new Set(pending.map((k) => k.lead).filter(Boolean))];
    if (leadIds.length) {
      const found = await leadsByIds(base, leadIds);
      for (const id of leadIds) rememberPhone(`lead:${id}`, found.get(id) ?? null);
    }
    let rest = pending.filter((k) => !k.lead);
    const contactIds = [...new Set(rest.map((k) => k.contact).filter(Boolean))];
    if (contactIds.length) {
      const found = await contactsByIds(base, contactIds);
      for (const [id, phone] of found) rememberPhone(`contact:${id}`, phone);
      rest = rest.filter((k) => !found.has(k.contact));
    }
    const names = [...new Set(rest.map((k) => k.name).filter(Boolean))];
    if (names.length) {
      const { byContact, byDeal } = await convertedLeadsByNames(base, names);
      for (const k of rest) {
        const phone = (k.contact && byContact.get(k.contact)) || (k.deal && byDeal.get(k.deal)) || null;
        rememberPhone(keyOf(k), phone);
      }
    }
  } catch (err) {
    console.warn('[Zoho CRM] meeting phone lookup failed:', err.message);
  }

  return meetings.map((m, i) => {
    const key = keyOf(keys[i]);
    return { ...m, mobile: (key && cachedPhone(key)?.phone) || null };
  });
}

/**
 * Zoho "Meetings" (the Events module), read-only. Dates filter on the meeting's start (IST);
 * owner (the store / team that owns it in Zoho) filters the page Zoho returned.
 * @param {{ page?: number, perPage?: number, fromDate?: string, toDate?: string, owner?: string, search?: string }} params
 */
export async function getZohoMeetings({ page = 1, perPage = 100, fromDate = '', toDate = '', owner = 'all', search = '', zohoStore = null } = {}) {
  await getZohoAccessToken();
  const base = zohoApiBase();
  const term = search?.trim().length >= 2 ? search.trim() : '';
  const range = fromDate || toDate
    ? `(Start_DateTime:between:${fromDate || '2000-01-01'}T00:00:00+05:30,${toDate || '2100-12-31'}T23:59:59+05:30)`
    : '';
  const criteria = allOf([range, zohoStore ? `(Store_Name:equals:${criteriaValue(zohoStore)})` : '', term ? `(Event_Title:starts_with:${criteriaValue(term)})` : '']);
  const url = criteria
    ? `${base}/crm/v8/Events/search?criteria=${encodeURIComponent(criteria)}&fields=${EVENT_FIELDS}&per_page=${perPage}&page=${page}`
    : `${base}/crm/v8/Events?fields=${EVENT_FIELDS}&per_page=${perPage}&page=${page}&sort_by=Created_Time&sort_order=desc`;
  const json = await zohoJson(url);
  const raw = json.data ?? [];
  const mapped = raw.map((e) => ({
    id: String(e.id),
    title: fieldText(e.Event_Title) || 'Meeting',
    start: e.Start_DateTime ?? null,
    end: e.End_DateTime ?? null,
    owner: fieldText(e.Owner) || 'Unassigned',
    store: fieldText(e.Store_Name) || null,
    jc: fieldText(e.Store_Executive) || null,
    customer: fieldText(e.Who_Id) || null,
    relatedTo: fieldText(e.What_Id) || null,
    venue: fieldText(e.Venue) || null,
    description: fieldText(e.Description) || null,
    createdTime: e.Created_Time ?? null,
  }));
  const all = await attachMeetingPhones(base, raw, mapped);
  const owners = [...new Set(all.map((m) => m.owner))].sort();
  const meetings = (owner && owner !== 'all' ? all.filter((m) => m.owner === owner) : all)
    .sort((a, b) => new Date(a.start ?? 0) - new Date(b.start ?? 0));
  return { meetings, owners, info: json.info ?? { page, per_page: perPage, more_records: false } };
}

/**
 * Leads carrying a Birthday or Anniversary in Zoho, read-only, soonest upcoming first.
 * @param {{ type?: 'all'|'birthday'|'anniversary', month?: string|number, owner?: string }} params
 *   month — 1–12 to keep only that month, or 'all'.
 */
export async function getZohoBirthdays({ type = 'all', month = 'all', owner = 'all', ownerIds = null } = {}) {
  await getZohoAccessToken();
  const base = zohoApiBase();
  const fields = 'Full_Name,First_Name,Last_Name,Mobile,Phone,Email,Birthday,Anniversary,Owner,City,Lead_Status';
  const kinds = type === 'all' ? ['Birthday', 'Anniversary'] : [type === 'birthday' ? 'Birthday' : 'Anniversary'];
  const rows = [];
  for (const field of kinds) {
    for (let page = 1; page <= 10; page += 1) {
      const criteria = allOf([`(${field}:not_equal:null)`, ownerCriteria(ownerIds)]);
      const json = await zohoJson(`${base}/crm/v8/Leads/search?criteria=${encodeURIComponent(criteria)}&fields=${fields}&per_page=200&page=${page}`);
      for (const l of json.data ?? []) {
        if (!l[field]) continue;
        rows.push({
          id: `${l.id}-${field}`,
          leadId: String(l.id),
          kind: field === 'Birthday' ? 'Birthday' : 'Anniversary',
          date: l[field],
          name: fieldText(l.Full_Name) || `${fieldText(l.First_Name)} ${fieldText(l.Last_Name)}`.trim() || 'Unknown',
          mobile: fieldText(l.Mobile) || fieldText(l.Phone) || null,
          email: fieldText(l.Email) || null,
          owner: fieldText(l.Owner) || 'Unassigned',
          city: fieldText(l.City) || null,
          status: fieldText(l.Lead_Status) || null,
        });
      }
      if (!json.info?.more_records) break;
    }
  }
  // "Today" in India time — the server may run in UTC.
  const [ty, tm, td] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).split('-').map(Number);
  const today = new Date(ty, tm - 1, td);
  const nextOccurrence = (iso) => {
    const [, m, d] = String(iso).split('-').map(Number);
    let next = new Date(today.getFullYear(), m - 1, d);
    if (next < today) next = new Date(today.getFullYear() + 1, m - 1, d);
    return next;
  };
  const owners = [...new Set(rows.map((r) => r.owner))].sort();
  const list = rows
    .filter((r) => month === 'all' || Number(String(r.date).split('-')[1]) === Number(month))
    .filter((r) => owner === 'all' || r.owner === owner)
    .map((r) => {
      const n = nextOccurrence(r.date);
      const pad = (x) => String(x).padStart(2, '0');
      return { ...r, next: `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}` };
    })
    .sort((a, b) => a.next.localeCompare(b.next));
  return { rows: list, owners };
}
