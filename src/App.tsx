import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Rocket, Leaf, Scale, Mountain, GitBranch, Cloud, Terminal,
  Network, ShieldCheck, Layers, Blocks, Atom, Server,
  Sun, Moon, RotateCcw, Trophy, ChevronDown, ChevronRight,
  XCircle, AlertCircle, CheckCircle, CircleCheckBig,
  Info, TrendingUp, TrendingDown, Minus, ExternalLink, DollarSign, Github,
  Menu, X, SlidersHorizontal, Ban, Link as LinkIcon, Eye, EyeOff, ArrowUpDown, ArrowDownWideNarrow,
  Swords,
  type LucideIcon,
} from 'lucide-react'

import type { Criterion, Platform, EvalData, RankedPlatform, PricingInputs, PricingResult, Gate, BillingMode, WeightPreset } from './types'
import { computeAllPricingResults, computePricingScore } from './pricing'
import PricingCalculator from './PricingCalculator'
import Versus from './Versus'

const REPO_URL = 'https://github.com/so0k/tacos-guru'

// Deep links: #pricing selects the tab; query params hold only values changed from their defaults,
// as absolute values (e.g. ?users=15&orchestration=3&collab=slack).
const PRICING_KEYS: Array<keyof PricingInputs> = ['users', 'resources', 'runs', 'stacks']
const paramKey = (c: Criterion) => c.short.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const tabFromHash = (): 'eval' | 'pricing' | 'versus' => {
  if (window.location.hash === '#pricing') return 'pricing'
  if (window.location.hash === '#versus') return 'versus'
  return 'eval'
}

// ?open=<platform id> expands and scrolls to a platform on either tab; a bare #<id> is accepted as an alias.
const PLATFORM_ALIASES: Record<string, string> = { terrateam: 'stategraph', digger: 'opentaco' }
function resolvePlatformId(raw: string, platforms: Platform[]): string | null {
  const key = decodeURIComponent(raw).trim().toLowerCase()
  const id = PLATFORM_ALIASES[key] ?? key
  return platforms.some((p) => p.id === id) ? id : null
}
const hashPlatform = (): string | null => {
  const h = window.location.hash.slice(1)
  return h && h !== 'pricing' && h !== 'versus' ? h : null
}

function readIntParam(params: URLSearchParams, key: string, min: number, max: number): number | null {
  const raw = params.get(key)
  if (raw === null || raw.trim() === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n)) return null
  return Math.min(max, Math.max(min, Math.round(n)))
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const ICON_MAP: Record<string, LucideIcon> = {
  Rocket, Leaf, Scale, Mountain, GitBranch, Cloud, Terminal,
  Network, ShieldCheck, Layers, Blocks, Atom, Server,
}

export const SCORE_ICONS: LucideIcon[] = [XCircle, AlertCircle, CheckCircle, CircleCheckBig]

export const SCORE_COLORS = [
  'text-score-0', 'text-score-1', 'text-score-2', 'text-score-3',
]

const SCORE_BG = [
  'bg-score-0', 'bg-score-1', 'bg-score-2', 'bg-score-3',
]

export const CATEGORY_ORDER = ['critical', 'high', 'medium', 'low', 'nice']

