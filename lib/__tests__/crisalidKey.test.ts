// Key of a directory person in CRISalid (scripts/lib/crisalid_key.mjs): `local-<key>`, key = uid, else UUID of the
// person; which persons enter people.csv (docs/domaines/graphe-crisalid.md, rule 2). And the guard: the prefix of a
// person is written or read in that module only. A place that still builds `local-<uid>` by hand would miss the records
// without uid (an action of SoVisu+ ignored, a record without publications) without any visible error. People are
// fictitious.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  crisalidPersonUid, entersCrisalid, exportNoUidMode, identifiersOfRecord, personKeyOfCrisalidUid,
} from '../../scripts/lib/crisalid_key.mjs';

const UUID = '3f2b8c1e-5d4a-4b6f-9e21-7a0c5d9e8f10';

describe('key of a person in CRISalid', () => {
  it('prefixes the key and reads it back', () => {
    expect(crisalidPersonUid('dupont-j')).toBe('local-dupont-j');
    expect(crisalidPersonUid(UUID)).toBe(`local-${UUID}`);
    expect(personKeyOfCrisalidUid('local-dupont-j')).toBe('dupont-j');
    expect(personKeyOfCrisalidUid(` local-${UUID} `)).toBe(UUID);
    // Not a directory person: another scheme, the prefix alone, not a string.
    for (const other of ['orcid-0000', 'local-', 'dupont-j', '', null, 42]) expect(personKeyOfCrisalidUid(other)).toBe('');
  });

  it('exports a record with a uid, a record without one only with the option and a harvestable identifier', () => {
    const on = { exportNoUid: 'on' as const };
    expect(entersCrisalid({ uid: 'dupont-j', identifiers: {} })).toBe(true);
    expect(entersCrisalid({ uid: '', identifiers: { orcid: '0000-0002-1825-0097' } })).toBe(false);
    // `former`: only a record CRISalid knows under a uid it lost (the ext_ uids switched to the UUID).
    const former = { exportNoUid: 'former' as const };
    expect(entersCrisalid({ uid: '', identifiers: { orcid: '0000-0002-1825-0097' } }, former)).toBe(false);
    expect(entersCrisalid({ uid: '', formerUid: 'ext_dupont-j', identifiers: { orcid: '0000-0002-1825-0097' } }, former)).toBe(true);
    expect(entersCrisalid({ uid: '', formerUid: 'ext_dupont-j', identifiers: { openalexIds: 'A1' } }, former)).toBe(false);
    expect(entersCrisalid({ uid: '', identifiers: { orcid: '0000-0002-1825-0097' } }, on)).toBe(true);
    for (const field of ['idref', 'halId', 'halIdNum', 'scopusId']) expect(entersCrisalid({ identifiers: { [field]: '12' } }, on)).toBe(true);
    // OpenAlex is not harvested by the IKG; blank values do not count.
    expect(entersCrisalid({ identifiers: { openalexIds: 'A5023888391' } }, on)).toBe(false);
    expect(entersCrisalid({ uid: null, identifiers: { orcid: '  ', idref: '' } }, on)).toBe(false);
    expect(entersCrisalid({}, on)).toBe(false);
  });

  it('reads the identifiers of an Annuaire record and the option', () => {
    expect(identifiersOfRecord({ ORCID: ' 0000-0002-1825-0097 ', IdRef: null, IdHAL: 'jean-dupont', IdHAL_i: 0, ID_SCOPUS: 57190000000 }))
      .toEqual({ orcid: '0000-0002-1825-0097', idref: '', halId: 'jean-dupont', halIdNum: '', scopusId: '57190000000' });
    expect(exportNoUidMode(' ON ')).toBe('on');
    expect(exportNoUidMode('off')).toBe('off');
    for (const v of [undefined, '', 'former']) expect(exportNoUidMode(v)).toBe('former');
    for (const v of ['true', '1', 'yes']) expect(() => exportNoUidMode(v)).toThrow(/CRISALID_EXPORT_NO_UID/);
  });
});

const ROOT = join(__dirname, '..', '..');
const SCANNED = ['lib', 'components', 'functions', 'scripts', 'hooks', 'server.cjs', 'App.tsx'];
/** The module itself, and the code of the structures (`local-<local_id>`, same prefix). */
const ALLOWED = new Set([
  'scripts/lib/crisalid_key.mjs',
  'components/structures/GovernanceTab.tsx',
  'components/structures/structureDetailAgent.ts',
  'lib/directory/gristMapping.ts',
]);
/** `local-${…}`, a bare 'local-' literal (`'local-' + uid`, startsWith('local-')), a /^local-/ pattern. */
const PREFIX_IN_CODE = /local-\$\{|(['"`])local-\1|\^local-/i;

const filesOf = (path: string): string[] => {
  const name = path.split('/').pop()!;
  if (name === 'node_modules' || name === '__tests__' || name.startsWith('.')) return [];
  if (statSync(path).isDirectory()) return readdirSync(path).flatMap((n) => filesOf(join(path, n)));
  return /\.(ts|tsx|js|cjs|mjs)$/.test(name) ? [path] : [];
};

/** Lines of code, comments set aside (a comment may name the graph uid `local-<uid>`). */
const codeLines = (source: string) => source.split('\n').map((text, i) => ({ line: i + 1, text: text.replace(/\/\/.*$/, '') }))
  .filter(({ text }) => !/^\s*(\*|\/\*)/.test(text));

describe('prefix of a person in CRISalid', () => {
  it('is written and read in scripts/lib/crisalid_key.mjs only', () => {
    const found: string[] = [];
    for (const top of SCANNED) {
      let paths: string[];
      try { paths = filesOf(join(ROOT, top)); } catch { continue; }
      for (const path of paths) {
        const rel = relative(ROOT, path).split('\\').join('/');
        if (ALLOWED.has(rel)) continue;
        for (const { line, text } of codeLines(readFileSync(path, 'utf8'))) if (PREFIX_IN_CODE.test(text)) found.push(`${rel}:${line}`);
      }
    }
    expect(found).toEqual([]);
  });
});
