// Customer quote for a ticket product at the estimate / CAD stage: the figures, and the printable page in the
// same layout as Lucira's quote sheet (Diamond · Metal · Gemstone · Making Charges, each with its offer %,
// then GST and totals). The page is opened in a new window and printed, so "Save as PDF" downloads it.

import APP_CONFIG from '@/constants/appConfig';

export const QUOTE_COMPANY = {
  name: 'Lucira Jewelry',
  address: ['Regd Office -1402-2, DLH Park, S.V Road,', 'Near MTNL Staff', 'Quarters, Goregaon (West), Mumbai -'],
};

// Lucira brand (same values as the POS theme in app/globals.css and the logo in components/shared/Logo).
export const BRAND = {
  primary: '#5A413F', // deep burgundy
  accent: '#B77767',  // terracotta
  cream: '#FEF5F1',
  blush: '#EFE5DE',
  logo: 'https://cdn.shopify.com/s/files/1/0739/8516/3482/files/logo.svg',
  website: 'www.lucirajewelry.com',
};

// Shown at the bottom of every quote — keep identical across stores.
export const QUOTE_NOTES = [
  'All our diamonds are IGI certified Lab-Grown Diamonds.',
  'Since the design would be specifically made for you, there is a chance of a variance of 15% (more or less) in the gold usage.',
];

