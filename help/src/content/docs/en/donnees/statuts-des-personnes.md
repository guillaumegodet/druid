---
title: "Statuses of people"
description: "The three pieces of information that replace Internal / External: presence in the unit, employer and LDAP account — how Druid calculates them, and what the confirmation of a membership says."
sidebar:
  order: 2
---

## What it is

Since October 2026, Druid no longer sorts people into “Internal / External”. That status
mixed up three different questions. Every record now carries **three independent pieces of
information**:

| Information | Values | What is authoritative |
|---|---|---|
| **Presence** in the unit | **Present**, **Leaving** (end announced), **Left** | The end dates and, for the institution's staff, the LDAP directory |
| **Employer** | The institution, another organisation (CNRS, Inserm, university hospital, another school…) or not specified | The record's **Employer** field |
| The institution's **LDAP account** | Active, closing, none | The LDAP directory, as is |

Example: a CNRS researcher hosted in one of the university's laboratories is **Present**, her
employer is **CNRS**, and she has an **active LDAP account**. These three pieces of
information no longer contradict each other.

The **Internal staff** shortcut of the list combines two of them: people **still in the unit**
(Present or Leaving) and **employed by the institution**. A person who is leaving is still
there: they count among the internal staff until they have Left.

:::note[Depending on your instance]
Presence and membership confirmation depend on the “Presence” feature. On an instance where
it is disabled, they do not appear. The LDAP account only appears on an
instance connected to an LDAP directory. See
[Instances and features](/en/donnees/instances-fonctionnalites/).
:::

## Present, Leaving, Left: what each status means

The **presence**, which stands in for the former status, takes three values:

| Presence | Meaning |
|---|---|
| **Present** | Member of the unit. |
| **Leaving** | Still there, but their departure is announced. |
| **Left** | No longer there: contract end passed, account deleted, retirement… |

## The employer

The employer comes from the record's **Employer** field, entered in Druid or taken from a
list (laboratory, human resources). The LDAP directory does not give it directly: it shows
the institution for every account, including those of hosted researchers from research
organisations. Druid nevertheless deduces the employer in the clear-cut cases, for example
when a record is created with **Fill from LDAP**:

- tenured or contract staff of the institution with a known corps: **the institution**;
- account opened by the CNRS hosting tool: **CNRS**;
- accounts hosted for another organisation, PU-PH, sessional lecturers: **not deduced**, to be
  entered.

## The LDAP account

A record has an LDAP account when its **uid** is a real directory identifier (not a dummy
`ext_…` uid) and the directory knows it:

| Account | Meaning |
|---|---|
| **Active** | The account exists and works. |
| **Closing** | The directory announces its closure (scheduled departure, end of hosting). |
| **None** | No uid, dummy `ext_…` uid, or account unknown to the directory. |

An `ext_…` record whose person actually has an account (found by their staff number) gets a
**Switch to the LDAP uid** task. See
[Tasks to handle](/en/guides/personnes/taches-a-traiter/).

## How presence is calculated

Since December 2026, presence is **deduced from the sources alone**: no status entered by hand
prevails. Druid applies the following rules, in this order.

### 1. Past end of membership

If the **end of membership** of the laboratory is **in the past**, the person has **Left**
that laboratory, even if their employment continues (a move to another unit, for example). A
date entered as a year only (`2026`) is only “past” once the whole year is over, i.e. from
1 January 2027.

### 2. Retirement

