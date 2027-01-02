# ADR 0109: Switches for the whole application

Status: accepted, 2027-01-02

## Context

The Master Samp Console can close an application, put it under maintenance, stop sign-in or sign-up, keep clients or their
administrators out, silence notices, and close one feature for everybody. SampCode could do this for one client at a time only, and
sign-up was a setting of the server (`ALLOW_SIGNUP`).

## Decision

- One row, `PlatformControls`, holds only what somebody switched. Without it everything is as the server was set up, so nothing
  changes until a switch is used. `ALLOW_SIGNUP` is where sign-up starts; a saved switch wins over it.
- The switches stand above plans, clients and members and are **never written into them**. A feature comes back exactly as it was.
- Every process keeps a copy in memory and reads the row again every 3 seconds, as for integrations. Checks cost nothing, and a
  change reaches every process well within the 10 seconds of the contract. A process that cannot read the row at its start does not
  start: it could open what was closed on purpose.
- "Signed out" needs no write to members either: a session that began before the switch last changed is over.
- `application` is checked before every route. Only `/api/health`, `/api/master/v1` and `/api/console` stay open. Workers stop
  between two items, so nothing waiting is lost.
- The organization that runs SampCode, and super admins, are no clients: `client-access` and `admin-access` do not apply to them.
- There is no `super-admin-access`, because a client of SampCode has no such level.
- Each change is in the audit log with the name and the reason, in the same transaction.

## Consequences

- During maintenance, surveys stay open for respondents and jobs go on. Only `application` closes them.
- Notices that would have been made while notifications are off are not made later. Those already waiting go out afterwards.
- Invitations that a client sends to its respondents are the client's work, not notices. The feature "Distribution" stops them.
- A phone or browser app that saves interviews offline keeps them and sends them when SampCode is open again.
- If the Master Console cannot be reached, `set-switch` on the server does the same.
