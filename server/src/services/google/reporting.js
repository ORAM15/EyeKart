'use strict';
const { transport } = require('./resourceStore');

// A separate sandbox GA4 property, aggregate read only. No user dimensions.
async function perform({client, job, token, fetchImpl = fetch}) {
  const id = process.env.GOOGLE_SANDBOX_GA4_PROPERTY;
  if (!token || job.kind !== 'report' || process.env.GOOGLE_MODE !== 'sandbox' ||
      process.env.NODE_ENV === 'production' || !/^[1-9]\d{0,15}$/.test(id)) {
    throw Object.assign(new Error('Sandbox property required'), {status:422});
  }
  const result = await transport(token,fetchImpl)(
    'https://analyticsdata.googleapis.com/v1beta/properties/' + id + ':runReport', 'POST', {
      dateRanges:[{startDate:'7daysAgo',endDate:'yesterday'}],
      metrics:[{name:'sessions'},{name:'ecommercePurchases'}]
    });
  const counts = result.rows?.[0]?.metricValues?.map(m=>m.value);
  if (counts?.length !== 2 || counts.some(v=>!/^\d{1,15}$/.test(v))) {
    throw Object.assign(new Error('Aggregate unavailable'),{status:422});
  }
  await client.query('INSERT INTO google_reports(sessions,purchases) VALUES($1,$2)',counts);
  return {id:'properties/' + id};
}

async function overview(client) {
  const rows = async q => (await client.query(q)).rows;
  return {
    periods: await rows(`SELECT period, count(o.id)::int AS orders,
      COALESCE(sum(o.total) FILTER(WHERE EXISTS(SELECT 1 FROM google_payment_projection p
      WHERE p.order_id=o.id AND p.status='SUCCESS')),0) AS verified_kes
      FROM unnest(ARRAY['day','week','month']) period LEFT JOIN orders o ON
      o.created_at >= date_trunc(period, now(), 'Africa/Nairobi') GROUP BY period`),
    feedback: (await rows(`SELECT count(*)::int AS ratings,round(avg(rating),1) AS average
      FROM google_feedback WHERE submitted_at > now()-interval '90 days'`))[0],
    stock: (await rows(`SELECT count(*)::int AS active,count(*) FILTER(WHERE stock-reserved_stock<=3)::int AS low
      FROM products WHERE is_active`))[0],
    traffic: (await rows('SELECT * FROM google_reports ORDER BY recorded_at DESC LIMIT 1'))[0] || null,
    items: await rows(`SELECT i.sku,sum(i.qty) units FROM order_items i JOIN orders o ON o.id=i.order_id
      WHERE o.status<>'CANCELLED' GROUP BY i.sku ORDER BY units DESC,i.sku LIMIT 10`)
  };
}
module.exports = {perform, overview};
