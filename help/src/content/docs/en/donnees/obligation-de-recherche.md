---
title: "Research duty"
description: "The « No research duty » box: what it means, where its value comes from, how to check it and what it changes in the alignments, the exports and the dashboard."
sidebar:
  order: 2.5
---

## What it is

The **No research duty** box tells apart, in a laboratory, the **support staff** (project setup,
administration, management, technical support that takes no part in the research work) from the
**research staff**. It is on the record, in the **Employment & contract** card.

- **Ticked**: the person has no research duty.
- **Unticked**: the person belongs to the research staff.

The grade is not always enough to say it: a research engineer may do research in one laboratory
and set up projects in another. So the laboratory decides for the ambiguous grades.

The box changes neither the presence, nor the employer, nor the affiliation of the person: they
stay in the directory and in the list.

## Where its value comes from

Like the grade or the employer, the box keeps the value of **each source** and shows the one of the
most trusted source. The label next to the box says which one; click it to see what each source
says. Default order:

| Rank | Source | What it says |
|---|---|---|
| 1 | **Corrected** (record, bulk action, **Confirm** button) | A value typed in Druid always wins. |
| 2 | **Lab file** | The « Sans obligation de recherche » column of a [file of people](#fill-it-in-bulk). |
| 3 | **Lab website** | The import of a lab website directory, only when the website says it. |
| 4 | **HR file** | The HR list only says who does research (teacher-researchers, researchers, PhD students). |
| 5 | **From the grade** | A default from the grade (see below). |
| 6 | **Before tracking** | The former HR label, taken over once in December 2026 on the instances that had one. |

The laboratory comes before the HR file, unlike the other fields: it knows which of its engineers
do research. An administrator can change this order in
[Administration › Record sources](/en/guides/administration/sources-des-fiches/).

### The value from the grade

| Grade | Box |
|---|---|
| Teacher-researchers, researchers, post-docs, associate or invited researchers, PhD students, emeriti | Unticked |
| Administrative and library staff (ADJAENES, SAENES, AAE, ATRF, library grades…) | Ticked |
| Engineers, technicians, hospital practitioners, secondary-school teachers, contract staff without a grade | **No value**: the laboratory decides |

The value follows every change of the grade. A correction typed in the record stays.

## To verify

An unticked box does not tell whether anyone looked. So the record shows **To verify** when **no
source** has given a value, or only the former HR label (**Before tracking**):

- tick or untick the box, then save the record;
- or click **Confirm**: the value shown is recorded as it is, as checked by you.

In the list, **More filters › Research duty** keeps the records with **No research duty**,
**Research staff** or **To verify**. Combined with the Lab filter and the grade (engineers,
technicians), the **To verify** filter gives a laboratory its work list.

## Fill it in bulk

- **Bulk action**: tick records in the list, then **No research duty › Tick for the N selected
  records** or **Untick…**. The value is recorded as a correction: the imports no longer change it.
  A laboratory correspondent can only apply it to the records of their laboratory.
- **File of people** (**Synchronise › Import researchers from a file**): optional column
  « Sans obligation de recherche » (also read: « Personnel d'appui », « No research duty », « Support
  staff »), with yes / no, x, 1 / 0. It is in the template to download. A box nobody has checked is
  completed; a different value shows in **Differences**, to tick when the file is right.
- **Lab website directory** (**Synchronise › Import a lab website directory**): the box is only read
  when the website says it explicitly; it is never inferred from the staff category the website
  shows.

A box corrected in Druid is never overwritten by an import: when the file says the opposite, the
record goes to [To process › Source conflicts](/en/guides/personnes/taches-a-traiter/#source-conflicts).

## What it changes

| Where | Effect |
|---|---|
| **Alignment pages** | Ticked records go to the **No research duty** tab, apart from the research staff (see [Researcher identifiers](/en/donnees/identifiants-chercheurs/#the-three-groups-of-the-page)). |
| **ABES export** | The option **Exclude staff with no research duty** is ticked by default (see [Export a file for ABES](/en/guides/identifiants/export-abes/)). |
| **List exports** (CSV, XLSX) | **No research duty** column (yes / no). To leave these records out, filter the list before exporting. |
| **PDF record** | The **No research duty** line replaces the former typology. |
| **Dashboard, research FTE** | A ticked record counts for a research FTE of 0, whatever FTE is entered: it is out of the publication rate. See [Read the staff](/en/guides/tableau-de-bord/chercheurs-effectifs/#method). |
| **ETL console** | Option **Leave staff with no research duty out of the staff list**, unticked by default (see [Run the ETL console](/en/guides/administration/console-etl/#configure)). |

## Example

A laboratory has six research engineers. Four take part in the research work, two set up European
projects. The grade says nothing: their records are **To verify**. The correspondent filters the
list on their laboratory and **To verify**, selects the two project engineers and chooses **Tick for
the 2 selected records**, then selects the other four and chooses **Untick…**. The first two go to
the **No research duty** tab of the alignment pages; the other four stay in the research staff, and
their research FTE counts in the rate of the dashboard.

## Known limitations

- **The former HR label ticked people who do research**: most engineers and technicians were said to
  have « no statutory research duty ». These values stay **To verify** until the laboratory confirms
  them.
- **The HR file does not know** which engineers and technicians do research: it only unticks the
  teacher-researchers, the researchers and the PhD students.
- **Without a source, the box reads unticked**: a record never checked counts in the research staff,
  hence the **To verify** filter.
- **The dashboards follow at the next generation**: a box changed in the record only shows in the
  staff after the next generation of the structure.

## How to report an error

Does a box look wrong? Correct it in the record if you have the right to, otherwise report it to the
laboratory correspondent. See [Where to fix what](/en/guides/corriger/ou-corriger-quoi/).
