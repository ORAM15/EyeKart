# GO 04 — Cost Assessment (must be zero recurring)

**Verdict: KSh 0 additional recurring cost.** Every service in GO 04 runs on Google's free
tiers with no billing account attached. The figures below were checked against Google's
published documentation on 2026-12-10 (see sources). Quotas change — re-check in the
Cloud Console under **APIs & Services → Quotas** for the real project before launch.

## Per-service cost

| Service | Cost | Free limit that matters for EyeKart | What happens at the limit |
|---|---|---|---|
| Google Cloud project | Free, no billing account | — | Nothing to pay; no billing account exists to charge |
| Google Identity Services (Sign-In) | Free | No per-sign-in charge | — |
| Gmail API | Free (Standard Tier) | Personal Gmail account: **500 messages/day**; API quota 6,000 units/min/user, `messages.send` = 100 units; Standard Tier never produces a Cloud bill | Sends are refused with 429 / daily-limit errors; outbox retries later. **Never enrol in the Scaled Tier** (from 1 Apr 2027, Scaled Tier bills per request above allowances) |
| Google Drive API | Free | **15 GB storage** shared across Gmail + Drive + Photos for the free account; API free | Uploads stop at 15 GB; admin must archive/delete, or the owner buys storage separately (not in GO 04) |
| Google Sheets API | Free | 300 read + 300 write req/min/project; 60/min/user; no daily cap | 429s; our batching (≤500 rows/request) keeps a catalog sync to a handful of calls |
| Google Calendar API | Free | 10,000 req/min/project; 600/min/user; 1,000,000 req/day threshold | 429s; appointment volume is far below this |
| Google Docs API | Free | 3,000 reads / 600 writes per min/project (per published docs) | 429s; generation is occasional and admin-triggered |
| Google Analytics 4 (standard) | Free | Standard GA4 property, no charge | — |
| Google Search Console API | Free | No charge | — (and inactive until GO 08 anyway) |

## What could cost money later (explicitly NOT in GO 04)

- **Google Workspace** (per-user monthly subscription) — only if the owner later wants a
  Workspace organization; GO 04 does not create or need one.
- **Scaled Tier** enrolment — must never be done without a separate cost decision; Standard
  Tier is free and sufficient for EyeKart's volumes.
- **Google Drive storage beyond 15 GB** — only if business documents outgrow the free
  allowance; archiving is the free answer first.
- **OAuth app verification security assessment** — only if Google ever requires it for
  restricted-scope data storage; GO 04 only *sends* mail (sensitive scope `gmail.send`),
  and verification itself is free.

## Sources (checked 2026-12-10)

- Gmail API quotas: https://developers.google.com/workspace/gmail/api/guides/quotas
  (1,200,000 units/min/project; 6,000/min/user; 80,000,000 units/day billing threshold;
  Standard Tier never incurs charges; Scaled Tier billing from 1 Apr 2027).
- Gmail sending limits: personal Gmail 500 messages/day; Workspace 2,000/user/day.
- Sheets/Drive/Calendar/Docs API limits: Google's published per-minute quotas
  (Sheets 300 read + 300 write/min/project; Drive 1,000,000 units/min/project;
  Calendar 10,000 req/min/project); Drive/Sheets/Docs API use "available at no
  additional cost"; Drive free storage 15 GB.
