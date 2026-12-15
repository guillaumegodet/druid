# Public demo instance (Cloudflare Pages)

Read-only public instance (`DRUID_INSTANCE=demo`, `READ_ONLY=true`, see `../README.md` and
`docs/decisions/0005-depot-public-et-garde.md`). **Fictitious data only**: fictitious university « UDémo »,
labs LIRA / BIOS / LMD, teams IA-Démo / Net-Démo / Gen-Démo. The directory lives in a PostgreSQL database
(`storage: "postgres"`, section below; Grist is no longer served on Cloudflare, see
`docs/decisions/0001-postgresql-seul-stockage.md`). The demo shows every feature of a
PostgreSQL instance: directory and structures, alignment of the identifiers (people and structures), the dashboards
with their « Réseau » and « Binômes » views (`features.network`), the « Appels à projets » tab with the candidates by
career stage, on the records the theses, the calls and the research pairs, and « Mon suivi » as a lab correspondent sees
it (`features.followUp`: the summary, the tasks of the labs followed, the quality of the directory; read only).

| File | Role |
| --- | --- |
| `demo-data.mjs` | Fictitious researchers (54), structures (13), institutions (3). ORCID and IdRef ids have a deliberately wrong check character, IdHAL are prefixed `demo-`, OpenAlex ids are `A00000…`, e-mails under `example.org`: nothing can point to a real person. Deterministic. |
| `gen_demo_dashboards.py` + `country_names.json` | (`--instance demo-2`: same for `../demo-2/`.) Writes `dashboard-data/`: fictitious dashboards (udemo, lira, bios, lmd) whose members are the researchers above, `news.json` per structure (« Veille » tab), `mentions.json` (« Médias » panel), `index.json` (Benchmark hidden), and `network.json`: the university-wide co-authorship network (druid-biblio `network_export.py` version 5 — poles, labs, authors with their Druid uid, publications with OpenAlex topics and cited works, cross-lab pairs drawn among the members) read by `functions/_lib/network.js`. |
| `../../lib/seed/demoExtras.ts` | Fictitious calls for proposals (Horizon Europe clusters, ERC Starting / Consolidator with their PhD window, MSCA, ANR AAPG axes, a regional call added by hand), one matching run per programme with the researchers retained and their own publications as evidence, the candidates by career stage, the doctoral theses of every researcher (theses.fr-like records), a few opinions. Seeded with the directory (`scripts/seed_demo_pg.ts`); the deadlines are set relative to the day of the seed, so the calls stay open. |
| `../../lib/seed/demoFollowUp.ts` | « Mon suivi » of the anonymous visitor (`features.followUp`): its portfolio (account `demo`: LIRA for both roles, the lab management of BIOS, the identifiers of LMD), the tasks of the labs (open, waiting, settled over the last 30 days, and some of other audiences the visitor does not see), three recent arrivals, the gaps the quality indicators count (membership type, arrival date, team, employer), « unknown » answers, confirmations by a reliable list (recent and older than 18 months) and alignment candidates decided. Seeded with the directory; the dates are set relative to the day of the seed. |
| `gen_demo_align_caches.mjs` | (`--instance demo-2`: same for `../demo-2/`.) Writes `demo-*_cache.json`: fictitious candidates for the researchers missing an identifier (unified alignment view, search mode). |

`dashboard-data/` and `demo-*_cache.json` are copied into `public/` on a Cloudflare build
(`scripts/prepare-cloudflare-assets.cjs`, `DRUID_INSTANCE=demo`).

## PostgreSQL database (lot 10 of the PostgreSQL migration plan)

`storage: "postgres"` in `instance.json`: on `druid-demo.pages.dev`, its own database (Hyperdrive binding `HYPERDRIVE`
of the Pages project); on the druid-saas Worker (`demo.dirladata.fr`), schema `i_demo` of the database of the tenants
(`postgres.schema`, see `../README.md`). Its rows come from `demo-data.mjs`
through the same transformation as a Grist document (`lib/seed/demoSeed.ts`, `scripts/seed_demo_pg.ts`):

```bash
# dry run by default (loaded then rolled back); --apply commits. DATABASE_URL = owner of a migrated database.
docker run --rm -v "$PWD":/app -w /app -e DATABASE_URL=postgres://druid_owner:…/druid \
  node:20-slim sh -c 'npm run -s seed:demo -- --instance demo --apply'
```

The seed of the demo also writes the fictitious extras of `lib/seed/demoExtras.ts` (`lib/seed/loadDemoExtras.ts`):
calls for proposals and matches, eligibility rules and candidates, theses and checks, opinions, and the identifiers of the
three labs with the candidates of their alignment (`lib/seed/demoStructureIds.ts`: the « Structures » tab of the
alignment page shows every state — confirmed, strong, ambiguous, to review, conflict, not found, never searched).

**Reloaded at each production deployment**: the last step of `npm run build`, `scripts/seed_demo_on_pages.cjs`,
runs the migrations (dbmate) then the seed when the build is a Cloudflare Pages production build (`CF_PAGES=1`,
`CF_PAGES_BRANCH=main`) and the build secret `DEMO_DATABASE_URL` (role `druid_owner`) is set — a preview build never
touches the database. The Worker deployment (dirladata-instances) reloads the schemas `i_demo` and `i_demo_2` with
`scripts/seed_demo_pg.ts --schema`. Edits made through the API between two deployments are lost by design (the
instance is read-only anyway).

## Refresh after editing `demo-data.mjs`

The dashboards, the network and the alignment caches depend on it (the database is reloaded at the next deployment):

```bash
docker run --rm -v "$PWD":/app -w /app node:20-slim node instances/demo/demo-data.mjs > /tmp/demo-people.json
python3 instances/demo/gen_demo_dashboards.py /tmp/demo-people.json
docker run --rm -v "$PWD":/app -w /app node:20-slim node instances/demo/gen_demo_align_caches.mjs
```

The dates of the « Veille », of the media mentions and of the network (`TODAY`, `NEWS_FETCHED_AT`) are written in
`gen_demo_dashboards.py`: move them forward when regenerating.
