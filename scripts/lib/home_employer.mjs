/**
 * @file home_employer.mjs
 * @description Home institution (the one whose LDAP is synchronized) and the test that tells another employer
 * from it. Single definition, shared by lib/homeEmployer.ts (front, server bundle, Pages Functions) and the Node
 * jobs (scripts/sync_tasks.cjs, through `require()` of this ES module, supported by Node 24).
 *
 * It lives under scripts/lib/ and not lib/ because the Docker image ships scripts/ but not lib/ (Dockerfile):
 * a job run with `node scripts/….cjs` can only reach what the image holds.
 *
 * A person whose employer is known and different (INSERM, CNRS, Centrale Nantes, CHU…) may hold an LDAP account
 * hosted by the home institution without being employed by it: their LDAP « departure » says nothing about their
 * employment (docs/decisions/0008-statut-en-trois-axes.md).
 */

/** Home institution: label as stored in the Établissements table, and UAI. */
export const HOME_EMPLOYER = Object.freeze({ name: 'NANTES UNIVERSITE', uai: '0442953W' });

/**
 * Employer label in a comparable form: accents removed, upper case, any run of other characters → one space.
 * @param {unknown} s
 * @returns {string}
 */
export const normEmployer = (s) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

/**
 * Employer filled in AND different from the home institution (compared on the UAI, else the label).
 * The « non renseigné » value of the Établissements table counts as an empty employer.
 * @param {unknown} employerName
 * @param {unknown} [employerUai]
 * @returns {boolean}
 */
export const isExternalEmployer = (employerName, employerUai) => {
  const name = normEmployer(employerName);
  const uai = String(employerUai ?? '').trim().toUpperCase();
  if ((!name || name === 'NON RENSEIGNE') && !uai) return false;
  if (uai) return uai !== HOME_EMPLOYER.uai;
  return name !== normEmployer(HOME_EMPLOYER.name);
};
