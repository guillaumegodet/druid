/**
 * @file etlForm.ts
 * @description The configuration form of the ETL console: its state, read from config.yaml and sent back to it.
 */
import type { SousStructure, StructureConfig, StructureConfigPayload } from './etlConsoleApi';

/** Form state: lists as multi-line text (one value per line). */
export interface EtlForm {
  name: string;
  acronym: string;
  openalex_id: string;
  year_from: number;
  year_to: number;
  etpr: number;
  mailto: string;
  team_label: string;
  bso_markers: string;
  bso_url: string;
  hal_collection: string;
  hal_year_from: number;
  crisalid_structure_uid: string;
  sous_structures: SousStructure[];
  druid_tabs_hidden: string[];
  filter_to_effectifs: boolean;
  exclude_no_research_duty: boolean;
  directory_labo_acronyme: string;
  charte_modele: string;
}

const currentYear = new Date().getFullYear();

export const EMPTY_FORM: EtlForm = {
  name: '', acronym: '', openalex_id: '', year_from: 2020, year_to: currentYear, etpr: 0,
  mailto: '', team_label: 'équipe', bso_markers: '', bso_url: '', hal_collection: '',
  hal_year_from: 0, crisalid_structure_uid: '', sous_structures: [], druid_tabs_hidden: [],
  filter_to_effectifs: false, exclude_no_research_duty: false, directory_labo_acronyme: '', charte_modele: '',
};

/** Acronym of the structure in the directory; `grist` is the former name, read for one version (D6). */
export const directoryLab = (c: StructureConfig): string => c.directory?.labo_acronyme || c.grist?.labo_acronyme || '';

export const formOfConfig = (c: StructureConfig): EtlForm => ({
  name: c.name || '',
  acronym: c.acronym || '',
  openalex_id: c.openalex_id || '',
  year_from: Number(c.year_from) || 2020,
  year_to: Number(c.year_to) || currentYear,
  etpr: Number(c.etpr) || 0,
  mailto: c.mailto || '',
  team_label: c.team_label || 'équipe',
  bso_markers: (c.bso_markers || []).join('\n'),
  bso_url: c.bso_url || '',
  hal_collection: c.hal_collection || '',
  hal_year_from: Number(c.hal_year_from) || 0,
  crisalid_structure_uid: c.crisalid_structure_uid || '',
  sous_structures: (c.sous_structures || []).map((s) => ({ id: s.id || '', acronym: s.acronym || '', name: s.name || '' })),
  druid_tabs_hidden: c.druid_tabs_hidden || [],
  filter_to_effectifs: Boolean(c.filter_to_effectifs),
  exclude_no_research_duty: Boolean(c.exclude_no_research_duty),
  directory_labo_acronyme: directoryLab(c),
  charte_modele: c.charte?.modele || '',
});

export const payloadOf = (f: EtlForm): StructureConfigPayload => ({
  name: f.name,
  acronym: f.acronym,
  openalex_id: f.openalex_id,
  year_from: f.year_from,
  year_to: f.year_to,
  etpr: f.etpr,
  mailto: f.mailto,
  team_label: f.team_label,
  bso_markers: f.bso_markers,
  bso_url: f.bso_url,
  hal_collection: f.hal_collection,
  hal_year_from: f.hal_year_from,
  crisalid_structure_uid: f.crisalid_structure_uid,
  sous_structures: f.sous_structures,
  druid_tabs_hidden: f.druid_tabs_hidden,
  filter_to_effectifs: f.filter_to_effectifs,
  exclude_no_research_duty: f.exclude_no_research_duty,
  directory: { labo_acronyme: f.directory_labo_acronyme },
  charte: { modele: f.charte_modele },
});
