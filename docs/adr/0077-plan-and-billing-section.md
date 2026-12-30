# 0077. Plan & billing section with plan comparison, plan changes and invoices

Date: 2026-12-30

## Context

Kunal (2026-12-30): remove "Plan: …" and "Billing" from Settings › Organization and give the plan its own
section: the current plan, the other plans to compare, how much of each limit is used so far (surveys, clicks
and the like), upgrade or downgrade as needed, and one row with the invoices of the current plan that the
administrator downloads.

Plans and their limits are in the super admin's plan catalog (`SubscriptionPlan`). Online payment is Stripe
(Milestone 13) and is optional: many installations have billing off and the super admin sets plans.

## Decision

- New page **Settings › Plan & billing** (`/settings/plan`, administrators, feature `settings`). The Plan and
  Billing panels are gone from Settings › Organization; My account and the profile menu's "Manage plan" link
  here (was `/settings#billing`).
- `GET /api/billing/overview`: the current plan, every active plan (plus the current one if no longer offered)
  in catalog order with limits, display price, direction (upgrade / downgrade) and how a change happens
  (`changeBy`), usage (members, interviewers, live surveys, completes this month, clicks this month, surveys,
  projects) and the billing state. No Stripe keys or price IDs are in the answer.
- `POST /api/billing/change {plan}`:
  - usage over the target plan's members, interviewers or live surveys → 409 `PLAN_USAGE_OVER` with the
    reasons (the button is disabled with the same text); completes this month and SSO/SCIM only warn;
  - billing on, plan has a Stripe price, no paid subscription → Stripe Checkout;
  - billing on, paying → the subscription item's price is changed in Stripe with prorations, then synced;
  - billing on, paying, target is the fallback plan (free) → the Stripe portal, to cancel;
  - anything else → a request stored on `Tenant.planChangeRequest` (audit `billing.plan_change_requested`),
    shown to the super admin on the Organizations list and cleared when the super admin sets the plan.
    `DELETE /api/billing/change` withdraws it.
- `GET /api/billing/invoices`: Stripe invoices of the organization's customer and current subscription
  (drafts and other customers' invoices dropped), each with Stripe's own https PDF link. Billing off or nothing
  bought yet → an empty list and an explanation on the page.
- Clicks = non-test respondents who entered a survey this month (as in Reports › Clicks); no plan limits them.

## Consequences

- Invoices exist only for online (Stripe) billing; offline plans have no invoice in SampCode.
- Plan prices on the page are the super admin's display prices; Stripe shows the real price before paying.
