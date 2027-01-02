# tacos.guru

An interactive evaluation tool for comparing TACOS (Terraform Automation & Collaboration Software) platforms. Compare Atlantis, Spacelift, env0, Scalr, Terramate, Stategraph (formerly Terrateam), HCP Terraform, OpenTaco (formerly Digger), Pulumi Cloud, Terragrunt Scale, Atmos, OTF, and Stackweaver across 27 weighted criteria — plus 6 gates you can switch on or off, any of which disqualifies a platform when enabled — and estimate monthly costs based on your team size, resources, run volume, and number of Terraform states.

**Live site:** [tacos.guru](https://tacos.guru)

## Features

- **Evaluation tab** — 27 criteria with adjustable weight sliders and weight presets (e.g. *Post-HCP resilience*). Changing weights recalculates and re-sorts platform scores in real time. Two criteria (Collaboration integration, VCS integration) are scored per-variant — pick your collaboration tool and VCS provider from the sidebar selects and the weighted total updates to match. Expand any platform row to see per-criterion rationales (with source links where recorded), the gates (pass/fail with evidence + source link), any recorded incidents, and — for disqualified platforms — which enabled gates failed.
- **Gates** — six gates, each switchable in the sidebar (and saved in the URL as `?gates=G1,G2,…`). G1–G4 are on by default (no Kubernetes required, self-hosted runners in your cloud account, can run a CDK Terrain synth step, actively maintained). G5 (OpenTofu support) and G6 (recoverable without the vendor) are off by default and shown as advisory. A platform that fails any *enabled* gate is marked **Disqualified**, sorted after qualified platforms, and can be hidden entirely with the "Show disqualified" toggle.
- **Pricing tab** — 4 input sliders (users, resources under management, monthly runs, Terraform states/workspaces). Auto-selects the cheapest usable tier per platform; quote-only tiers show "Contact sales" instead of a price, and tiers not viable at team scale are labelled accordingly. Override tiers manually by clicking them in the expanded card. The Evaluation tab's "Pricing suitability" criterion is computed live from these same slider inputs, so changing them re-scores every platform.

## Running locally

```bash
# Requires pnpm
pnpm install
pnpm dev
```

Open [http://localhost:5173](http://localhost:5173).

```bash
# Production build (output in dist/)
pnpm build
pnpm preview
```

## Tech stack

- [Vite](https://vitejs.dev/) + [React 19](https://react.dev/) + TypeScript
- [Tailwind CSS v4](https://tailwindcss.com/)
- [Lucide React](https://lucide.dev/) icons

## Data

All evaluation data lives in a single file: [`public/evaluation.json`](public/evaluation.json)

It contains:
- **`criteria`** — 27 evaluation criteria with default weights (1–5) and categories (Critical / High / Medium / Low / Nice-to-have). Two criteria carry `variants` (Collaboration integration: Slack / MS Teams; VCS integration: GitHub / GitLab / Bitbucket / Azure DevOps) with a `defaultVariant`.
- **`gates`** — the 6 gates, each with a `defaultEnabled` flag; every platform carries a pass/fail result, evidence text, and a source link per gate. Disqualification is computed in the app from the enabled gates, not stored.
- **`excluded`** — platforms considered but excluded before scoring (e.g. Terrakube — requires Kubernetes), shown as a subtle note below the platform list.
- **`platforms`** — 13 platforms, each with scores (0–3) per criterion, per-variant scores for the two variant criteria, gate results, rationale text, optional per-criterion `sources` URLs, an optional `incidents` list (date, status, scope, how the vendor communicated, source links — shown, never scored), and metadata.
- **`presets`** — named weight presets (criterion id → weight; unlisted criteria keep their defaults).
- **`credits`** — third-party sources the data was cross-checked against, shown in the footer.
- **`pricing`** — tier definitions for each platform including base prices, per-unit costs (including per-stack), feature gates, quote-only/auto-select flags, a source link, and a `pricingScore` mapping (cost bands → 0–3) used to derive the "Pricing suitability" criterion live from the calculator.

Scores and pricing were researched from public vendor documentation in September 2026. Criteria 25–27, gate G6, incidents and the Spacelift pricing tiers were added or revised in December 2026, after the HCP Terraform suspension; state custody, server-replica and `cloud`-block data were cross-checked, with permission, against ["Terraform platforms compared, December 2026"](https://blog.zanidrak.com/terraform/infrastructure/2026/12/11/terraform-platforms-compared.html).

### Gates

| Gate | Requirement | Default |
|------|-------------|:-------:|
| G1 | No Kubernetes required | on |
| G2 | Self-hosted runners in your cloud account | on |
| G3 | Can run a CDK Terrain synth step before plan | on |
| G4 | Actively maintained: a release in the last 6 months, ≥3 people committing in the last 90 days, and the core team still working on the product | on |
| G5 | OpenTofu support (when off, missing OpenTofu is penalised via criterion 2 only) | off |
| G6 | Recoverable without the vendor: with the vendor's control plane down, a working plan/apply against current state from a laptop or your own CI within about an hour | off |

A platform failing any enabled gate is disqualified — still shown and scored, but ranked after every qualified platform.

### Evaluation criteria

| # | Criterion | Weight | Category |
|---|-----------|:------:|----------|
| 1 | CDK Terrain workflow | **5** | Critical |
| 2 | OpenTofu support | **5** | Critical |
| 3 | Self-hosted runners (no K8s required) | **5** | Critical |
| 4 | RBAC & SSO | **5** | Critical |
| 5 | Linked-state orchestration | **5** | Critical |
| 6 | Drift detection | **4** | High |
| 7 | Cloud credentials (OIDC, incl. secrets blast radius) | **4** | High |
| 8 | Pricing suitability | **4** | High |
| 9 | Repo scaffolding & codegen | **4** | High |
| 10 | State governance | **4** | High |
| 11 | Migration from Atlantis | **3** | Medium |
| 12 | Custom workflows, hooks & gates | **3** | Medium |
| 13 | Private module registry | **3** | Medium |
| 14 | Cost estimation | **3** | Medium |
| 15 | Policy as code | **3** | Medium |
| 16 | AI: trusted PR review | **3** | Medium |
| 17 | Collaboration integration (variant-scored) | **4** | High |
| 18 | VCS integration (variant-scored) | **3** | Medium |
| 19 | Observability | **3** | Medium |
| 20 | Visualizations / graphs | **2** | Low |
| 21 | AI: agentic ops & MCP | **2** | Low |
| 22 | Ephemeral environments | **1** | Nice-to-have |
| 23 | Terraform provider | **1** | Nice-to-have |
| 24 | Multi-cloud support | **1** | Nice-to-have |
| 25 | State custody | **3** | High |
| 26 | Graceful degradation | **3** | High |
| 27 | Exit cost | **2** | Medium |

All weights are adjustable in the app, and the max weighted score is computed from the current weights rather than hardcoded — with default weights (total 88) it's **264** (weight total × 3).

The **Post-HCP resilience** preset raises State custody and Graceful degradation to 5, Exit cost to 4, and Cloud credentials to 5.

## Submitting corrections

Scores, rationales, and pricing data go out of date. To suggest a fix:

1. Click **Submit correction** in the app footer — it opens GitHub's web editor for `evaluation.json`
2. Make your change and open a pull request
3. Or [open an issue](https://github.com/so0k/tacos-guru/issues/new) describing the inaccuracy

## Deployment

Deployed to GitHub Pages via [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) on every push to `main`. Custom domain configured via [`public/CNAME`](public/CNAME).
