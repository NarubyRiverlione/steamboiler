import { CstGrid, CstSimulation } from "./const"
import PowerPlantState, { GridState } from "./PowerPlantState"

const { NominalFrequency, SystemSize, InertiaConstant, LoadDamping, RocofWindow, TownDemand } = CstGrid
const { DeltaTime } = CstSimulation

const WindowTicks: number = Math.round(RocofWindow / DeltaTime)

// The grid at rest: 50.00 Hz for a whole RoCoF window, the rest of the grid carrying the whole town
export const initialGrid: GridState = {
  frequency: NominalFrequency,
  rocof: 0,
  recentFrequencies: Array<number>(WindowTicks).fill(NominalFrequency),
  restOfGrid: TownDemand,
}

// What the plant puts into the town grid and what the grid's loads draw at nominal frequency, MW
export type GridBalance = { plant: number; load: number }

// The auxiliary bus draws from the grid side: through the grid supply breaker, or through the unit aux breaker while the generator
// breaker ties the generator to the grid; not in house load operation, nor on the diesel alone
const isAuxiliaryGridFed = ({ gridSupplyBreaker, Turbine }: PowerPlantState): boolean =>
  gridSupplyBreaker || (Turbine.unitAuxBreaker && Turbine.generatorBreaker)

// The plant's part of the balance (#208, owner's decision): its gross output while the generator breaker is closed; the load is the
// town demand plus the auxiliary load when the auxiliary bus is fed from the grid side
export const gridBalanceOf = (state: PowerPlantState): GridBalance => ({
  plant: state.Turbine.generatorBreaker ? state.Turbine.electricOutput : 0,
  load: TownDemand + (isAuxiliaryGridFed(state) ? state.auxiliaryLoad : 0),
})

// The rest of the grid: what it supplies (MW) given the grid and the shortfall the plant leaves (load at this frequency − plant)
export type RestOfGrid = (grid: GridState, shortfall: number) => number

// Placeholder until #209: the rest of the grid makes up the shortfall exactly, so the frequency never moves
export const balancingRestOfGrid: RestOfGrid = (_grid, shortfall) => shortfall

// Load damping: the load falls LoadDamping % per 1 % of frequency below nominal (and rises above it)
const loadAt = (load: number, frequency: number): number =>
  load * (1 + (LoadDamping * (frequency - NominalFrequency)) / NominalFrequency)

/**
 * GridTick - one frequency for the whole town grid (#208, ADR 0046 M3): the swing equation on the whole system,
 * 2·H/f₀ · df/dt = (supply − load at f) / S, solved with explicit Euler. No angle, no tie line.
 *
 * @param grid - The grid at the start of the tick.
 * @param balance - The plant's output into the grid and the load at nominal frequency, MW.
 * @param restOfGrid - What the rest of the grid supplies; defaults to the balancing placeholder.
 * @returns The grid after the tick.
 */
export function GridTick(grid: GridState, { plant, load }: GridBalance, restOfGrid: RestOfGrid = balancingRestOfGrid): GridState {
  const shortfall: number = loadAt(load, grid.frequency) - plant
  const supplied: number = restOfGrid(grid, shortfall)
  // Written as supplied − shortfall, so a rest of the grid that makes up the shortfall leaves exactly 0
  const imbalance: number = supplied - shortfall
  const frequency: number = grid.frequency + ((imbalance / SystemSize) * NominalFrequency * DeltaTime) / (2 * InertiaConstant)
  const [oldest = frequency, ...rest] = grid.recentFrequencies
  return {
    frequency,
    rocof: (frequency - oldest) / RocofWindow,
    recentFrequencies: [...rest, frequency],
    restOfGrid: supplied,
  }
}
