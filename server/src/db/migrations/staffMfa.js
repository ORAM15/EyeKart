module.exports = {
  version: '009-staff-mfa',
  sql: `
    ALTER TABLE sessions ADD COLUMN staff_mfa_verified BOOLEAN NOT NULL DEFAULT FALSE;

    CREATE TABLE staff_mfa_credentials (
      user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      encrypted_secret TEXT NOT NULL,
      last_totp_step BIGINT,
      failed_attempts SMALLINT NOT NULL DEFAULT 0,
      retry_after TIMESTAMPTZ,
      enrolled_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE staff_mfa_recovery_codes (
      user_id UUID NOT NULL REFERENCES staff_mfa_credentials(user_id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      PRIMARY KEY (user_id, code_hash)
    );
  `
};
