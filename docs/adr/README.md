# Architecture Decision Records

Each record states one decision, why it was made and what it costs. Records are not edited after
they are accepted; a later record supersedes an earlier one.

| #                                                        | Decision                                                                      | Status                                                 |
| -------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------ |
| [0001](0001-modular-monolith.md)                         | Modular monolith with separable modules                                       | Accepted                                               |
| [0002](0002-prisma-and-repository-boundaries.md)         | Prisma on PostgreSQL, behind repository boundaries                            | Accepted                                               |
| [0003](0003-redirect-and-vendor-integration.md)          | Redirect & Vendor Integration module, and how ZAPX connects to PROJEXA        | Accepted                                               |
| [0004](0004-ai-gateway.md)                               | AI model gateway                                                              | Accepted                                               |
| [0005](0005-aws-deployment.md)                           | Containers locally, AWS (ECS/Fargate) in production                           | Superseded by 0042                                     |
| [0006](0006-engineering-governance.md)                   | Engineering governance and quality gates                                      | Accepted (CI and branch protection superseded by 0009) |
| [0007](0007-data-quality.md)                             | Data quality scoring with human review                                        | Accepted                                               |
| [0008](0008-capi-offline-app.md)                         | Offline CAPI app with server-side replay                                      | Accepted                                               |
| [0009](0009-local-quality-gates.md)                      | Quality gates run locally; GitHub Actions is optional                         | Accepted                                               |
| [0010](0010-project-access-and-api-keys.md)              | Project-level access and organization API keys                                | Accepted                                               |
| [0011](0011-outbound-webhooks.md)                        | Signed outbound webhooks                                                      | Accepted                                               |
| [0012](0012-row-level-security.md)                       | PostgreSQL row-level security on respondent data                              | Superseded by 0040                                     |
| [0013](0013-background-jobs-and-file-storage.md)         | Background jobs and file storage in PostgreSQL                                | Accepted (file storage extended by 0019)               |
| [0014](0014-sso-scim-and-plans.md)                       | Single sign-on, SCIM provisioning and plan limits                             | Accepted (SAML and billing added by 0019)              |
| [0015](0015-cati-call-lists.md)                          | CATI call lists on the existing interview engine                              | Accepted                                               |
| [0016](0016-analysis-and-reports.md)                     | Survey analysis and saved reports in the API                                  | Accepted (weighting added by 0021)                     |
| [0017](0017-rich-media-and-question-types.md)            | Rich media and advanced question types                                        | Accepted                                               |
| [0018](0018-fraud-detection-and-capi-capture.md)         | Fraud detection and face-to-face capture                                      | Accepted                                               |
| [0019](0019-production-readiness.md)                     | Production readiness: S3, SAML, billing, AWS and the PROJEXA check            | Accepted (AWS parts superseded by 0042)                |
| [0020](0020-edge-protection-scaling-backups.md)          | Edge protection, autoscaling and backups on AWS                               | Superseded by 0042 (AWS parts)                         |
| [0021](0021-weighting.md)                                | Rim weighting in analysis                                                     | Accepted                                               |
| [0022](0022-network-reputation.md)                       | Network reputation through a provider adapter                                 | Accepted                                               |
| [0023](0023-transcription.md)                            | Transcripts of interview recordings through a provider adapter                | Accepted                                               |
| [0024](0024-calling-rules.md)                            | CATI calling hours and the do-not-call list                                   | Accepted                                               |
| [0025](0025-dialer.md)                                   | Phone dialer and call recording through a provider adapter                    | Accepted                                               |
| [0026](0026-security-hardening.md)                       | Security hardening: SSRF guard, lockout, sign-out, headers, secret scan       | Accepted                                               |
| [0027](0027-quantum-design-system.md)                    | Quantum Design System and theme engine                                        | Accepted                                               |
| [0028](0028-neon-dashboard.md)                           | Neon AI theme, sidebar shell and data dashboard                               | Accepted                                               |
| [0029](0029-blueprint-core-engineering.md)               | Blueprint phase 1: core survey engineering                                    | Accepted                                               |
| [0030](0030-blueprint-multilingual-and-qa.md)            | Blueprint phase 2: multilingual tools, test cases, voice                      | Accepted                                               |
| [0031](0031-blueprint-fieldwork-and-security.md)         | Blueprint phase 3: fieldwork evidence, supervision, email                     | Accepted                                               |
| [0032](0032-blueprint-research-intelligence.md)          | Blueprint phase 4: research intelligence                                      | Accepted                                               |
| [0033](0033-blueprint-enterprise-scale.md)               | Blueprint phase 5: enterprise scale                                           | Accepted                                               |
| [0034](0034-webcam-eye-tracking.md)                      | Webcam eye tracking (experimental)                                            | Accepted                                               |
| [0035](0035-integrations-in-the-crm.md)                  | Integrations set up in the CRM: sealed keys, env fallback, no restart         | Accepted; env fallback removed by 0043                 |
| [0036](0036-super-admin.md)                              | Super admin: plans, features per surface (web/mobile), platform automation    | Accepted                                               |
| [0037](0037-mobile-app.md)                               | ZAPX mobile app: Expo, live super-admin feature gating                        | Accepted                                               |
| [0038](0038-rename-to-sampcode.md)                       | ZAPX renamed SampCode: user-facing name and artwork, identifiers kept         | Accepted                                               |
| [0039](0039-sampbidx-sampaudience-names.md)              | Bidzo renamed SampBidx and SAMPLEON renamed SampAudience in user text         | Accepted                                               |
| [0040](0040-mongodb.md)                                  | MongoDB in place of PostgreSQL                                                | Accepted                                               |
| [0041](0041-express.md)                                  | Plain Express replaces NestJS: route functions, one composition root          | Accepted                                               |
| [0042](0042-docker-compose-deployment.md)                | Production on Docker Compose with Caddy; Terraform and AWS removed            | Accepted (Caddy and settings replaced by 0045)         |
| [0043](0043-api-keys-in-the-database.md)                 | Every API key in the database; only database settings in the environment      | Accepted                                               |
| [0044](0044-smtp-email-zoho.md)                          | Email over SMTP (nodemailer, Zoho Mail by default), set up in the database    | Accepted                                               |
| [0045](0045-samp-code-gateway.md)                        | samp-code gateway, no published ports, settings per service                   | Accepted                                               |
| [0046](0046-permanent-survey-links.md)                   | Permanent survey links, custom URL endings and open-link access settings      | Accepted                                               |
| [0047](0047-survey-builder-v2.md)                        | Survey builder v2: design library, templates, design import, survey files     | Accepted                                               |
| [0048](0048-matching-test-and-live-links.md)             | Matching test and live links, respondent id variable name per vendor          | Accepted                                               |
| [0049](0049-draft-test-link-and-live-lock.md)            | Test link before publishing, live question lock, quick project status         | Accepted                                               |
| [0050](0050-companies-rdg-analysis-default.md)           | Companies list, RDG random data, Analysis default view, folded settings       | Accepted                                               |
| [0051](0051-translation-workspace.md)                    | Translation workspace with Google Translate; Settings sub-sections            | Accepted                                               |
| [0052](0052-bank-star-page-intro-page-breaks-spss.md)    | Question bank star, page title section, page breaks, SPSS and 3-sheet Excel   | Accepted                                               |
| [0053](0053-company-types-survey-title-footer.md)        | One company list (client, vendor or both), client survey title and footer     | Accepted                                               |
| [0054](0054-one-pane-surveys-projects.md)                | One pane for surveys and projects, Live/Hold from the list, Customize columns | Accepted                                               |
| [0055](0055-surveys-by-client.md)                        | Surveys filed by client, not by project folder; client filter; page numbers   | Accepted                                               |
| [0056](0056-surveys-without-folders.md)                  | Surveys without folders (vendors tab per survey); title and footer per survey | Accepted                                               |
| [0057](0057-permissions-and-reportal.md)                 | Permission checkboxes for users; a reportal link per survey                   | Accepted                                               |
| [0058](0058-survey-welcome-page.md)                      | Survey welcome page with instructions and a Start button                      | Accepted                                               |
| [0059](0059-phone-app-call-recording.md)                 | Phone app surveys and call recording through the dialer                       | Accepted                                               |
| [0060](0060-interactive-end-pages.md)                    | Interactive end pages with a Sampledge fallback redirect                      | Accepted                                               |
| [0061](0061-multi-country-surveys.md)                    | Multi-country surveys: common or per-country links, vendors per country       | Accepted                                               |
| [0062](0062-skip-logic-and-logic-panel.md)               | Skip logic as display conditions, one Logic & validation panel per question   | Accepted                                               |
| [0063](0063-multiple-answer-grid.md)                     | Multiple answer grid (several answers per row)                                | Accepted                                               |
| [0064](0064-country-required-to-launch.md)               | A survey launches only with at least one country                              | Accepted                                               |
| [0065](0065-survey-footer-html.md)                       | Survey footer: plain text or safe HTML with links                             | Accepted                                               |
| [0066](0066-terminate-from-skip-logic.md)                | Terminate from a question's skip logic                                        | Accepted                                               |
| [0067](0067-vendor-status-and-links.md)                  | Vendor status (Active, Hold, Closed) and vendor link placeholder              | Accepted                                               |
| [0068](0068-survey-background-picture-and-fonts.md)      | Survey background picture options (fit, wash, logo) and a font list           | Accepted                                               |
| [0069](0069-complete-vendor-registration.md)             | Only vendors with complete details can be added to a survey                   | Accepted                                               |
| [0070](0070-survey-invoicing.md)                         | Survey invoicing: Invoicing status after Closed and an invoice per survey     | Accepted                                               |
| [0071](0071-share-and-vendors-after-publish.md)          | Share & manage and Vendors & redirects open after the first publish           | Accepted                                               |
| [0072](0072-per-option-permissions-and-access-period.md) | Per-option permissions (Access, Edit, Delete) and access periods              | Accepted                                               |
| [0073](0073-combined-reports-section.md)                 | Reports section: combined reports across all surveys                          | Accepted                                               |
| [0074](0074-email-smtp-settings-and-notifications.md)    | Email (SMTP) settings and notification emails per organization                | Accepted                                               |
| [0075](0075-security-checks.md)                          | Security checks at entry with organization, vendor and survey levels          | Accepted                                               |
| [0076](0076-role-change-password-confirmation.md)        | Role changes confirmed with the admin's own password                          | Accepted                                               |
| [0077](0077-plan-and-billing-section.md)                 | Plan & billing section: plan comparison, plan changes and invoices            | Accepted                                               |
| [0078](0078-archived-survey-restore-password.md)         | Archived surveys restored or deleted by an admin with their own password      | Accepted                                               |
| [0079](0079-support-assistance.md)                       | Support Assistance: FAQ, chat with the support team and support tickets       | Accepted                                               |
| [0080](0080-viewer-survey-status-dashboard.md)           | Viewers only see a live survey status dashboard                               | Accepted                                               |
| [0081](0081-change-question-type.md)                     | Change a question's type after it was created                                 | Accepted                                               |
| [0086](0086-vendor-cards-and-offers.md)                  | Vendor cards and per-vendor offers (CPI, completes, LOI, IR per country)      | Accepted                                               |

Template: copy an existing record; sections are Context, Decision, Consequences.
