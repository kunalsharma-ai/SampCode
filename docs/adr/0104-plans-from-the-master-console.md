# ADR 0104: Plans and prices from one place, and never a price Stripe does not charge

Status: accepted, 2027-01-02

## Context

Plans, features and prices of every application are managed in the Master Samp Console and show on the Sampledge website and on
SampCode's own website. SampCode already keeps its plans in `SubscriptionPlan`. Its price was for display only: what a client paid was
a Stripe price typed separately under Integrations, and nothing made the two agree.

## Decision

- SampCode keeps and enforces its plans, as before. `PlanOfferService` gives them to the Master Console and saves its changes through
  the same service as the Super admin page, so the audit log and the immediate effect are the same.
- The public page reads `GET /api/public/plan-catalogue`, made with the function `publicPlans` that all Sampledge websites use.
  `GET /api/public/plans` stays as it was for anyone else who reads it.
- **With Stripe on, a price is shown only when Stripe charges it.** Saving a new price first makes it in Stripe; when Stripe refuses,
  nothing is saved. The amount of a price typed under Integrations is read from Stripe. Without one, the plan says "Contact sales".
- A Stripe price never changes, so a new amount is a new price. Clients keep the price they subscribed to. A plan remembers all its
  prices (`stripePrices`), so a client on an earlier one stays on the plan.
- One price for each plan, for a month or a year, as SampCode's billing works.
- A plan can be hidden (`public`), have selling points, be recommended, and show a text instead of a price.
- Nothing is made in Stripe for a preview, or for plans whose price nobody saved while Stripe was on.

## Consequences

- New fields only, on `SubscriptionPlan` and `Tenant.billingPriceId`. Plans saved before read as public, without points.
- After Stripe is switched on, a plan has no visible price until its price is saved once. The plans page says so and has a button.
- The "Plan prices" field of the Stripe integration is optional now. A price ID typed there later wins over the one SampCode made.
- Currencies that Stripe does not count in hundredths, such as JPY, can only be used with Stripe off.
