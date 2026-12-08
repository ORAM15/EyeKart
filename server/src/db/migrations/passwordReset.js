module.exports = {
  version: '012-password-reset',
  sql: `
    CREATE TABLE password_reset_tokens (
      user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token_hash CHAR(64) NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL
    );
  `
};
