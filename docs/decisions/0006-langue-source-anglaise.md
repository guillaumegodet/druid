---
title: 0006. L'anglais, langue source du code
description: Textes de l'interface, messages d'erreur, identifiants et commentaires sont écrits en anglais ; l'interface reste en français par défaut grâce au catalogue de traduction.
date: 2026-09-23
status: accepted
---

## Contexte

Le code mêlait le français et l'anglais : chaînes de l'interface en français, commentaires dans les deux langues,
messages d'erreur et identifiants en français. Un développeur extérieur à l'établissement, ou un outil, s'y retrouvait
mal, et chaque texte de l'interface était écrit dans la langue que la majorité des utilisateurs lit… mais pas celle du
reste du code.

## Décision

Tout ce qui est écrit dans le code est en anglais : textes source de l'interface (identifiants Lingui), messages
d'erreur de l'API, identifiants, commentaires, journaux, noms de tests. Le français de l'interface vit dans
`locales/fr/messages.po`, et reste la langue par défaut.

## Conséquences

- Les utilisateurs ne voient aucun changement ; l'anglais devient une langue d'interface complète.
- Les messages d'erreur du serveur sont traduits à l'affichage (`lib/apiErrors.ts`).
- Des tests refusent un texte source en français et un message sans traduction ; la CI refuse un commentaire en
  français.
- Le vocabulaire métier français garde sa correspondance dans le [glossaire](../glossaire.md).
- Voir [Internationalisation](../domaines/i18n.md).

## Origine

Plan « langue source anglaise », demande et rédaction du 2026-09-23, suite du plan de traduction des commentaires ;
bascule mécanique le même jour.
