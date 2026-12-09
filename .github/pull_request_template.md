<!-- Process: CONTRIBUTING.md. Title in Conventional Commits form, e.g. « feat(structures): … ». -->

## Objet

<!-- What changes for the users or the operators, and why. Link the issue; a private plan is not a link: say here what the reader needs. -->

## Vérifications

- [ ] CI verte (types, tests, gardes, build, messages de commit)
- [ ] `CHANGELOG.md` : ligne ajoutée dans « Non publié » (ou sans objet : refactor, CI, docs internes)
- [ ] Nouvelles chaînes d'interface : `npm run i18n:extract` puis traduction française
- [ ] Données : aucune opération à faire au déploiement, ou rubrique **Migration** du CHANGELOG remplie
- [ ] Testé sur l'instance de test (ou raison de ne pas l'avoir fait)
- [ ] Documentation technique (`docs/`) mise à jour, ou sans objet — où écrire quoi : CONTRIBUTING.md, « Documentation »
- [ ] Centre d'aide (`help/`) mis à jour si l'interface change, ou sans objet
- [ ] Aucune donnée réelle ni hôte interne (dépôt publiable — garde de publication)
