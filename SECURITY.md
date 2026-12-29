# Security policy

## Supported scope

Security review is focused on the current `main` branch and specifically approved deployed releases. Historical snapshots, experimental branches and demonstration fixtures are not a supported production release line. No guaranteed response SLA or bug bounty is offered.

## Report a vulnerability privately

Use [GitHub Security Advisories](https://github.com/ORAM15/EyeKart/security/advisories) and the **Report a vulnerability** option if private vulnerability reporting is available. Do not create a public issue, pull request, comment or social post containing vulnerability details.

If private reporting is not available, contact the project's published business inbox, `spexlens1@gmail.com`, with the subject **Private security reporting channel requested**. Include only a high-level description and how to contact you; ask the maintainer to confirm a suitable confidential channel before sharing any technical details. Do not send credentials, customer records, patient data, exploitable payloads or raw logs by ordinary email. This fallback is a request for a private channel, not an assertion that the inbox has a security SLA.

After establishing a confidential channel, provide the affected version/commit, impact, minimal reproduction using synthetic data, and any suggested fix. Redact secrets and personal information. The maintainer will triage and coordinate remediation/disclosure as capacity permits.

## Safe research

Use a local clone, synthetic fixtures and an isolated test database. Do not conduct intrusive testing, attempt to access other users' accounts, capture sensitive data, disrupt the live service, or test real payment or clinical systems without explicit written authorization. Do not attempt to bypass commercial or prelaunch gates.

If you accidentally encounter sensitive information, stop, avoid downloading or sharing additional data, and report the issue privately. Keep evidence minimal. Public issue threads are for non-sensitive defects only.

## Maintainer responsibilities

Review reports privately; verify on isolated fixtures; coordinate remediation, provider credential rotation where appropriate, and disclosure with affected parties. Obtain authorization before production changes. A security policy is not proof of a completed security audit or independent certification.
