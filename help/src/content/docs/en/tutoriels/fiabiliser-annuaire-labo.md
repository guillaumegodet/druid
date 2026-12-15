---
title: "Make a laboratory's directory reliable before sending it to CRISalid"
description: "Complete walkthrough: confirmed memberships, departures, duplicates, identifiers, then export to SoVisu+."
sidebar:
  order: 1
---

:::note[In short]
- **Goal:** make a laboratory's list of members accurate (who is there, in which team, with
  which identifiers) before sending it to CRISalid, which will harvest their publications.
- **For:** central services, with a Druid administrator for duplicates.
- **Time:** half a day for a laboratory of 100 people, plus the laboratory's response time.
- **You need:** an up-to-date list of members, provided by the laboratory (management or
  administration), ideally with e-mail or account username.
:::

CRISalid harvests the publications **of the people Druid sends it**, with **their
identifiers**. A person who has left but is still “Present”, a person who is present but
missing from the directory, a missing ORCID: so many publications lost or wrongly attributed.
This walkthrough puts the guides in the right order.

## Step 1 — Take stock

1. In **People**, filter on the laboratory (**Lab (primary affil.)**).
2. Note the number of records, then open **All the headcount analyses** (dashboard): breakdown by presence and employer,
   identifier coverage. Keep these figures: they will help measure progress.
3. Filter **Confirmation › Not confirmed** (and **To confirm again**): these are the records to handle first.

See [Search and filter staff](/en/guides/personnes/rechercher-filtrer/).

## Step 2 — Sort out duplicates

A person present twice distorts all the counts. In **People › To process › Tasks**, choose
the laboratory and the task family, then handle the tasks one by one in the panel that opens (the next one opens
after each closing):

- **Directory — two records for the same person**: merge (**Merge in series** to chain them);
- **Directory — affiliations to qualify**: choose the main row (concurrent or successive).

See [Handle a duplicate](/en/guides/personnes/traiter-un-doublon/). Reserved for Druid
administrators: otherwise, send the list to [support](/en/guides/support/).

## Step 3 — Link the records to the institution's directory

*If your instance is connected to an LDAP directory.*

1. **Alignment tools › LDAP alignment › Find missing**: link records without a uid to their
   account.
2. **Check existing ones**: carry over the directory's changes (grades, dates) and look at
   the laboratory's **Orphans**: they are often departures.

See [Align with the LDAP directory](/en/guides/identifiants/aligner-ldap/).

## Step 4 — Compare with the laboratory's list

Compare the laboratory's list with Druid's, person by person:

| Situation | What to do |
|---|---|
| Present in both, record correct | Nothing: their membership will be confirmed in step 5. |
| Present in Druid, **left** according to the lab | Keep them in the list with the status “left” and their date: the import of step 5 will write their end of membership. For a departure from the institution, also fill in the **employment end**. |
| Present in Druid, **employed by a research organisation** (CNRS, Inserm…) | Fill in the **Employing institution**: they leave **Internal staff** and their hosted LDAP account no longer decides their presence. |
| Wrong **team** or wrong **primary affiliation** | Correct the **Affiliations & history** card. |
| Missing from Druid | Ask for their record to be created (**New** button, technical administrators). |

An approximate date is enough: `2025` or `2025-09` (see
[Enter imprecise employment dates](/en/guides/personnes/dates-imprecises/)).

## Step 5 — Import the laboratory's list

Once the records are corrected, import the list **with the laboratory as the source**:
**People › Synchronise › Import a reliable list** (lab of the list, source “Lab list,
September 2026”, date of the list). The import:

- **confirms** the membership of the laboratory for the people who are present;
- **ends** the membership of the people the list says have left (on their date, otherwise on
  the date of the list);
- sets aside, for a look by hand, departures without a date, homonyms and people not found.

Without the right to import, confirm record by record with **Confirm the membership**. See
[Confirm a membership or declare a departure](/en/guides/personnes/fiabiliser-statut-rattachement/).

:::tip[Checkpoint]
Filter the laboratory again with **Confirmation › Not confirmed**: only records deliberately
left aside (support staff, for example) should remain.
:::

## Step 6 — Complete the identifiers

Follow the tutorial [Complete a laboratory's identifiers from A to Z](/en/tutoriels/identifiants-labo-a-z/).
It is the longest step, but the most useful for CRISalid: without an identifier, a person is
only found by name.

## Step 7 — Send to CRISalid

*If your instance allows the export to CRISalid.*

1. Open **Administration** and click **Synchronise with SoVisu+**: Druid regenerates the list
   of structures, then the list of researchers (identifiers, primary structure, dates), both
   sent to CRISalid.
2. Check the date of the last export shown under the button.

CRISalid takes the new list into account at its next run (usually the following day), then
harvests the publications over the following days.

## Step 8 — Check the result

A few days later:

- in SoVisu+, the laboratory's members appear with their publications;
- in the laboratory's dashboard, the **Publications › Sources** view shows the share of publications found
  by CRISalid;
- the **Headcount** scope now recognises the confirmed members (after the dashboard is
  regenerated).

## Summary

- [ ] The laboratory's duplicates handled
- [ ] Records linked to the LDAP directory (if available)
- [ ] Departures, employers, teams and affiliations corrected
- [ ] Laboratory's list imported: memberships confirmed, departures written
- [ ] Identifiers completed
- [ ] List sent to CRISalid
- [ ] Result checked in SoVisu+ and in the Sources view

## What next

A confirmation lasts **18 months**: plan the same review every year, for example at the start
of the academic year. Memberships **To confirm again** come up with the **Confirmation** filter.

## See also

- [Statuses of people](/en/donnees/statuts-des-personnes/)
- [Memberships and affiliation](/en/donnees/appartenances-rattachement/)
