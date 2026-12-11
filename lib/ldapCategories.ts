// LDAP staff categories (supannEmpCorps / dynaCategorie of the Nantes directory) that are not research staff:
// unchecked by default in the arrivals of the LDAP alignment page, left out of the « arrivals to add » of « Mon suivi ».
// No import: the server bundle reads it too.

/** Categories unchecked by default in the arrivals filter (not research staff). */
export const DEFAULT_HIDDEN_CATEGORIES = ['VACATAIRE', 'STAGIAIRE', 'PRESTATAIRE', 'PRESTATAIRE INTEGRE', 'APPRENTI'];
