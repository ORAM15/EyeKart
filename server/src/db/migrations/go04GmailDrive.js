const { readFileSync } = require('node:fs');
const path = require('node:path');

const legacyPaymentColumnsSql = `
ALTER TABLE IF EXISTS payment_attempts ADD COLUMN IF NOT EXISTS payment_rail VARCHAR(64) NOT NULL DEFAULT 'Safaricom Daraja 2.0 (Demo Rail)';
ALTER TABLE IF EXISTS payment_attempts ADD COLUMN IF NOT EXISTS currency VARCHAR(8) NOT NULL DEFAULT 'KES';
ALTER TABLE IF EXISTS payment_attempts ADD COLUMN IF NOT EXISTS transaction_ref VARCHAR(64);
ALTER TABLE IF EXISTS payment_attempts ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
`;

const sql = [
  legacyPaymentColumnsSql,
  ...['googleOutbox', 'googleOAuth', 'googleMail', 'googleResources', 'googleEvents']
    .map(file => readFileSync(path.join(__dirname, '..', `${file}.sql`), 'utf8'))
].join('\n');

module.exports = {
  version: '014-go04-gmail-drive-launch',
  sql
};
