/**
 * "Home" institution (the one whose LDAP is synchronized). A person whose employer is known and
 * different (INSERM, CNRS, Centrale Nantes, CHU…) is external whatever their LDAP state: they may
 * have an account hosted at Nantes Université (dynaEtat N) without being employed by it, and their
 * LDAP "departure" (dynaEtat D, datefin) says nothing about their actual employment (rule of
 * 2026-09-15, geoffroy-v / INSERM case). Empty employer ⇒ we rely on LDAP as before.
 * `isExternalEmployer`: employer filled in AND different from the home institution (compared on the
 * UAI, else the label). Both are defined once in scripts/lib/home_employer.mjs, which the Node jobs
 * (scripts/sync_tasks.cjs) read too.
 */
export { HOME_EMPLOYER, isExternalEmployer } from '../scripts/lib/home_employer.mjs';
