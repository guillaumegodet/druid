---
title: 0014. Le tableau de bord calcule dans le navigateur, sur un export
description: Druid n'a pas de base bibliométrique ; il lit un export JSON préparé par druid-biblio et fait toutes les agrégations du tableau de bord dans le navigateur.
date: 2026-09-10
status: accepted
---

## Contexte

Le corpus bibliométrique d'une structure compte jusqu'à des dizaines de milliers de publications, préparées par
druid-biblio, un back-end Python séparé. L'administration de ses traitements passait par une page Streamlit affichée
en iframe dans Druid : deux interfaces, deux authentifications, un relais de plus. Il fallait décider où vivent les
calculs du tableau de bord et son administration.

## Décision

- Le corpus d'une structure est préparé par **druid-biblio**, back-end séparé, sous forme d'un export JSON figé
  (`dashboard.json`, et une variante publique sans la liste des membres).
- Druid sert ce fichier avec les droits de l'utilisateur et fait **toutes les agrégations dans le navigateur** (React et
  ECharts). Druid n'a pas de base bibliométrique.
- L'administration des traitements de druid-biblio est une page de Druid (console ETL), et Streamlit est retiré.

## Conséquences

- Le même code de graphique sert la page, les rapports et l'intégration publique `/embed`.
- Une instance sans druid-biblio (Cloudflare) sert les mêmes exports en fichiers statiques.
- Les chiffres ont l'âge du dernier export ; un export de tout un établissement pèse des dizaines de mégaoctets, servi
  compressé.
- Voir [Tableau de bord](../domaines/tableau-de-bord.md).

## Origine

Décision du 2026-09-10 de remplacer la page d'administration Streamlit par une console native de Druid (plan
« console ETL native ») ; depuis, le tableau de bord de Druid est en lecture seule et ne dépend plus de Streamlit.
