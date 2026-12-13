# GO 04 · Cost controls and capacity

The target is **KES 0 additional recurring spend**. No billing change, storage purchase, Workspace enrollment or paid API tier is authorized. The dedicated account and its effective quotas have not been inspected. The reference values below are planning assumptions from the recovered foundation, **not a current project quota verification**. Check each linked policy and [project quotas](https://console.cloud.google.com/iam-admin/quotas) with the selected business project before activation. Record the project, tier, date, units, per-user limits and remaining storage privately. Use the lower actual limit and stop if a service requires billing.

| Service and official policy | Operating constraint |
|---|---|
| [Personal Gmail](https://support.google.com/mail/answer/22839) and [API units](https://developers.google.com/workspace/gmail/api/reference/quota) | The historical personal-account threshold is about 500 messages per day. Recipient, abuse and API limits are separate. The application reserves 20 sandbox submissions per rolling 24 hours by default, configurable from 1 to 100. Use 1 for validation. Other senders consume the same account allowance. |
| [Storage](https://support.google.com/googleone/answer/9004014) and [Drive API](https://developers.google.com/workspace/drive/api/guides/limits) | A standard consumer account typically shares 15 GB across Gmail, Photos and Drive. Use the actual Drive quota reading. Review at 80% and pause new document generation at 90% as manual operating thresholds. Emptying trash requires approval. |
| [Sheets](https://developers.google.com/workspace/sheets/api/limits) | Historical separate per-minute read and write limits of 300 per project and 60 per user per project. Batch tab creation and key lookups. A row sync can make multiple API requests. |
| [Docs](https://developers.google.com/workspace/docs/api/limits) | Historical project limits of 3,000 reads and 600 writes per minute. Check per-user limits before generating documents at volume. |
| [Calendar](https://developers.google.com/workspace/calendar/api/guides/quota) | Check project, user and operational write limits. Avoid simultaneous updates to the same calendar. |
| [Forms](https://developers.google.com/workspace/forms/api/limits) | Check response-list, read and write limits separately. Manual imports page through the last 90 days. Repeated imports still consume quota. |
| [Analytics Data](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas) and [Measurement Protocol](https://developers.google.com/analytics/devguides/collection/protocol/ga4/quotas) | Standard property token, concurrency and server-error quotas depend on request complexity. Use narrow date ranges and aggregate results. No Analytics 360, BigQuery export or paid connector. |
| [OAuth](https://developers.google.com/identity/protocols/oauth2/policies) | Check test-user limits, publishing and scope review requirements. Stop for approval if verification would require a paid security assessment. |

## Free infrastructure behavior

The worker runs with the API process. With one worker polling every 15 seconds, the theoretical ceiling is four scheduled jobs per minute before network time, retries and sleep. A job may issue many calls. Multiple instances and manual runs increase request volume. PostgreSQL jobs survive process sleep. On wake inspect oldest pending work, expired leases, failures and storage first. No continuous scheduling guarantee.

On rate limits pause backfills, respect provider cooldowns and inspect the Hub before resuming. Backoff cannot solve account storage exhaustion. Suspend writes, review retention and remove only approved redundant data. Never purchase additional capacity automatically. Reconcile ambiguous submissions before retrying. Monitor PostgreSQL growth from pending and confirmed jobs even with exports disabled.

## Future Workspace migration, only after separate approval

1. Establish the business case, subscription and Shared Drive eligibility. Confirm domain ownership, legal terms, staff roles and retention with the owner. Defer domain, MX, SPF, DKIM and DMARC changes to a separate approved cutover.
2. Create managed staff identities with MFA and least-privilege groups. Retain the consumer account during transition. Inventory files, ownership, calendar IDs, sender, OAuth clients, app markers and dependencies. Cross-organization transfers may require approved copies with new IDs.
3. In an isolated environment adapt the current dedicated-account check and private-file ownership validation to a reviewed organization and Shared Drive boundary. Implement drive-aware discovery and permissions. Do not bypass the existing controls, assume domain-wide delegation or reuse consumer tokens.
4. Freeze exports, reconcile pending mail and jobs, back up mappings and create a source-to-target ID crosswalk. Reauthorize, migrate approved records and verify counts, links, sharing, quota and synthetic workflows before switching one writer. Keep the old resources read-only for an agreed rollback period. Revoke obsolete grants after acceptance. Never replay historical Gmail deliveries.
