'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
Object.assign(process.env, { NODE_ENV:'test', EYEKART_MODE:'live', PRELAUNCH:'true',
  PRELAUNCH_BROWSE:'true', GOOGLE_MODE:'disabled', STORAGE_PROVIDER:'DISABLED',
  MPESA_ENVIRONMENT:'DISABLED', LIVE_CLINICAL_INTAKE_ENABLED:'false' });
const {buildApp} = require('../src/app');
const panel = name => '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_' + name + '/code.html';

test('browse-only release serves public panels and media independent of sessions', async t => {
  const app = buildApp({logger:false});
  t.after(() => app.close());
  for (const url of ['/', '/index.html', panel('grand_optical_homepage'), panel('optical_catalog_faceted_filters'),
    panel('live_camera_virtual_try_on_vto_studio'), panel('3d_product_detail_studio'),
    panel('catalog_collection_live_try_on_studio_active_mode'), panel('optical_catalog_quick_view_dimension_blueprint'),
    panel('split_screen_comparison_vto_frame_a_vs_frame_b'), panel('mobile_split_screen_vto_comparison'),
    panel('optical_comparison_matrix_multi_sku_technical_spec_studio')]) {
    const res = await app.inject({url,headers:{cookie:'eyekart_session=outdated'}});
    assert.equal(res.statusCode,200,url);
    assert.match(res.headers['x-robots-tag'],/noindex/);
    assert.match(res.body, /<html data-spexlens-browse/);
    assert.match(res.body, /public-browse.js/);
    assert.equal(res.body.split('id="spexlens-preview"').length, 2, url);
    assert.match(res.body,/Sample prices · Online orders closed/);
    assert.doesNotMatch(res.body,/Certified MOH|Free Nairobi Express Delivery|Pay via M-PESA &amp; All Major Cards/);
    assert.doesNotMatch(res.body,/id="clinic-booking-form"|Opening online soon|Book Exam with Dr. Maina|White-Glove Lifetime Service/);
  }
  const home = await app.inject('/');
  assert.match(home.body,/data-aurora-skip/);
  assert.ok(home.body.includes(`data-path="catalog" href="${panel('optical_catalog_faceted_filters')}"`));
  assert.ok(home.body.includes(`data-path="virtual-try-on" href="${panel('live_camera_virtual_try_on_vto_studio')}"`));
  for (const url of ['/assets/js/spexlens-aurora/aurora-controller.js','/assets/js/spexlens-aurora/aurora-ui.js',
    '/assets/js/catalog-data.js','/assets/js/public-browse.js','/assets/css/spexlens-aurora.css']) {
    assert.equal((await app.inject(url)).statusCode,200,url);
  }
  for (const film of ['01-daylight-loop','02-optical-transition','03-aurora-loop']) {
    const r = await app.inject({url:'/assets/aurora/web/'+film+'.mp4', headers:{range:'bytes=0-127'}});
    assert.equal(r.statusCode,206);
    assert.equal(r.rawPayload.length,128);
  }
  assert.match((await app.inject('/sw.js')).body,/caches.delete/);
  assert.equal((await app.inject('/api/analytics/eligible')).json().enabled,false);
});

test('browsing does not unblock checkout, authentication surfaces or sensitive panels', async t => {
  const app = buildApp({logger:false});
  t.after(() => app.close());
  for (const url of ['/api/orders','/api/appointments','/api/cart','/api/prescriptions','/api/admin/overview','/api/analytics/frame']) {
    assert.equal((await app.inject(url)).statusCode,403,url);
  }
  for (const url of ['/api/orders','/api/checkout/quote','/api/payments/demo/initiate','/api/appointments','/api/auth/register','/api/prescriptions','/api/storage/upload-intent']) {
    assert.equal((await app.inject({method:'POST',url,payload:{}})).json().code,'PRELAUNCH',url);
  }
  for(const name of ['desktop_m_pesa_express_checkout','customer_account_orders_prescriptions_management',
    'clinical_examination_report_precision_diopter_summary','clinic_appointment_28_point_eye_exam_booking','precision_lens_configurator']) {
    assert.equal((await app.inject(panel(name))).statusCode,302,name);
  }
  assert.equal((await app.inject('/assets/js/server-checkout.js')).statusCode,404);
  assert.equal((await app.inject('/assets/js/catalog-admin.js')).statusCode,404);
  assert.match((await app.inject('/admin')).headers['content-security-policy'],/frame-ancestors 'none'/);
});