const num = (v) => {
  const n = Number(String(v ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
// Amounts keep their paise until the end, and only the final total is rounded to the rupee —
// the same arithmetic as the workflow team's own figures (sub total + GST, then round off).
const paise = (n) => Math.round(n * 100) / 100;
const afterDiscount = (amount, pct) => paise(amount * (1 - Math.min(Math.max(num(pct), 0), 100) / 100));

/**
 * @param {{
 *   diamonds: { shape, quality, carat, pieces, rate }[],
 *   metal: { karat, weight, color, rate },
 *   gemstones: { shape, weight, color, rate }[],
 *   making: { weight, rate },
 *   discounts: { diamond, metal, gemstone, making },
 * }} q
 */
export function computeQuote(q) {
  const diamondRows = q.diamonds.map((d) => ({ ...d, total: paise(num(d.carat) * num(d.rate)) }));
  const gemRows = q.gemstones.map((g) => ({ ...g, total: paise(num(g.weight) * num(g.rate)) }));
  const diamond = diamondRows.reduce((t, r) => t + r.total, 0);
  const gemstone = gemRows.reduce((t, r) => t + r.total, 0);
  const metal = paise(num(q.metal.weight) * num(q.metal.rate));
  const making = paise(num(q.making.weight) * num(q.making.rate));

  const net = {
    diamond: afterDiscount(diamond, q.discounts.diamond),
    metal: afterDiscount(metal, q.discounts.metal),
    gemstone: afterDiscount(gemstone, q.discounts.gemstone),
    making: afterDiscount(making, q.discounts.making),
  };
  const before = paise(diamond + metal + gemstone + making);
  const netBefore = paise(net.diamond + net.metal + net.gemstone + net.making);
  const gst = paise(before * APP_CONFIG.TAX.GST_RATE);
  const netGst = paise(netBefore * APP_CONFIG.TAX.GST_RATE);
  return {
    diamondRows, gemRows,
    gross: { diamond, metal, gemstone, making },
    net,
    before, netBefore, gst, netGst,
    total: Math.round(before + gst),
    netTotal: Math.round(netBefore + netGst),
  };
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const amt = (n) => (n ? Math.round(n).toLocaleString('en-IN') : '');
const pct = (p) => `${num(p)}%`;
const fixed = (v, d = 3) => (v === '' || v == null ? '' : num(v).toFixed(d));

/** The full printable HTML document. */
export function buildQuoteHtml({ q, result, productId, category, size = '', imageUrl, dateLabel, customer = '', consultant = '', store = '' }) {
  const band = (left, right) => `<tr class="band"><td colspan="5">${left}</td><td colspan="2" class="band-r">${right}</td></tr>`;
  const head = (cells) => `<tr class="colhead">${cells.map((c) => `<td>${c}</td>`).join('')}<td>Offer</td><td>After Offer</td></tr>`;
  const disc = (gross, p, net) => `<td class="num">${gross ? pct(p) : ''}</td><td class="num b">${gross ? amt(net) : ''}</td>`;

  const diamondRows = result.diamondRows.length
    ? result.diamondRows.map((d, i) => `<tr>
        <td>${esc([d.shape, d.quality].filter(Boolean).join(', '))}</td>
        <td class="c">${fixed(d.carat)}</td><td class="c">${esc(d.pieces ?? '')}</td>
        <td class="c">${amt(num(d.rate))}</td><td class="num b">${amt(d.total)}</td>
        ${i === 0 ? `<td class="num" rowspan="${result.diamondRows.length}">${pct(q.discounts.diamond)}</td><td class="num b" rowspan="${result.diamondRows.length}">${amt(result.net.diamond)}</td>` : ''}
      </tr>`).join('')
    : '<tr><td class="muted" colspan="7">No diamonds</td></tr>';

  const gemRows = result.gemRows.length
    ? result.gemRows.map((g, i) => `<tr>
      <td>${esc(g.shape)}</td><td class="c">${fixed(g.weight)}</td><td class="c">${esc(g.color)}</td>
      <td class="c">${amt(num(g.rate))}</td><td class="num b">${amt(g.total)}</td>
      ${i === 0 ? `<td class="num" rowspan="${result.gemRows.length}">${pct(q.discounts.gemstone)}</td><td class="num b" rowspan="${result.gemRows.length}">${amt(result.net.gemstone)}</td>` : ''}
    </tr>`).join('')
    : '<tr><td class="muted" colspan="7">No gemstones</td></tr>';

  const savings = Math.round(result.total - result.netTotal);
  // Size only for products that have one (rings, bangles, bracelets…).
  const info = [['Size', size], ['Customer', customer], ['Jewelry Consultant', consultant], ['Store', store]].filter(([, v]) => v);
  const title = ['Lucira Quote', productId, customer].filter(Boolean).join(' - ');

  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>
  :root { --brown: ${BRAND.primary}; --terra: ${BRAND.accent}; --cream: ${BRAND.cream}; --blush: ${BRAND.blush}; --line: #dccbc3; --ink: #2b1f1e; }
  @page { size: A4; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: Figtree, 'Segoe UI', Arial, Helvetica, sans-serif; color: var(--ink); margin: 0; background: #e9e2df; }
  .serif { font-family: 'Cormorant Garamond', Georgia, 'Times New Roman', serif; }
  .sheet { width: 210mm; max-width: 100%; margin: 0 auto 24px; padding: 10mm 11mm; background: #fff; box-shadow: 0 2px 14px rgba(43,31,30,.18); }
  .toolbar { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; justify-content: center; gap: 12px; flex-wrap: wrap;
    padding: 10px 16px; margin-bottom: 16px; background: var(--brown); color: #fff; font-size: 13px; }
  .toolbar button { font: inherit; font-weight: 700; padding: 8px 18px; border-radius: 999px; border: 0; cursor: pointer; background: #fff; color: var(--brown); }

  /* Letterhead */
  .lh { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-bottom: 10px; border-bottom: 2px solid var(--brown); }
  .lh img.logo { height: 44px; width: auto; display: block; }
  .lh .doc { text-align: right; }
  .lh .doc .t { font-size: 22px; letter-spacing: .18em; color: var(--brown); font-weight: 600; }
  .lh .doc .ref { margin-top: 2px; font-size: 13px; font-weight: 700; }
  .lh .doc .date { font-size: 11px; color: #6b5a57; }
  .rule { height: 3px; background: linear-gradient(90deg, var(--terra), var(--blush)); margin: 3px 0 12px; }

  /* Product + details */
  .intro { display: grid; grid-template-columns: 38mm 1fr; gap: 12px; margin-bottom: 12px; }
  .intro .img { border: 1px solid var(--line); border-radius: 8px; background: var(--cream); display: flex; align-items: center; justify-content: center; height: 38mm; overflow: hidden; }
  .intro .img img { max-width: 100%; max-height: 100%; object-fit: contain; }
  .intro .img .none { font-size: 11px; color: #9a8783; }
  .details { border: 1px solid var(--line); border-radius: 8px; background: var(--cream); padding: 10px 12px; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px; align-content: start; }
  .details .k { display: block; font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: var(--terra); font-weight: 700; }
  .details .v { font-size: 13px; font-weight: 600; }
  .details .wide { grid-column: 1 / -1; }

  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  td { border: 1px solid var(--line); padding: 5px 7px; vertical-align: middle; }
  .c { text-align: center; } .num { text-align: right; font-variant-numeric: tabular-nums; } .b { font-weight: 700; }
  .muted { color: #9a8783; font-style: italic; text-align: center; }
  .band td { background: var(--brown); color: #fff; font-weight: 700; text-align: center; font-size: 12.5px; letter-spacing: .06em; text-transform: uppercase; border-color: var(--brown); }
  .band td.band-r { background: var(--terra); border-color: var(--terra); }
  .colhead td { background: var(--blush); font-weight: 700; text-align: center; font-size: 11px; color: #4a3634; }
  .total td { font-weight: 700; background: #fbf7f5; }
  .sum td { font-weight: 700; }
  .grand td { background: var(--brown); color: #fff; font-size: 13.5px; border-color: var(--brown); }
  .grand td.pay { background: var(--terra); border-color: var(--terra); font-size: 15px; }
  .save td { font-weight: 700; color: var(--brown); background: var(--blush); }

  .notes { margin-top: 12px; border-left: 3px solid var(--terra); background: var(--cream); padding: 8px 12px; font-size: 11.5px; line-height: 1.55; border-radius: 0 6px 6px 0; }
  .notes .t { font-weight: 700; color: var(--brown); letter-spacing: .06em; text-transform: uppercase; font-size: 10.5px; }
  .foot { margin-top: 14px; padding-top: 8px; border-top: 1px solid var(--line); display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 10.5px; color: #6b5a57; }
  .foot .thanks { color: var(--brown); font-size: 14px; font-style: italic; }
  .foot img { height: 22px; width: auto; }

  @media print {
    body { background: #fff; } .toolbar { display: none; }
    .sheet { width: auto; margin: 0; padding: 0; box-shadow: none; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style></head>
<body>
<div class="toolbar">
  <span>Lucira quote ${esc(productId)} — choose <b>Save as PDF</b> as the destination to download it.</span>
  <button type="button" onclick="window.print()">Print / Save as PDF</button>
</div>
<div class="sheet">
  <div class="lh">
    <img class="logo" src="${BRAND.logo}" alt="${esc(QUOTE_COMPANY.name)}">
    <div class="doc">
      <div class="t serif">QUOTATION</div>
      <div class="ref">${esc(productId)}</div>
      <div class="date">${esc(dateLabel)}</div>
    </div>
  </div>
  <div class="rule"></div>

  <div class="intro">
    <div class="img">${imageUrl ? `<img src="${esc(imageUrl)}" alt="Design">` : '<span class="none">No image</span>'}</div>
    <div class="details">
      <div><span class="k">Product Category</span><span class="v">${esc(category || '—')}</span></div>
      ${info.map(([k, v]) => `<div><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`).join('')}
      <div class="wide"><span class="k">${esc(QUOTE_COMPANY.name)}</span><span class="v" style="font-weight:400;font-size:11.5px">${QUOTE_COMPANY.address.map(esc).join(' ')}</span></div>
    </div>
  </div>

<table>
  <colgroup><col style="width:24%"><col style="width:15%"><col style="width:15%"><col style="width:14%"><col style="width:11%"><col style="width:9%"><col style="width:12%"></colgroup>
  ${band('Diamond', 'Diamond')}
  ${head(['Shape, Color/Clarity', 'Carat Weight', 'No of Diamond', 'Price Per Carat', 'Total'])}
  ${diamondRows}
  <tr class="total"><td class="c">Total</td><td></td><td></td><td></td><td class="num">${amt(result.gross.diamond)}</td><td></td><td class="num">${amt(result.net.diamond)}</td></tr>

  ${band('Metal', 'Metal')}
  ${head(['Karat', 'Metal Weight', 'Metal Colour', 'Price Per Gram', 'Total'])}
  <tr><td class="c">${esc(q.metal.karat)}</td><td class="c">${fixed(q.metal.weight)}</td><td class="c">${esc(q.metal.color)}</td>
    <td class="c">${amt(num(q.metal.rate))}</td><td class="num b">${amt(result.gross.metal)}</td>${disc(result.gross.metal, q.discounts.metal, result.net.metal)}</tr>

  ${band('Gemstone', 'Gemstone')}
  ${head(['Shape, Gemstone', 'Gemstone Weight', 'Gemstone Color', 'Price Per Gram', 'Total'])}
  ${gemRows}

  ${band('Making Charges', 'Making Charges')}
  ${head(['', 'Metal Weight', '', 'Price Per Gram', 'Total'])}
  <tr><td></td><td class="c">${fixed(q.making.weight, 2)}</td><td></td><td class="c">${amt(num(q.making.rate))}</td>
    <td class="num b">${amt(result.gross.making)}</td>${disc(result.gross.making, q.discounts.making, result.net.making)}</tr>

  <tr class="sum"><td colspan="4" class="num">Total Amount Before GST</td><td class="num">${amt(result.before)}</td><td></td><td class="num">${amt(result.netBefore)}</td></tr>
  <tr class="sum"><td colspan="4" class="num">GST @ ${Math.round(APP_CONFIG.TAX.GST_RATE * 100)}%</td><td class="num">${amt(result.gst)}</td><td></td><td class="num">${amt(result.netGst)}</td></tr>
  <tr class="grand"><td colspan="4" class="num">Total Amount After GST</td><td class="num">&#8377; ${amt(result.total)}</td><td></td><td class="num pay">&#8377; ${amt(result.netTotal)}</td></tr>
  ${savings > 0 ? `<tr class="save"><td colspan="6" class="num">You save</td><td class="num">&#8377; ${amt(savings)}</td></tr>` : ''}
</table>

  <div class="notes"><span class="t">Note</span><br>${QUOTE_NOTES.map(esc).join('<br>')}</div>
  <div class="foot">
    <span class="thanks serif">Thank you for choosing Lucira Jewelry</span>
    <span>${esc(BRAND.website)}</span>
  </div>
</div>
<script>
  window.addEventListener('load', function () {
    var imgs = Array.prototype.slice.call(document.images);
    Promise.all(imgs.map(function (i) { return i.complete ? 0 : new Promise(function (r) { i.onload = i.onerror = r; }); }))
      .then(function () { setTimeout(function () { window.focus(); window.print(); }, 150); });
  });
</script>
</body></html>`;
}
