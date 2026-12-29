'use strict';

// Compatibility adapter for the original GO 04 providers. GO 05 owns identity.
const { customerFacing, legal, brandAssets } = require('./businessAuthority');
const BRAND = Object.freeze({
  publicName: customerFacing.tradingName,
  legalName: legal.legalEntityName,
  businessEmail: customerFacing.contactEmail,
  futureDomain: customerFacing.domain,
  timezone: 'Africa/Nairobi',
  location: customerFacing.businessLocation,
  market: legal.jurisdiction,
  assets: brandAssets
});
const senderIdentity = () => ({ name: BRAND.publicName, email: BRAND.businessEmail });
module.exports = { BRAND, senderIdentity };