A person classified as **retired** by human resources, **with no trace of emeritus status**,
is **Left**. See [Emeritus and retired staff](#emeritus-and-retired-staff).

Human resources often classify a person as retired a few months **before** they leave. As long as
the departure date is still to come, the rule does not apply: that date is the record's
**employment end** or, failing it, the end date of the account in the LDAP directory. Within three
months the person is **Leaving**; before that, they stay **Present**.

### 3. The LDAP directory, for the institution's staff

When the employer is the institution or is not specified, and the record has a real uid:

| What the LDAP directory says | Presence |
|---|---|
| Active account | **Present** (unless rules 4 and 5 apply) |
| Scheduled departure (account closing) | **Leaving** |
| The account no longer exists | **Left** |

For **another employer**, the LDAP directory does not count: a hosted account that closes
often signals the end of a hosting agreement, not a departure from the laboratory. Druid then
creates a **Hosted LDAP account closing: probable departure?** task so that someone checks.

### 4. Employment end

- Employment end **in the past**: **Left**.
- Employment end within the **next 3 months**: **Leaving** (end announced). For an imprecise
  date, the end of the period is what counts: `2027` is only an announced end from
  October 2027.

### 5. Upcoming end of membership

An end of membership within the **next 3 months** gives **Leaving**.

### 6. Otherwise

The person is **Present**.

To announce a departure, you therefore enter a **date**: the end of membership for a departure
from the laboratory, the employment end for a departure from the institution (end of contract,
retirement). An outdated contract end makes the person **Left**: if they are still there,
enter their new employment end (or clear it).

:::note[Going further]
Rules implemented in `scripts/lib/presence.mjs` (presence, shared with the tasks),
`lib/presence.ts` (LDAP account, employer), `lib/emeritus.ts` (emeritus status),
`lib/dates.ts` (dates) and `lib/ldapEmployer.ts` (employer deduced from LDAP) of the Druid
repository. Decision 0017 of the technical documentation.
:::

## Emeritus and retired staff

Emeritus status can show up in several places: the grade, the type of employment, the
category in the LDAP directory. As soon as one of these sources indicates emeritus status,
Druid assigns an **emeritus grade** based on the original corps:

| Original corps | Emeritus grade |
|---|---|
| Associate professor (MCF, MCF hors classe, MCU-PH) | **MCFEM** |
| Research director (DR, DR1, DR2, DRCE) | **DREM** |
| All others (professors, PU-PH, research fellows, unknown corps) | **PREM** |

An emeritus keeps the presence given by the LDAP directory (most often **Present**).
Conversely, a **retired person without emeritus status** becomes **Left** once their departure date has passed.

## Membership confirmation

Automatic sources are imperfect: the LDAP directory includes hosted accounts, support staff,
accounts left open. When a reliable source (a list sent by a laboratory, a direct check) names
a person, you **confirm their membership** of the laboratory.

A confirmation applies to **one membership** (a person in a laboratory), not to the whole
record. It records:

- the **date** of the confirmation;
- the **source** (for example “Lab list, June 2026”);
- its author.

A confirmation **never changes the presence**: it only says that a reliable source saw the
person in the laboratory on that day. A laboratory's list does not confirm the membership of
another one.

It is done on the record (**Confirm the membership**) or in bulk (**Import a reliable list**,
**Synchronise** menu of People). A reliable list also writes the departures it announces, as
ends of membership. See
[Confirm a membership or declare a departure](/en/guides/personnes/fiabiliser-statut-rattachement/).

### Confirmation badges

| Badge | Meaning |
|---|---|
| **Confirmed** | The membership is confirmed; the source and date appear on hover. |
| **To confirm again** | The confirmation is more than **18 months** old: it still counts, but it needs reviewing. |

### Why it matters

Confirmed memberships define the **members** of a laboratory in the dashboard (*Headcount*
scope, see
[Publications and attribution](/en/donnees/publications-attribution/#the-two-scopes-of-the-dashboard))
and the ABES export. A present person whose membership is not confirmed is not taken into
account in this scope.

:::note[Before December 2026]
A **validation** of the record imposed a status (Present, Leaving, Left) that prevailed over
the sources. It was withdrawn: at the switch, each validation was copied as a confirmation onto
the person's running memberships, and the departures validated without any date gave a
**Directory — departure announced without a date** task.
:::

## Example

A CNRS researcher works in one of the university's laboratories and has an active account
there. Her record gives “CNRS” as employer: she is **Present**, employer **CNRS**, LDAP
account **active**. Her hosted account then starts closing: her presence does not change, but
a task asks someone to check with the laboratory. The laboratory confirms her departure: her
end of membership is filled in, and she becomes **Left** (rule 1).

## Known limitations

- **The employer must be filled in**: a record without an employer follows the LDAP directory
  like the institution's staff, and is not included in the **Internal staff** shortcut.
- **The LDAP directory lags behind**: a departure sometimes only shows up there after several
  months. In the meantime, the person stays Present, unless end dates are filled in.
- **External people without an end date** stay Present indefinitely: only an end date
  (employment or membership) makes them Left.
- **An LDAP account closed by mistake makes the person leave** (wrong uid, account closed too
  early): correct the uid or report the error to human resources; a confirmation changes
  nothing.
- **Past end dates override everything**: an end of membership entered in the past by mistake
  makes the record Left from that laboratory. Correct the date.

## How to report an error

Does a presence or an employer look wrong? First check the employer and the dates on the
record, then see [Where to fix what](/en/guides/corriger/ou-corriger-quoi/). For an error in
the LDAP directory, human resources make the correction.
