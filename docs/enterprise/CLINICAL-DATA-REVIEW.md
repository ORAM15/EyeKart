# Clinical data review for an owner-approved pilot

This working record covers the EyeKart demonstration and the decisions required before real clinical processing. The owner demo uses fictional accounts and practitioners, synthetic attachments and reports, and simulated payment and delivery records.

| Data | Current use | Destination and access |
|---|---|---|
| Accounts and contact details | Sign-in, appointment contact and commerce | PostgreSQL. Customers see their own account. Staff access requires an assigned role. Authentication uses an HTTP-only cookie. Demo password reset delivers a short-lived code to the operator’s private local mailbox. |
| Orders and fulfillment | Quotes, allocation, simulated payment and delivery tracking | PostgreSQL. Customer history is account-scoped. Staff access uses operations roles. The demo makes no external payment or courier calls. |
| Appointment details and practitioner notes | Book and manage synthetic appointments | PostgreSQL. Account history is customer-scoped. Clinical reports use practitioner assignment and version history. |
| Prescription values and attachments | Demonstrate intake and clinical review | PostgreSQL stores structured values and document references. The demo writes attachments to local storage through authenticated routes. Access is checked before serving a private file. Real clinical storage requires its own verified provider and approval. |
| VTO image and camera stream | Frame preview and an optional local snapshot | Browser and user-initiated download. Camera acquisition starts only after the user selects Start. Hardware validation and review of browser network behavior on representative devices are separate steps. |
| Audit and operational logs | Trace access changes, faults and privileged mutations | PostgreSQL audit events and application logs. Keep credentials, attachment content and clinical values out of monitoring exports. Use correlation IDs for investigation. |

## Decisions for owner, clinician and privacy reviewer

- Identify the responsible operator for each access role, the incident contact, and the approval path for enabling clinical intake. Confirm which staff need structured prescription data at each stage.
- Confirm the actual hosting and storage regions, processor agreements and any relevant cross-border safeguards. Obtain Kenyan privacy and clinical advice on the applicable notice, legal basis, registration, DPIA and breach obligations.
- Approve retention for appointments, prescriptions, attachments, audit events and backups. Include review of orphan attachments, deletion requests, backup expiry and legal holds. Rehearse subject access and deletion with synthetic data before adopting a process for real records.
- Exercise an incident drill on the isolated demo. Disable clinical intake, contain affected sessions or provider keys, retain relevant audit records and coordinate notices through the approved operator. Record the decision and evidence before restoring access.

See [API contracts](CONTRACTS.md) for the current integration boundaries and [engineering ledger](STATUS.md) for testing and open release dependencies.
