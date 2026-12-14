const { closePool } = require('../src/db/pool');
const { provisionStaffMfa } = require('../src/services/staffMfaService');

async function main() {
  const [email, option, ...rest] = process.argv.slice(2);
  if (!process.stdout.isTTY || !email || (option && option !== '--replace') || rest.length) {
    throw new Error('Run from a private interactive terminal: node server/scripts/provision-staff-mfa.js <staff-email> [--replace]');
  }
  const result = await provisionStaffMfa(email, { replace: option === '--replace' });
  console.log('Enrollment URI (private):');
  console.log(result.enrollmentUri);
  console.log('Single-use recovery codes (private):');
  for (const code of result.recoveryCodes) console.log(code);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(closePool);
