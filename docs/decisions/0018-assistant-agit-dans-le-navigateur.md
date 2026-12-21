---
title: 0018. L'assistant agit dans le navigateur, écrit après accord, la voix reste sur le poste
description: Les actions de l'assistant « Cette page » sont exécutées par le navigateur avec les droits de l'écran, chaque écriture attend un clic et porte l'origine « assistant » dans le journal ; dictée et lecture se font sur l'ordinateur.
date: 2026-12-21
status: accepted
---

## Contexte

Les personnes qui tiennent l'annuaire passent beaucoup de temps à filtrer, ouvrir des fiches et appliquer des
corrections répétitives. Un assistant qui comprend une demande en langage naturel peut faire ces gestes à leur place.
Trois risques encadrent le choix : un modèle de langue se trompe, des données de l'écran peuvent contenir des
consignes, et la voix est une donnée personnelle.

## Décision

- **Le modèle choisit, le navigateur exécute.** Le serveur relaie le modèle ILaaS (appels d'outils au format OpenAI)
  sans rien exécuter ni garder ([assistant](../domaines/assistant.md)). Chaque écran déclare ses actions ; le
  navigateur les lance avec la session de la personne, par les mêmes fonctions que les boutons. L'assistant n'a donc
  jamais plus de droits que la personne.
- **Une écriture attend un clic.** Naviguer, filtrer et pré-remplir se font sans accord et s'annulent. Toute écriture
  en base s'affiche sur une carte et n'a lieu qu'après **Appliquer**, action par action ; une écriture impossible est
  refusée avant. Un accord ne se donne jamais à la voix.
- **La trace est dans le journal d'audit.** Une écriture de l'assistant porte `audit_log.origin = 'assistant'`,
  affiché « par l'assistant » dans l'historique de la fiche.
- **Contexte minimal.** Le modèle reçoit un résumé de l'écran (vue, filtres, identifiants et libellés visibles), jamais
  de date de naissance, d'ETP ni de coordonnées personnelles.
- **La voix reste sur le poste.** Transcription par la reconnaissance du navigateur sur l'appareil, sinon par Whisper
  dans le navigateur, avec les modèles servis par Druid ; lecture par une voix Piper calculée dans le navigateur
  (le serveur de Druid ne donne que les phonèmes du texte), sinon par les voix installées sur l'ordinateur. Les
  services en ligne (Web Speech API classique, voix « en ligne ») sont exclus. Rien n'est enregistré.

## Conséquences

- Un nouvel écran se branche en déclarant ses actions ; il n'y a rien à ajouter côté serveur.
- La consigne injectée dans une donnée ne peut au pire que proposer une action, qui reste soumise à accord si elle
  écrit.
- Le micro demande `VOICE=on`, qui ouvre `Permissions-Policy: microphone=(self)`, et, hors Chrome récent, environ
  230 Mo de modèles à télécharger une fois sur le serveur.
- Les instances sans clé ILaaS (Cloudflare) n'ont pas l'assistant d'écran.
