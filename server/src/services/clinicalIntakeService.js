const config = require('../config/env');
const { isPrescriptionRequired } = require('./opticalConfigService');

function clinicalIntakeStatus() {
  const enabled = config.isDemo || config.clinical.liveIntakeEnabled;
  return { enabled, uploadsEnabled: enabled && config.integrations.storage.provider !== 'DISABLED' };
}

function requireClinicalIntake() {
  if (!clinicalIntakeStatus().enabled) {
    throw Object.assign(new Error('Prescription intake is currently unavailable.'), {
      statusCode: 503, code: 'CLINICAL_INTAKE_DISABLED'
    });
  }
}

async function requireClinicalUpload() {
  requireClinicalIntake();
  if (!clinicalIntakeStatus().uploadsEnabled) {
    throw Object.assign(new Error('Prescription uploads are currently unavailable.'), {
      statusCode: 503, code: 'STORAGE_PROVIDER_DISABLED'
    });
  }
}

function permittedLensConfig(lensConfig) {
  if (!lensConfig || Array.isArray(lensConfig) || typeof lensConfig !== 'object' || clinicalIntakeStatus().enabled) {
    return lensConfig;
  }
  const { lensType, index, coatings, prescriptionMode, prescription_mode } = lensConfig;
  const mode = String(prescriptionMode || prescription_mode || '').toLowerCase();
  if ((mode && mode !== 'plano' && mode !== 'no_rx') || isPrescriptionRequired(lensConfig)
    || lensConfig.prescriptionId || lensConfig.linkedRxId) {
    requireClinicalIntake();
  }
  // Persist only optical shopping options when clinical intake is off.
  // Older browser carts can send a cached prescription alongside plano items.
  return { lensType, index, coatings, prescriptionMode: mode || undefined };
}

module.exports = { clinicalIntakeStatus, requireClinicalIntake, requireClinicalUpload, permittedLensConfig };
