// Pay terms for roles taken through Spring, and how they split when a supervisor is hired.
// A supervised Spring hire keeps half of what the role offered; the supervisor gets the
// other half as a flat fee, plus any supervision fee the project lead adds on top.

const round = (n) => Math.round(n * 100) / 100;

function termsText(pct, pay) {
  return [pct ? `${round(pct)}% share` : '', pay].filter(Boolean).join(' + ');
}

// "₦80,000 per episode" → "₦40,000 per episode". Text we can't read becomes "half of …".
function halfPay(pay) {
  if (!pay) return '';
  const m = String(pay).match(/^(\D*?)(\d[\d,]*(?:\.\d+)?)([\s\S]*)$/);
  if (!m) return `half of ${pay}`;
  const n = Number(m[2].replace(/,/g, '')) / 2;
  return `${m[1]}${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}${m[3]}`;
}

function split({ pct = 0, pay = '' }, { extra_pct = 0, extra_pay = '' } = {}) {
  const half = { pct: round(pct / 2), pay: halfPay(pay) };
  const flat = termsText(half.pct, half.pay);
  const fee = termsText(extra_pct, extra_pay);
  return {
    student: termsText(half.pct, half.pay) || 'Nothing',
    supervisor: [flat ? `${flat} (half the role)` : '', fee ? `${fee} supervision fee` : ''].filter(Boolean).join(' + ') || 'Nothing',
    flat,
    fee,
  };
}

module.exports = { termsText, halfPay, split };