// Criterion id for "Pricing suitability" — its score is derived live from
// the pricing calculator rather than taken from the static scores array.
export const PRICING_CRITERION_ID = 8

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatResearched(researched: string): string {
  const [year, month] = researched.split('-').map(Number)
  if (!year || !month) return researched
  const date = new Date(year, month - 1, 1)
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

export function pricingRationale(result: PricingResult | undefined): string | null {
  if (!result) return null
  if (result.quoteOnly) {
    return `${result.selectedTier.name} — quote only at current calculator inputs`
  }
  if (result.exceeds) {
    return `${result.selectedTier.name} — exceeds limits at current calculator inputs`
  }
  return `${result.selectedTier.name} ≈ $${result.monthlyCost.toLocaleString()}/mo at current calculator inputs`
}

function getEffectiveScore(
  platform: Platform,
  criterion: Criterion,
  index: number,
  variantSelections: Record<number, string>,
  pricingScores: Record<string, number>,
): number {
  if (criterion.variants && criterion.variants.length > 0) {
    const variantScores = platform.variants?.[String(criterion.id)]
    const variantId = variantSelections[criterion.id] ?? criterion.defaultVariant
    if (variantScores && variantId && variantScores[variantId] !== undefined) {
      return variantScores[variantId]
    }
  }
  if (criterion.id === PRICING_CRITERION_ID && pricingScores[platform.id] !== undefined) {
    return pricingScores[platform.id]
  }
  return platform.scores[index]
}

export function defaultEnabledGates(gates: Gate[]): Record<string, boolean> {
  const m: Record<string, boolean> = {}
  gates.forEach((g) => { m[g.id] = g.defaultEnabled })
  return m
}

// A platform is disqualified when it fails any gate the user has enabled.
export function failedEnabledGates(platform: Platform, gates: Gate[], enabledGates: Record<string, boolean>): Gate[] {
  return gates.filter((g) => enabledGates[g.id] && platform.gates?.[g.id]?.pass === false)
}

// Weights for a preset: listed criteria take the preset value, the rest their default.
export function presetWeights(preset: WeightPreset, criteria: Criterion[]): Record<number, number> {
  const w: Record<number, number> = {}
  criteria.forEach((c) => { w[c.id] = preset.weights[String(c.id)] ?? c.defaultWeight })
  return w
}

function computeRankings(
  platforms: Platform[],
  criteria: Criterion[],
  weights: Record<number, number>,
  variantSelections: Record<number, string>,
  pricingScores: Record<string, number>,
  sortCriterionId: number | null = null,
): RankedPlatform[] {
  const scored = platforms.map((p) => {
    const effectiveScores = criteria.map((c, i) => getEffectiveScore(p, c, i, variantSelections, pricingScores))
    let weightedScore = 0
    let maxPossible = 0
    criteria.forEach((c, i) => {
      const w = weights[c.id] ?? c.defaultWeight
      weightedScore += effectiveScores[i] * w
      maxPossible += 3 * w
    })
    const percentage = maxPossible > 0 ? (weightedScore / maxPossible) * 100 : 0
    return { ...p, effectiveScores, weightedScore, maxPossible, percentage, rank: 0, defaultRank: 0, rankDelta: 0 }
  })

  // Disqualified platforms always sort after qualified ones, ranked by score within each group.
  const disqualificationAwareSort = (a: { weightedScore: number; disqualified?: boolean }, b: { weightedScore: number; disqualified?: boolean }) => {
    if (!!a.disqualified !== !!b.disqualified) return a.disqualified ? 1 : -1
    return b.weightedScore - a.weightedScore
  }

  scored.sort(disqualificationAwareSort)
  scored.forEach((p, i) => { p.rank = i + 1 })

  // Compute default rankings for delta
  const defaultScored = platforms.map((p) => {
    const effectiveScores = criteria.map((c, i) => getEffectiveScore(p, c, i, variantSelections, pricingScores))
    let ws = 0
    criteria.forEach((c, i) => { ws += effectiveScores[i] * c.defaultWeight })
    return { id: p.id, weightedScore: ws, disqualified: p.disqualified }
  })
  defaultScored.sort(disqualificationAwareSort)
  const defaultRankMap: Record<string, number> = {}
  defaultScored.forEach((p, i) => { defaultRankMap[p.id] = i + 1 })

  scored.forEach((p) => {
    p.defaultRank = defaultRankMap[p.id]
    p.rankDelta = p.defaultRank - p.rank // positive = moved up
  })

  // Sort-by-criterion view: order by that one score (weighted total breaks ties) and give
  // equal scores the same rank. Rank deltas compare against the weighted ranking, so drop them.
  const sortIndex = sortCriterionId === null ? -1 : criteria.findIndex((c) => c.id === sortCriterionId)
  if (sortIndex >= 0) {
    scored.sort((a, b) => {
      if (!!a.disqualified !== !!b.disqualified) return a.disqualified ? 1 : -1
      const diff = b.effectiveScores[sortIndex] - a.effectiveScores[sortIndex]
      return diff !== 0 ? diff : b.weightedScore - a.weightedScore
    })
    scored.forEach((p, i) => {
      const prev = scored[i - 1]
      const tied = prev && !!prev.disqualified === !!p.disqualified
        && prev.effectiveScores[sortIndex] === p.effectiveScores[sortIndex]
      p.rank = tied ? prev.rank : i + 1
      p.rankDelta = 0
    })
  }

  return scored
}

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

function ScoreIndicator({ score, label }: { score: number; label: string }) {
  const Icon = SCORE_ICONS[score]
  return (
    <span className={`inline-flex items-center gap-1 ${SCORE_COLORS[score]}`}>
      <Icon size={14} />
      <span className="text-xs">{label}</span>
    </span>
  )
}

function ScoreCell({
  score,
  criterionName,
  rationale,
  scoreLabel,
  isHighlighted,
}: {
  score: number
  criterionName: string
  rationale: string
  scoreLabel: string
  isHighlighted: boolean
}) {
  return (
    <div className="tooltip-trigger">
      <div
        className={`
          w-7 h-7 rounded-md flex items-center justify-center text-xs font-semibold
          transition-all duration-200
          ${SCORE_BG[score]} text-white
          ${isHighlighted ? 'ring-2 ring-accent-light scale-110' : 'opacity-80 hover:opacity-100 hover:scale-105'}
        `}
      >
        {score}
      </div>
      <div className="tooltip-content">
        <div className="bg-slate-900 dark:bg-slate-800 text-white text-xs rounded-lg px-3 py-2 shadow-xl max-w-xs whitespace-normal">
          <div className="font-semibold mb-1">{criterionName}</div>
          <ScoreIndicator score={score} label={scoreLabel} />
          <div className="mt-1.5 text-slate-300 leading-relaxed">{rationale}</div>
        </div>
      </div>
    </div>
  )
}

function WeightSlider({
  criterion,
  weight,
  onChange,
  isHovered,
  onHover,
  onLeave,
  isSorted,
  onToggleSort,
}: {
  criterion: Criterion
  weight: number
  onChange: (id: number, w: number) => void
  isHovered: boolean
  onHover: () => void
  onLeave: () => void
  isSorted: boolean
  onToggleSort: () => void
}) {
  const isChanged = weight !== criterion.defaultWeight
  const [showInfo, setShowInfo] = useState(false)

  return (
    <div
      className={`
        px-3 py-2 rounded-lg transition-colors duration-150
        ${isHovered || isSorted ? 'bg-accent/10 dark:bg-accent-light/10' : 'hover:bg-surface-hover dark:hover:bg-surface-hover-dark'}
      `}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
    >
      <div className="flex items-center justify-between mb-1">
        <span className="flex items-center gap-1 min-w-0 mr-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">
            {criterion.short}
          </span>
          <button
            type="button"
            onClick={() => setShowInfo((v) => !v)}
            title={`${criterion.name}: ${criterion.description}`}
            aria-label={`About ${criterion.name}`}
            aria-expanded={showInfo}
            className="shrink-0 text-slate-400 hover:text-accent dark:text-slate-500 dark:hover:text-accent-light"
          >
            <Info size={11} />
          </button>
          <button
            type="button"
            onClick={onToggleSort}
            title={isSorted ? 'Back to weighted ranking' : `Rank platforms by ${criterion.short}`}
            aria-label={isSorted ? 'Back to weighted ranking' : `Rank platforms by ${criterion.name}`}
            aria-pressed={isSorted}
            className={`shrink-0 ${isSorted ? 'text-accent dark:text-accent-light' : 'text-slate-400 hover:text-accent dark:text-slate-500 dark:hover:text-accent-light'}`}
          >
            {isSorted ? <ArrowDownWideNarrow size={11} /> : <ArrowUpDown size={11} />}
          </button>
        </span>
        <div className="flex items-center gap-1.5">
          {isChanged && (
            <span className="text-[10px] text-accent dark:text-accent-light font-mono">
              was {criterion.defaultWeight}
            </span>
          )}
          <span className={`
            text-sm font-bold font-mono min-w-[1.25rem] text-center
            ${weight === 0 ? 'text-slate-400' : 'text-slate-900 dark:text-white'}
          `}>
            {weight}
          </span>
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={criterion.maxWeight}
        step={1}
        value={weight}
        onChange={(e) => onChange(criterion.id, parseInt(e.target.value))}
        className="w-full"
      />
      {showInfo && (
        <p className="mt-0.5 text-[10px] leading-snug text-slate-400 dark:text-slate-500">
          {criterion.description}
        </p>
      )}
    </div>
  )
}

function VariantSelectors({
  criteria,
  variantSelections,
  onVariantChange,
}: {
  criteria: Criterion[]
  variantSelections: Record<number, string>
  onVariantChange: (criterionId: number, variantId: string) => void
}) {
  const variantCriteria = criteria.filter((c) => c.variants && c.variants.length > 0)
  if (variantCriteria.length === 0) return null

  return (
    <div className="px-4 py-3 border-b border-border dark:border-border-dark space-y-2">
      <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
        Score by variant
      </div>
      {variantCriteria.map((c) => (
        <label key={c.id} className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-600 dark:text-slate-300 font-semibold">{c.short}</span>
          <select
            value={variantSelections[c.id] ?? c.defaultVariant ?? ''}
            onChange={(e) => onVariantChange(c.id, e.target.value)}
            className="w-32 shrink-0 text-xs font-mono rounded-md border border-border dark:border-border-dark bg-surface dark:bg-surface-dark text-slate-700 dark:text-slate-200 px-1.5 py-1"
          >
            {c.variants!.map((v) => (
              <option key={v.id} value={v.id}>{v.label}</option>
            ))}
          </select>
        </label>
      ))}
    </div>
  )
}

function Sidebar({
  data,
  weights,
  onChange,
  onReset,
  hoveredCriterion,
  onHoverCriterion,
  collapsed,
  onToggleCollapse,
  variantSelections,
  onVariantChange,
  showDisqualified,
  onToggleShowDisqualified,
  sortCriterion,
  onToggleSort,
  enabledGates,
  onToggleGate,
  onApplyPreset,
  isSheet = false,
}: {
  data: EvalData
  weights: Record<number, number>
  onChange: (id: number, w: number) => void
  onReset: () => void
  hoveredCriterion: number | null
  onHoverCriterion: (id: number | null) => void
  collapsed: boolean
  onToggleCollapse: () => void
  variantSelections: Record<number, string>
  onVariantChange: (criterionId: number, variantId: string) => void
  showDisqualified: boolean
  onToggleShowDisqualified: () => void
  sortCriterion: number | null
  onToggleSort: (id: number) => void
  enabledGates: Record<string, boolean>
  onToggleGate: (id: string) => void
  onApplyPreset: (preset: WeightPreset) => void
  isSheet?: boolean
}) {
  const grouped = useMemo(() => {
    const g: Record<string, Criterion[]> = {}
    data.criteria.forEach((c) => {
      if (!g[c.category]) g[c.category] = []
      g[c.category].push(c)
    })
    return g
  }, [data.criteria])

  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {}
    CATEGORY_ORDER.forEach((cat) => { initial[cat] = true })
    return initial
  })

  const toggleGroup = useCallback((cat: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [cat]: !prev[cat] }))
  }, [])

  const hasChanges = data.criteria.some((c) => (weights[c.id] ?? c.defaultWeight) !== c.defaultWeight)

  if (!isSheet && collapsed) {
    return (
      <div className="w-12 shrink-0 border-r border-border dark:border-border-dark bg-surface-raised dark:bg-surface-raised-dark flex flex-col items-center pt-4">
        <button
          onClick={onToggleCollapse}
          className="p-2 rounded-lg hover:bg-surface-hover dark:hover:bg-surface-hover-dark text-slate-500"
          title="Expand sidebar"
        >
          <ChevronRight size={16} />
        </button>
      </div>
    )
  }

  const sidebarContent = (
    <>
      {!isSheet && (
        <div className="p-4 border-b border-border dark:border-border-dark">
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white tracking-wide uppercase">
              Criteria Weights
            </h2>
            <button
              onClick={onToggleCollapse}
              className="p-1 rounded hover:bg-surface-hover dark:hover:bg-surface-hover-dark text-slate-400"
            >
              <ChevronDown size={14} className="rotate-90" />
            </button>
          </div>
          {hasChanges && (
            <button
              onClick={onReset}
              className="flex items-center gap-1.5 text-xs text-accent dark:text-accent-light hover:underline"
            >
              <RotateCcw size={12} />
              Reset to defaults
            </button>
          )}
        </div>
      )}

      {isSheet && hasChanges && (
        <div className="px-4 pt-3">
          <button
            onClick={onReset}
            className="flex items-center gap-1.5 text-xs text-accent dark:text-accent-light hover:underline"
          >
            <RotateCcw size={12} />
            Reset to defaults
          </button>
        </div>
      )}

      <VariantSelectors
        criteria={data.criteria}
        variantSelections={variantSelections}
        onVariantChange={onVariantChange}
      />

      <div className="px-4 py-3 border-b border-border dark:border-border-dark">
        <button
          onClick={onToggleShowDisqualified}
          className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300"
        >
          {showDisqualified ? <Eye size={13} /> : <EyeOff size={13} />}
          <span className="font-semibold">Show disqualified</span>
          <span
            className={`ml-auto inline-flex items-center w-8 h-[18px] rounded-full transition-colors ${showDisqualified ? 'bg-accent dark:bg-accent-light' : 'bg-slate-300 dark:bg-slate-700'}`}
          >
            <span
              className={`w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${showDisqualified ? 'translate-x-4' : 'translate-x-0.5'}`}
            />
          </span>
        </button>
      </div>

      {data.presets && data.presets.length > 0 && (
        <div className="px-4 py-3 border-b border-border dark:border-border-dark">
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-2">
            Weight presets
          </div>
          <div className="flex flex-wrap gap-1.5">
            {data.presets.map((preset) => {
              const pw = presetWeights(preset, data.criteria)
              const active = data.criteria.every((c) => (weights[c.id] ?? c.defaultWeight) === pw[c.id])
              return (
                <button
                  key={preset.id}
                  onClick={() => onApplyPreset(preset)}
                  title={preset.description}
                  aria-pressed={active}
                  className={`text-[11px] font-semibold px-2 py-1 rounded-md border transition-colors ${
                    active
                      ? 'border-accent dark:border-accent-light bg-accent/10 dark:bg-accent-light/10 text-accent dark:text-accent-light'
                      : 'border-border dark:border-border-dark text-slate-600 dark:text-slate-300 hover:border-accent/40 dark:hover:border-accent-light/40'
                  }`}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {data.gates.length > 0 && (
        <div className="px-4 py-3 border-b border-border dark:border-border-dark">
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1">
            Gates
          </div>
          <p className="text-[10px] text-slate-400 dark:text-slate-500 mb-2 leading-snug">
            Failing an enabled gate disqualifies a platform.
          </p>
          <div className="space-y-1">
            {data.gates.map((g) => {
              const on = !!enabledGates[g.id]
              return (
                <button
                  key={g.id}
                  onClick={() => onToggleGate(g.id)}
                  role="switch"
                  aria-checked={on}
                  title={g.description ?? g.label}
                  className="flex items-start gap-2 w-full text-left text-xs text-slate-600 dark:text-slate-300"
                >
                  <span className="font-mono text-[10px] text-slate-400 mt-0.5 w-5 shrink-0">{g.id}</span>
                  <span className="flex-1 leading-snug">{g.label}</span>
                  <span
                    className={`mt-0.5 shrink-0 inline-flex items-center w-8 h-[18px] rounded-full transition-colors ${on ? 'bg-accent dark:bg-accent-light' : 'bg-slate-300 dark:bg-slate-700'}`}
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-4' : 'translate-x-0.5'}`}
                    />
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className={`${isSheet ? '' : 'flex-1 overflow-y-auto'} p-2 space-y-4`}>
        {CATEGORY_ORDER.map((cat) => {
          const criteria = grouped[cat]
          if (!criteria) return null
          const catInfo = data.categories[cat]
          return (
            <div key={cat}>
              <button
                onClick={() => toggleGroup(cat)}
                className="flex items-center gap-2 px-3 mb-2 w-full group cursor-pointer"
              >
                <ChevronRight
                  size={12}
                  className={`text-slate-400 transition-transform duration-200 ${collapsedGroups[cat] ? '' : 'rotate-90'}`}
                />
                <div
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: catInfo.color }}
                />
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-300 transition-colors">
                  {catInfo.label}
                </span>
                <span className="text-[10px] text-slate-400 dark:text-slate-500 ml-auto">
                  {criteria.length}
                </span>
              </button>
              {!collapsedGroups[cat] && (
                <div className="space-y-0.5">
                  {criteria.map((c) => (
                    <WeightSlider
                      key={c.id}
                      criterion={c}
                      weight={weights[c.id] ?? c.defaultWeight}
                      onChange={onChange}
                      isHovered={hoveredCriterion === c.id}
                      onHover={() => onHoverCriterion(c.id)}
                      onLeave={() => onHoverCriterion(null)}
                      isSorted={sortCriterion === c.id}
                      onToggleSort={() => onToggleSort(c.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )

  if (isSheet) return sidebarContent

  return (
    <aside className="w-72 shrink-0 border-r border-border dark:border-border-dark bg-surface-raised dark:bg-surface-raised-dark flex flex-col overflow-hidden">
      {sidebarContent}
    </aside>
  )
}

function DisqualifiedBadge({ platform, gates, enabledGates }: { platform: RankedPlatform; gates: Gate[]; enabledGates: Record<string, boolean> }) {
  const failedLabels = failedEnabledGates(platform, gates, enabledGates).map((g) => g.label)

  // Tooltip is left-anchored: the badge sits near the row's left edge, so a centred one gets squeezed.
  return (
    <div className="tooltip-trigger">
      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
        <Ban size={10} />
        Disqualified
      </span>
      {failedLabels.length > 0 && (
        <div className="tooltip-content" style={{ left: 0, transform: 'none' }}>
          <div className="bg-slate-900 dark:bg-slate-800 text-white text-xs rounded-lg px-3 py-2 shadow-xl w-64 whitespace-normal">
            <div className="font-semibold mb-1">Failed gates</div>
            <ul className="list-disc list-inside text-slate-300">
              {failedLabels.map((label) => <li key={label}>{label}</li>)}
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}

function IncidentsSection({ platform }: { platform: RankedPlatform }) {
  if (!platform.incidents || platform.incidents.length === 0) return null
  return (
    <div className="mb-3">
      <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
        Incidents
        <span className="ml-1.5 normal-case tracking-normal font-normal text-slate-400 dark:text-slate-500">
          (shown for context, not scored)
        </span>
      </div>
      <div className="space-y-1.5">
        {platform.incidents.map((inc) => (
          <div
            key={`${inc.date}-${inc.title}`}
            className="flex items-start gap-2 p-2 rounded-lg text-xs bg-red-50 dark:bg-red-950/30"
          >
            <AlertCircle size={14} className="shrink-0 mt-0.5 text-score-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-semibold text-slate-700 dark:text-slate-200">{inc.title}</span>
                <span className="text-slate-400 font-mono text-[10px]">{inc.date}</span>
              </div>
              <div className="text-slate-500 dark:text-slate-400 leading-relaxed mt-0.5 space-y-0.5">
                <div><span className="font-semibold">Status:</span> {inc.status}{inc.duration ? ` · ${inc.duration}` : ''}</div>
                <div><span className="font-semibold">Scope:</span> {inc.scope}</div>
                <div>
                  <span className="font-semibold">Communication:</span> {inc.communication}
                  {[inc.url, ...(inc.sources ?? []).filter((s) => s !== inc.url)].map((src, i) => (
                    <a
                      key={src}
                      href={src}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-0.5 ml-1 text-accent dark:text-accent-light hover:underline"
                    >
                      <LinkIcon size={9} />
                      {i === 0 ? 'source' : `source ${i + 1}`}
                    </a>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function GatesSection({ platform, gates, enabledGates }: { platform: RankedPlatform; gates: Gate[]; enabledGates: Record<string, boolean> }) {
  if (!platform.gates) return null
  return (
    <div className="mb-3">
      <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
        Gates
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {gates.map((g) => {
          const result = platform.gates?.[g.id]
          if (!result) return null
          return (
            <div
              key={g.id}
              className="flex items-start gap-2 p-2 rounded-lg text-xs bg-slate-50 dark:bg-slate-800/50"
            >
              {result.pass
                ? <CheckCircle size={14} className="shrink-0 mt-0.5 text-score-3" />
                : <XCircle size={14} className="shrink-0 mt-0.5 text-score-0" />}
              <div className="min-w-0">
                <span className="font-semibold text-slate-700 dark:text-slate-200">{g.label}</span>
                {!enabledGates[g.id] && (
                  <span className="ml-1.5 text-[10px] text-slate-400 dark:text-slate-500">(gate off: advisory)</span>
                )}
                <div className="text-slate-500 dark:text-slate-400 leading-relaxed mt-0.5">
                  {result.evidence}
                  {result.url && (
                    <a
                      href={result.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-0.5 ml-1 text-accent dark:text-accent-light hover:underline"
                    >
                      <LinkIcon size={9} />
                      source
                    </a>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function PlatformRow({
  platform,
  criteria,
  weights,
  scoreLabels,
  gates,
  enabledGates,
  variantSelections,
  pricingResult,
  hoveredCriterion,
  onHoverCriterion,
  sortCriterion,
  animDelay,
  expanded,
  onToggle,
}: {
  platform: RankedPlatform
  criteria: Criterion[]
  weights: Record<number, number>
  scoreLabels: string[]
  gates: Gate[]
  enabledGates: Record<string, boolean>
  variantSelections: Record<number, string>
  pricingResult: PricingResult | undefined
  hoveredCriterion: number | null
  onHoverCriterion: (id: number | null) => void
  sortCriterion: number | null
  animDelay: number
  expanded: boolean
  onToggle: () => void
}) {
  const Icon = ICON_MAP[platform.icon] || Cloud
  const pctWidth = Math.max(2, platform.percentage)

  return (
    <div
      id={`platform-${platform.id}`}
      className="platform-row scroll-mt-4"
      style={{ animationDelay: `${animDelay}ms` }}
    >
      <div
        className={`
          rounded-xl border transition-all duration-200 cursor-pointer
          ${expanded
            ? 'border-accent/30 dark:border-accent-light/30 bg-surface-raised dark:bg-surface-raised-dark shadow-lg'
            : 'border-border dark:border-border-dark bg-surface-raised dark:bg-surface-raised-dark hover:shadow-md hover:border-accent/20 dark:hover:border-accent-light/20'
          }
        `}
        onClick={onToggle}
      >
        {/* Main row */}
        <div className="p-3 space-y-2 md:p-4 md:space-y-3">
          {/* Top line: rank, name, score bar */}
          <div className="flex flex-wrap md:flex-nowrap items-center gap-2 md:gap-4">
            {/* Rank */}
            <div className="w-8 text-center shrink-0">
              {platform.rank === 1 ? (
                <Trophy size={20} className="text-amber-400 mx-auto" />
              ) : (
                <span className="text-lg font-display font-black text-slate-400 dark:text-slate-500">
                  {platform.rank}
                </span>
              )}
            </div>

            {/* Platform info */}
            <div className="flex items-center gap-3 flex-1 md:w-48 md:shrink-0 md:flex-none min-w-0">
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                style={{ backgroundColor: platform.color + '18' }}
              >
                <Icon size={18} style={{ color: platform.color }} />
              </div>
              <div className="min-w-0">
                <a
                  href={platform.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="font-display font-bold text-sm text-slate-900 dark:text-white hover:text-accent dark:hover:text-accent-light transition-colors inline-flex max-w-full items-center gap-1 group/link"
                  title={platform.name}
                >
                  <span className="truncate">{platform.name}</span>
                  <ExternalLink size={10} className="opacity-0 group-hover/link:opacity-100 transition-opacity shrink-0" />
                </a>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {platform.disqualified && <DisqualifiedBadge platform={platform} gates={gates} enabledGates={enabledGates} />}
                  {platform.rankDelta !== 0 && (
                    <span className={`flex items-center text-[10px] ${platform.rankDelta > 0 ? 'text-score-3' : 'text-score-0'}`}>
                      {platform.rankDelta > 0 ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
                      {Math.abs(platform.rankDelta)}
                    </span>
                  )}
                  {platform.rankDelta === 0 && sortCriterion === null && (
                    <span className="flex items-center text-[10px] text-slate-400">
                      <Minus size={10} />
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Percentage + chevron on mobile (shown inline with name row) */}
            <div className="flex items-center gap-2 md:hidden shrink-0">
              <span className="text-sm font-bold font-mono" style={{ color: platform.color }}>
                {platform.percentage.toFixed(0)}%
              </span>
              <ChevronDown
                size={16}
                className={`text-slate-400 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
              />
            </div>

            {/* Score bar */}
            <div className="w-full md:w-auto md:flex-1 min-w-0">
              <div className="hidden md:flex items-baseline gap-2 mb-1.5">
                <span className="text-xl font-display font-black text-slate-900 dark:text-white">
                  {platform.weightedScore}
                </span>
                <span className="text-xs text-slate-400 dark:text-slate-500 font-mono">
                  / {platform.maxPossible}
                </span>
                <span className="text-sm font-bold font-mono ml-auto" style={{ color: platform.color }}>
                  {platform.percentage.toFixed(0)}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500 ease-out"
                  style={{
                    width: `${pctWidth}%`,
                    background: `linear-gradient(90deg, ${platform.color}88, ${platform.color})`,
                  }}
                />
              </div>
            </div>

            {/* Expand chevron — desktop only (mobile chevron is next to name) */}
            <ChevronDown
              size={16}
              className={`hidden md:block shrink-0 text-slate-400 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
            />
          </div>

          {/* Bottom line: score heatmap */}
          <div className="hidden lg:flex items-center gap-1 pl-12">
            {criteria.map((c, i) => (
              <div
                key={c.id}
                onMouseEnter={() => onHoverCriterion(c.id)}
                onMouseLeave={() => onHoverCriterion(null)}
              >
                <ScoreCell
                  score={platform.effectiveScores[i]}
                  criterionName={c.name}
                  rationale={c.id === PRICING_CRITERION_ID ? (pricingRationale(pricingResult) ?? platform.rationales[i]) : platform.rationales[i]}
                  scoreLabel={scoreLabels[platform.effectiveScores[i]]}
                  isHighlighted={hoveredCriterion === c.id || sortCriterion === c.id}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Expanded detail */}
        {expanded && (
          <div className="px-4 pb-4 border-t border-border dark:border-border-dark pt-3">
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3 italic">
              {platform.tagline}
            </p>

            <GatesSection platform={platform} gates={gates} enabledGates={enabledGates} />

            <IncidentsSection platform={platform} />

            {/* Full score breakdown — visible on all screens when expanded */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
              {criteria.map((c, i) => {
                const w = weights[c.id] ?? c.defaultWeight
                const score = platform.effectiveScores[i]
                const Icon = SCORE_ICONS[score]
                const variantLabel = c.variants
                  ? c.variants.find((v) => v.id === (variantSelections[c.id] ?? c.defaultVariant))?.label
                  : null
                const rationale = c.id === PRICING_CRITERION_ID
                  ? (pricingRationale(pricingResult) ?? platform.rationales[i])
                  : platform.rationales[i]
                return (
                  <div
                    key={c.id}
                    className={`
                      flex items-start gap-2 p-2 rounded-lg text-xs
                      ${hoveredCriterion === c.id || sortCriterion === c.id ? 'bg-accent/10 dark:bg-accent-light/10' : 'bg-slate-50 dark:bg-slate-800/50'}
                    `}
                    onMouseEnter={() => onHoverCriterion(c.id)}
                    onMouseLeave={() => onHoverCriterion(null)}
                  >
                    <Icon size={14} className={`shrink-0 mt-0.5 ${SCORE_COLORS[score]}`} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">{c.short}</span>
                        {variantLabel && (
                          <span className="text-slate-400 dark:text-slate-500 text-[10px]">({variantLabel})</span>
                        )}
                        <span className="text-slate-400 font-mono">
                          {score}x{w}={score * w}
                        </span>
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 leading-relaxed mt-0.5">
                        {rationale}
                        {platform.sources?.[String(c.id)] && (
                          <a
                            href={platform.sources[String(c.id)]}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-0.5 ml-1 text-accent dark:text-accent-light hover:underline"
                          >
                            <LinkIcon size={9} />
                            source
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

export default function App() {
  const [data, setData] = useState<EvalData | null>(null)
  const [weights, setWeights] = useState<Record<number, number>>({})
  const [variantSelections, setVariantSelections] = useState<Record<number, string>>({})
  const [showDisqualified, setShowDisqualified] = useState(true)
  const [enabledGates, setEnabledGates] = useState<Record<string, boolean>>({})
  const [pricingInputs, setPricingInputs] = useState<PricingInputs>({ users: 0, resources: 0, runs: 0, stacks: 0 })
  const [darkMode, setDarkMode] = useState(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches
  )
  const [hoveredCriterion, setHoveredCriterion] = useState<number | null>(null)
  const [sortCriterion, setSortCriterion] = useState<number | null>(null)
  const [billingMode, setBillingMode] = useState<BillingMode>('annual')
  const [expandedPlatform, setExpandedPlatform] = useState<string | null>(null)
  const [scrollTarget, setScrollTarget] = useState<string | null>(null)
  // Short viewports (phones in landscape) start with the weights sidebar collapsed.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => window.matchMedia('(max-height: 500px)').matches)
  const [activeTab, setActiveTab] = useState<'eval' | 'pricing' | 'versus'>(tabFromHash)
  const [versusSelection, setVersusSelection] = useState<[string, string] | null>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [weightsSheetOpen, setWeightsSheetOpen] = useState(false)

  // Load data
  useEffect(() => {
    fetch('/evaluation.json')
      .then((r) => r.json())
      .then((d: EvalData) => {
        setData(d)
        const w: Record<number, number> = {}
        d.criteria.forEach((c) => { w[c.id] = c.defaultWeight })
        setWeights(w)

        const vs: Record<number, string> = {}
        d.criteria.forEach((c) => {
          if (c.variants && c.defaultVariant) vs[c.id] = c.defaultVariant
        })
        setVariantSelections(vs)

        const sliderDefaults = {} as PricingInputs
        Object.entries(d.pricing.sliders).forEach(([key, cfg]) => {
          sliderDefaults[key as keyof PricingInputs] = cfg.default
        })
        setPricingInputs(sliderDefaults)

        const params = new URLSearchParams(window.location.search)
        d.criteria.forEach((c) => {
          const wv = readIntParam(params, paramKey(c), 0, c.maxWeight)
          if (wv !== null) w[c.id] = wv
          const vv = params.get(paramKey(c))
          if (c.variants && vv && c.variants.some((v) => v.id === vv)) vs[c.id] = vv
        })
        PRICING_KEYS.forEach((key) => {
          const cfg = d.pricing.sliders[key]
          const v = cfg ? readIntParam(params, key, cfg.min, cfg.max) : null
          if (v !== null) sliderDefaults[key] = v
        })
        if (params.get('dq') === '0') setShowDisqualified(false)
        // ?gates=G1,G2 lists exactly the enabled gates; 'none' disables all.
        const gatesParam = params.get('gates')
        const eg = defaultEnabledGates(d.gates)
        if (gatesParam !== null) {
          const ids = gatesParam === 'none' ? [] : gatesParam.split(',').map((x) => x.trim().toUpperCase())
          d.gates.forEach((g) => { eg[g.id] = ids.includes(g.id) })
        }
        setEnabledGates(eg)
        if (params.get('billing') === 'monthly') setBillingMode('monthly')
        const vsParam = params.get('vs')
        if (vsParam) {
          const [rawLeft, rawRight] = vsParam.split(',')
          const left = rawLeft ? resolvePlatformId(rawLeft, d.platforms) : null
          const right = rawRight ? resolvePlatformId(rawRight, d.platforms) : null
          if (left && right && left !== right) setVersusSelection([left, right])
        }
        const sortParam = params.get('sort')
        const sortTarget = sortParam ? d.criteria.find((c) => paramKey(c) === sortParam) : undefined
        if (sortTarget) setSortCriterion(sortTarget.id)
        const openParam = params.get('open') ?? hashPlatform()
        if (openParam) setScrollTarget(openParam)
        setWeights({ ...w })
        setVariantSelections({ ...vs })
        setPricingInputs({ ...sliderDefaults })
      })
  }, [])

  // Keep the tab in sync with back/forward navigation between #pricing and #evaluation.
  useEffect(() => {
    const onHashChange = () => {
      setActiveTab(tabFromHash())
      const target = hashPlatform()
      if (target) setScrollTarget(target)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  // Resolve a requested platform once data is rendered: expand it, reveal it if hidden, and scroll to it.
  useEffect(() => {
    if (!data || !scrollTarget) return
    const id = resolvePlatformId(scrollTarget, data.platforms)
    setScrollTarget(null)
    if (!id) return
    setExpandedPlatform(id)
    if (data.platforms.some((p) => p.id === id && failedEnabledGates(p, data.gates, enabledGates).length > 0)) setShowDisqualified(true)
    const elementId = `${activeTab === 'pricing' ? 'pricing' : 'platform'}-${id}`
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.getElementById(elementId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }))
  }, [data, scrollTarget, activeTab])

  // Mirror non-default state into the URL so any view can be shared.
  useEffect(() => {
    if (!data) return
    const params = new URLSearchParams()
    data.criteria.forEach((c) => {
      if (c.variants) {
        const v = variantSelections[c.id]
        if (v && v !== c.defaultVariant) params.set(paramKey(c), v)
      } else if (weights[c.id] !== undefined && weights[c.id] !== c.defaultWeight) {
        params.set(paramKey(c), String(weights[c.id]))
      }
    })
    PRICING_KEYS.forEach((key) => {
      const cfg = data.pricing.sliders[key]
      if (cfg && pricingInputs[key] !== cfg.default) params.set(key, String(pricingInputs[key]))
    })
    if (!showDisqualified) params.set('dq', '0')
    if (data.gates.some((g) => !!enabledGates[g.id] !== g.defaultEnabled)) {
      const on = data.gates.filter((g) => enabledGates[g.id]).map((g) => g.id)
      params.set('gates', on.length ? on.join(',') : 'none')
    }
    if (billingMode === 'monthly') params.set('billing', 'monthly')
    const sortTarget = data.criteria.find((c) => c.id === sortCriterion)
    if (sortTarget) params.set('sort', paramKey(sortTarget))
    if (expandedPlatform) params.set('open', expandedPlatform)
    if (versusSelection) params.set('vs', `${versusSelection[0]},${versusSelection[1]}`)
    const query = params.toString()
    const hash = activeTab === 'pricing' ? '#pricing' : activeTab === 'versus' ? '#versus' : ''
    const url = `${window.location.pathname}${query ? `?${query}` : ''}${hash}`
    if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(null, '', url)
    }
  }, [data, weights, variantSelections, pricingInputs, showDisqualified, enabledGates, sortCriterion, billingMode, expandedPlatform, versusSelection, activeTab])

  // Sync dark mode class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
  }, [darkMode])

  const handleWeightChange = useCallback((id: number, w: number) => {
    setWeights((prev) => ({ ...prev, [id]: w }))
  }, [])

  const handleReset = useCallback(() => {
    if (!data) return
    const w: Record<number, number> = {}
    data.criteria.forEach((c) => { w[c.id] = c.defaultWeight })
    setWeights(w)
  }, [data])

  const handleToggleGate = useCallback((id: string) => {
    setEnabledGates((prev) => ({ ...prev, [id]: !prev[id] }))
  }, [])

  const handleApplyPreset = useCallback((preset: WeightPreset) => {
    if (!data) return
    setWeights(presetWeights(preset, data.criteria))
  }, [data])

  const handleVariantChange = useCallback((criterionId: number, variantId: string) => {
    setVariantSelections((prev) => ({ ...prev, [criterionId]: variantId }))
  }, [])

  const handlePricingInputChange = useCallback((key: keyof PricingInputs, value: number) => {
    setPricingInputs((prev) => ({ ...prev, [key]: value }))
  }, [])

  // Pricing results at the current calculator inputs, shared between the Evaluation
  // and Pricing tabs so criterion 8 (Pricing suitability) reflects live slider state.
  const pricingResults = useMemo(() => {
    if (!data) return []
    return computeAllPricingResults(data.pricing, data.platforms, pricingInputs, billingMode)
  }, [data, pricingInputs, billingMode])

  const pricingResultByPlatform = useMemo(() => {
    const map: Record<string, PricingResult> = {}
    pricingResults.forEach((r) => { map[r.platformId] = r })
    return map
  }, [pricingResults])

  const pricingScoreByPlatform = useMemo(() => {
    if (!data) return {}
    const map: Record<string, number> = {}
    pricingResults.forEach((r) => { map[r.platformId] = computePricingScore(data.pricing.pricingScore, r) })
    return map
  }, [data, pricingResults])

  // evaluation.json carries no disqualified flag: it follows from the gates the user has enabled.
  const evalData = useMemo<EvalData | null>(() => {
    if (!data) return null
    return {
      ...data,
      platforms: data.platforms.map((p) => ({
        ...p,
        disqualified: failedEnabledGates(p, data.gates, enabledGates).length > 0,
      })),
    }
  }, [data, enabledGates])

  const ranked = useMemo(() => {
    if (!evalData) return []
    return computeRankings(evalData.platforms, evalData.criteria, weights, variantSelections, pricingScoreByPlatform, sortCriterion)
  }, [evalData, weights, variantSelections, pricingScoreByPlatform, sortCriterion])

  const handleToggleSort = useCallback((id: number) => {
    setSortCriterion((prev) => (prev === id ? null : id))
  }, [])

  // Default to #1 vs #2 of the current weighted ranking until the user picks explicitly.
  const versusPair = useMemo<[string, string]>(() => {
    if (versusSelection) return versusSelection
    return ranked.length >= 2 ? [ranked[0].id, ranked[1].id] : ['', '']
  }, [versusSelection, ranked])

  const visibleRanked = useMemo(
    () => ranked.filter((p) => showDisqualified || !p.disqualified),
    [ranked, showDisqualified],
  )

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface dark:bg-surface-dark">
        <div className="text-slate-500 font-mono text-sm animate-pulse">Loading evaluation data...</div>
      </div>
    )
  }

  const totalWeight = data.criteria.reduce((sum, c) => sum + (weights[c.id] ?? c.defaultWeight), 0)
  const defaultTotalWeight = data.criteria.reduce((sum, c) => sum + c.defaultWeight, 0)
  const hasChanges = totalWeight !== defaultTotalWeight ||
    data.criteria.some((c) => (weights[c.id] ?? c.defaultWeight) !== c.defaultWeight)

  return (
    <div className={`min-h-screen flex flex-col overflow-x-hidden bg-surface dark:bg-surface-dark text-slate-900 dark:text-slate-100 transition-colors duration-300`}>
      {/* Header */}
      <header className="shrink-0 border-b border-border dark:border-border-dark bg-surface-raised dark:bg-surface-raised-dark px-4 md:px-6 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 md:gap-3">
            <h1 className="font-display font-black text-xl tracking-tight">
              <span className="text-accent dark:text-accent-light">tacos</span>
              <span className="text-slate-400 font-semibold">.guru</span>
            </h1>

            {/* Tabs */}
            <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg p-0.5 ml-1 md:ml-2">
              <button
                onClick={() => setActiveTab('eval')}
                title="Evaluation"
                aria-label="Evaluation"
                className={`px-2 md:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                  activeTab === 'eval'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                <Info size={12} />
                <span className="hidden sm:inline">Evaluation</span>
              </button>
              <button
                onClick={() => setActiveTab('pricing')}
                title="Pricing"
                aria-label="Pricing"
                className={`px-2 md:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                  activeTab === 'pricing'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                <DollarSign size={12} />
                <span className="hidden sm:inline">Pricing</span>
              </button>
              <button
                onClick={() => setActiveTab('versus')}
                title="Versus"
                aria-label="Versus"
                className={`px-2 md:px-3 py-1.5 rounded-md text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                  activeTab === 'versus'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                <Swords size={12} />
                <span className="hidden sm:inline">Versus</span>
              </button>
            </div>
          </div>

          {/* Desktop actions */}
          <div className="hidden md:flex items-center gap-2">
            {hasChanges && (
              <span className="text-xs font-mono px-2 py-1 rounded-md bg-accent/10 dark:bg-accent-light/10 text-accent dark:text-accent-light">
                {totalWeight}w (default: {defaultTotalWeight})
              </span>
            )}
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-lg hover:bg-surface-hover dark:hover:bg-surface-hover-dark text-slate-500 dark:text-slate-400 transition-colors"
              title="View on GitHub"
            >
              <Github size={16} />
            </a>
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="p-2 rounded-lg hover:bg-surface-hover dark:hover:bg-surface-hover-dark text-slate-500 dark:text-slate-400 transition-colors"
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkMode ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>

          {/* Mobile hamburger */}
          <div className="relative md:hidden">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-lg hover:bg-surface-hover dark:hover:bg-surface-hover-dark text-slate-500 dark:text-slate-400 transition-colors"
            >
              {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>

            {/* Dropdown menu */}
            {mobileMenuOpen && (
              <div className="absolute right-0 top-full mt-1 w-48 bg-surface-raised dark:bg-surface-raised-dark rounded-xl border border-border dark:border-border-dark shadow-xl z-50 py-1 overflow-hidden">
                <button
                  onClick={() => { setDarkMode(!darkMode); setMobileMenuOpen(false) }}
                  className="w-full px-4 py-2.5 text-left text-sm flex items-center gap-3 hover:bg-surface-hover dark:hover:bg-surface-hover-dark text-slate-700 dark:text-slate-300 transition-colors"
                >
                  {darkMode ? <Sun size={16} /> : <Moon size={16} />}
                  {darkMode ? 'Light mode' : 'Dark mode'}
                </button>
                {(activeTab === 'eval' || activeTab === 'versus') && (
                  <button
                    onClick={() => { setWeightsSheetOpen(true); setMobileMenuOpen(false) }}
                    className="w-full px-4 py-2.5 text-left text-sm flex items-center gap-3 hover:bg-surface-hover dark:hover:bg-surface-hover-dark text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    <SlidersHorizontal size={16} />
                    Adjust Weights
                  </button>
                )}
                <a
                  href={REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-full px-4 py-2.5 text-left text-sm flex items-center gap-3 hover:bg-surface-hover dark:hover:bg-surface-hover-dark text-slate-700 dark:text-slate-300 transition-colors"
                >
                  <Github size={16} />
                  GitHub
                  <ExternalLink size={10} className="ml-auto text-slate-400" />
                </a>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile weights bottom sheet */}
      {weightsSheetOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            className="absolute inset-0 bg-black/40 bottom-sheet-backdrop"
            onClick={() => setWeightsSheetOpen(false)}
          />
          <div className="absolute bottom-0 left-0 right-0 bottom-sheet max-h-[70vh] bg-surface-raised dark:bg-surface-raised-dark rounded-t-2xl shadow-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border dark:border-border-dark shrink-0">
              <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white tracking-wide uppercase">
                Criteria Weights
              </h2>
              <button
                onClick={() => setWeightsSheetOpen(false)}
                className="p-1 rounded-lg hover:bg-surface-hover dark:hover:bg-surface-hover-dark text-slate-400"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <Sidebar
                data={data}
                weights={weights}
                onChange={handleWeightChange}
                onReset={handleReset}
                hoveredCriterion={hoveredCriterion}
                onHoverCriterion={setHoveredCriterion}
                collapsed={false}
                onToggleCollapse={() => setWeightsSheetOpen(false)}
                variantSelections={variantSelections}
                onVariantChange={handleVariantChange}
                showDisqualified={showDisqualified}
                onToggleShowDisqualified={() => setShowDisqualified((v) => !v)}
                sortCriterion={sortCriterion}
                onToggleSort={handleToggleSort}
                enabledGates={enabledGates}
                onToggleGate={handleToggleGate}
                onApplyPreset={handleApplyPreset}
                isSheet
              />
            </div>
          </div>
        </div>
      )}

      {/* Close mobile menu on backdrop click */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Body */}
      <div className="flex flex-1 overflow-hidden">
        {activeTab === 'pricing' ? (
          <PricingCalculator
            data={data}
            inputs={pricingInputs}
            onInputsChange={handlePricingInputChange}
            results={pricingResults}
            billingMode={billingMode}
            onBillingModeChange={setBillingMode}
            expandedPlatform={expandedPlatform}
            onToggleExpanded={(id) => setExpandedPlatform((prev) => (prev === id ? null : id))}
          />
        ) : (
          <>
            <div className="hidden md:flex">
              <Sidebar
                data={data}
                weights={weights}
                onChange={handleWeightChange}
                onReset={handleReset}
                hoveredCriterion={hoveredCriterion}
                onHoverCriterion={setHoveredCriterion}
                collapsed={sidebarCollapsed}
                onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
                variantSelections={variantSelections}
                onVariantChange={handleVariantChange}
                showDisqualified={showDisqualified}
                onToggleShowDisqualified={() => setShowDisqualified((v) => !v)}
                sortCriterion={sortCriterion}
                onToggleSort={handleToggleSort}
                enabledGates={enabledGates}
                onToggleGate={handleToggleGate}
                onApplyPreset={handleApplyPreset}
              />
            </div>

            {activeTab === 'versus' ? (
              <Versus
                data={evalData ?? data}
                ranked={ranked}
                weights={weights}
                variantSelections={variantSelections}
                pricingResultByPlatform={pricingResultByPlatform}
                billingMode={billingMode}
                selection={versusPair}
                onSelectionChange={setVersusSelection}
              />
            ) : (
            <main className="flex-1 overflow-y-auto dot-grid">
              <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-3">
                {/* Column legend for heatmap */}
                <div className="hidden lg:flex items-center gap-1 justify-end pr-10 mb-2">
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 mr-2 font-mono">Score key:</span>
                  {data.scoreLabels.map((label, i) => (
                    <div key={i} className="flex items-center gap-1 mr-3">
                      <div className={`w-4 h-4 rounded text-white text-[10px] flex items-center justify-center font-bold ${SCORE_BG[i]}`}>
                        {i}
                      </div>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">{label}</span>
                    </div>
                  ))}
                </div>

                {sortCriterion !== null && (
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-accent/10 dark:bg-accent-light/10 text-accent dark:text-accent-light">
                      <ArrowDownWideNarrow size={12} />
                      Sorted by: {data.criteria.find((c) => c.id === sortCriterion)?.name}
                      <button
                        type="button"
                        onClick={() => setSortCriterion(null)}
                        aria-label="Back to weighted ranking"
                        title="Back to weighted ranking"
                        className="ml-0.5 rounded-full hover:bg-accent/20 dark:hover:bg-accent-light/20 p-0.5"
                      >
                        <X size={12} />
                      </button>
                    </span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">ties broken by weighted score</span>
                  </div>
                )}

                {visibleRanked.map((platform, i) => (
                  <PlatformRow
                    key={platform.id}
                    platform={platform}
                    criteria={data.criteria}
                    weights={weights}
                    scoreLabels={data.scoreLabels}
                    gates={data.gates}
                    enabledGates={enabledGates}
                    variantSelections={variantSelections}
                    pricingResult={pricingResultByPlatform[platform.id]}
                    hoveredCriterion={hoveredCriterion}
                    onHoverCriterion={setHoveredCriterion}
                    sortCriterion={sortCriterion}
                    animDelay={i * 50}
                    expanded={expandedPlatform === platform.id}
                    onToggle={() =>
                      setExpandedPlatform(expandedPlatform === platform.id ? null : platform.id)
                    }
                  />
                ))}

                {/* Excluded platforms */}
                {data.excluded.length > 0 && (
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 text-center px-2">
                    Also considered:{' '}
                    {data.excluded.map((ex, i) => (
                      <span key={ex.name}>
                        {i > 0 && ', '}
                        <a
                          href={ex.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-accent dark:hover:text-accent-light hover:underline"
                        >
                          {ex.name}
                        </a>
                        {' '}— excluded: {ex.reason}
                      </span>
                    ))}
                  </p>
                )}

                {data.credits && data.credits.length > 0 && (
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 text-center px-2">
                    {data.credits.map((cr, i) => (
                      <span key={cr.url}>
                        {i > 0 && ' · '}
                        {cr.note}:{' '}
                        <a
                          href={cr.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-accent dark:hover:text-accent-light hover:underline"
                        >
                          {cr.label}
                        </a>
                      </span>
                    ))}
                  </p>
                )}

                {/* Footer */}
                <div className="flex flex-col md:flex-row items-center justify-center gap-2 md:gap-4 pt-6 pb-20 md:pb-4 text-center">
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                    Data sourced from public vendor documentation — {formatResearched(data.researched)}
                    {' · '}
                    backed by{' '}
                    <a
                      href="https://cdktn.io"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-accent dark:hover:text-accent-light hover:underline"
                    >
                      cdktn.io
                    </a>
                  </p>
                  <a
                    href={`${REPO_URL}/edit/main/public/evaluation.json`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] font-semibold flex items-center gap-1 px-2 py-1 rounded-md border border-border dark:border-border-dark text-slate-500 dark:text-slate-400 hover:text-accent dark:hover:text-accent-light hover:border-accent/40 dark:hover:border-accent-light/40 transition-colors"
                  >
                    <Github size={10} />
                    Submit correction
                  </a>
                </div>
              </div>
            </main>
            )}
          </>
        )}
      </div>

      {/* Mobile FAB — open weights bottom sheet */}
      {(activeTab === 'eval' || activeTab === 'versus') && !weightsSheetOpen && (
        <button
          onClick={() => setWeightsSheetOpen(true)}
          className="fixed bottom-5 right-5 z-30 md:hidden flex items-center gap-2 px-4 py-2.5 rounded-full bg-accent dark:bg-accent-light text-white dark:text-slate-900 shadow-lg hover:shadow-xl active:scale-95 transition-all font-display font-bold text-sm"
        >
          <SlidersHorizontal size={16} />
          Weights
        </button>
      )}
    </div>
  )
}
