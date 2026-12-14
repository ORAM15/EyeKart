/**
 * EyeKart Phase 4 Payment Services Registry
 * Provides unified interface and provider factory for EyeKart payment rails.
 */
const {
  PaymentProvider,
  PAYMENT_STATES,
  LEGAL_PAYMENT_TRANSITIONS,
  PROVIDER_ENVIRONMENTS,
  isValidPaymentTransition
} = require('./PaymentProvider');

const config = require('../../config/env');
const DemoPaymentProvider = require('./DemoPaymentProvider');
const MpesaDarajaProvider = require('./MpesaDarajaProvider');
const DarajaClient = require('./DarajaClient');

const demoInstance = new DemoPaymentProvider();
const darajaInstance = new MpesaDarajaProvider();

/**
 * Get payment provider instance based on name or active environment
 * @param {string} [name] - 'MPESA_DARAJA', 'MPESA', or 'DEMO'
 * @returns {PaymentProvider}
 */
function getPaymentProvider(name = null) {
  const requested = String(name || '').trim().toUpperCase();
  if (config.isDemo && ['', 'DEMO'].includes(requested)) return demoInstance;
  if (config.integrations.mpesa.environment !== 'DISABLED'
    && ['', 'MPESA_DARAJA', 'MPESA', 'DARAJA'].includes(requested)) return darajaInstance;

  const error = new Error('Requested payment provider is unavailable in this environment.');
  error.statusCode = 403;
  error.code = 'PAYMENT_PROVIDER_DISABLED';
  throw error;
}

module.exports = {
  getPaymentProvider,
  PaymentProvider,
  PAYMENT_STATES,
  LEGAL_PAYMENT_TRANSITIONS,
  PROVIDER_ENVIRONMENTS,
  isValidPaymentTransition,
  DemoPaymentProvider,
  MpesaDarajaProvider,
  DarajaClient,
  demoInstance,
  darajaInstance
};
