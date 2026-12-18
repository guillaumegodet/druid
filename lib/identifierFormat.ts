/**
 * @file identifierFormat.ts
 * @description Reading of the researcher identifiers typed or pasted by a person or the assistant: a bare id or a
 * URL gives the normalized id, '' when it cannot be read. Shared by the import of a people file
 * (lib/directory/peopleImport.ts) and the prefill of a record by the assistant
 * (components/researchers/researcherDetailAgent.ts).
 */

/** ORCID iD from a bare id or a URL, '' when none is recognizable. */
export const orcidOf = (s: string): string => (s.match(/(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/i)?.[1] || '').toUpperCase();

/** The check character of an ORCID iD is right (ISO 7064 MOD 11-2): catches a mistyped digit. */
export const isOrcidChecksumValid = (orcid: string): boolean => {
  const digits = orcid.replace(/-/g, '');
  if (!/^\d{15}[\dX]$/.test(digits)) return false;
  let total = 0;
  for (const d of digits.slice(0, 15)) total = (total + Number(d)) * 2;
  const check = (12 - (total % 11)) % 11;
  return digits[15] === (check === 10 ? 'X' : String(check));
};

/** IdRef PPN (8 digits + a digit or X) from a bare id or an idref.fr URL. */
export const idrefOf = (s: string): string => {
  const v = s.trim().replace(/\/+$/, '').split('/').pop() || '';
  return /^\d{8}[\dX]$/i.test(v) ? v.toUpperCase() : '';
};

/** IdHAL (the text form, « prenom-nom ») from a bare id or a cv.hal.science URL. */
export const halIdOf = (s: string): string => {
  const v = s.trim().replace(/\/+$/, '').split('/').pop() || '';
  return /^[a-z0-9][a-z0-9._-]{1,99}$/i.test(v) ? v.toLowerCase() : '';
};

/** Numeric HAL person id (IdHAL_i), '' when the value is not a number. */
export const halIdNumOf = (s: string): string => {
  const v = s.trim();
  return /^\d{1,10}$/.test(v) ? v : '';
};

/** Scopus Author ID from a bare id or a scopus.com URL (authorId=…), '' when none is recognizable. */
export const scopusIdOf = (s: string): string => {
  const v = s.match(/authorId=(\d+)/i)?.[1] ?? s.trim();
  return /^\d{6,12}$/.test(v) ? v : '';
};
