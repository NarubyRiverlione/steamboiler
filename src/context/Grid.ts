import { CstGrid, CstSimulation } from "./const"
import PowerPlantState, { GridState } from "./PowerPlantState"

const {
  NominalFrequency,
  SystemSize,
  InertiaConstant,
  LoadDamping,
  RocofWindow,
  TownDemand,
  Ceiling,
  OnlineCapacity,
  Droop,
  Deadband,
  PrimaryLag,
  SecondaryTimeConstant,
} = CstGrid
const { DeltaTime } = CstSimulation

const WindowTicks: number = Math.round(RocofWindow / DeltaTime)

// The grid at rest: 50.00 Hz for a whole RoCoF window, the rest of the grid carrying the whole town, no primary response
export const initialGrid: GridState = {
  frequency: NominalFrequency,
  rocof: 0,
  recentFrequencies: Array<number>(WindowTicks).fill(NominalFrequency),
  restOfGrid: TownDemand,
  scheduled: TownDemand,
  primary: 0,
  townDemand: TownDemand,
}

// What the plant puts into the town grid, what the grid's loads draw at nominal frequency, and the part of that load that is the plant's own
// grid-fed auxiliary load, MW (#209: the rest of the grid's ceiling covers it, so 50.00 Hz holds with the plant off the grid)
export type GridBalance = { plant: number; load: number; auxiliary?: number }

// The auxiliary bus draws from the grid side: through the grid supply breaker, or through the unit aux breaker while the generator
// breaker ties the generator to the grid; not in house load operation, nor on the diesel alone
const isAuxiliaryGridFed = ({ gridSupplyBreaker, Turbine }: PowerPlantState): boolean =>
  gridSupplyBreaker || (Turbine.unitAuxBreaker && Turbine.generatorBreaker)

const auxiliaryOnGrid = (state: PowerPlantState): number => (isAuxiliaryGridFed(state) ? state.auxiliaryLoad : 0)

// The plant's part of the balance (#208, owner's decision): its gross output while the generator breaker is closed; the load is the
// town demand plus the auxiliary load when the auxiliary bus is fed from the grid side
export const gridBalanceOf = (state: PowerPlantState): GridBalance => ({
  plant: state.Turbine.generatorBreaker ? state.Turbine.electricOutput : 0,
  load: state.Grid.townDemand + auxiliaryOnGrid(state),
  auxiliary: auxiliaryOnGrid(state),
})

// What the rest of the grid is doing after a tick: the scheduled output, the primary response and what it supplies (MW)
export type RestOfGridState = Pick<GridState, "scheduled" | "primary" | "restOfGrid">
export type RestOfGrid = (grid: GridState, ceiling: number) => RestOfGridState

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max)

// The frequency error the governors act on: the error less the deadband, 0 inside it
const errorOutsideDeadband = (error: number): number => (Math.abs(error) <= Deadband ? 0 : error - Math.sign(error) * Deadband)

/**
 * The rest of the grid as one equivalent machine (#209, ADR 0046 M3): scheduled output + primary response, limited to 0 .. the ceiling (CstGrid.Ceiling plus the plant's grid-fed auxiliary load).
 * Primary: the droop target P = −Δf/(R·f₀)·P_online outside the deadband, through a first-order lag (ENTSO-E). Secondary: an integral on
 * the frequency error moves the scheduled output (time constant SecondaryTimeConstant), held inside 0 .. the ceiling so it does not wind up
 * while the ceiling holds the output. No headroom regeneration: the ceiling is all there is.
 */
export const respondingRestOfGrid: RestOfGrid = ({ frequency, scheduled, primary }, ceiling) => {
  const error: number = frequency - NominalFrequency
  const target: number = (-errorOutsideDeadband(error) / (Droop * NominalFrequency)) * OnlineCapacity
  const nextPrimary: number = primary + ((target - primary) * DeltaTime) / PrimaryLag
  const gain: number = OnlineCapacity / (Droop * NominalFrequency) // MW per Hz, the stiffness of the primary response
  const nextScheduled: number = clamp(scheduled - ((gain * error) / SecondaryTimeConstant) * DeltaTime, 0, ceiling)
  return { scheduled: nextScheduled, primary: nextPrimary, restOfGrid: clamp(nextScheduled + nextPrimary, 0, ceiling) }
}

// Load damping: the load falls LoadDamping % per 1 % of frequency below nominal (and rises above it)
const loadAt = (load: number, frequency: number): number =>
  load * (1 + (LoadDamping * (frequency - NominalFrequency)) / NominalFrequency)

/**
 * GridTick - one frequency for the whole town grid (#208, ADR 0046 M3): the swing equation on the whole system,
 * 2·H/f₀ · df/dt = (supply − load at f) / S, solved with explicit Euler. No angle, no tie line.
 *
 * @param grid - The grid at the start of the tick.
 * @param balance - The plant's output into the grid and the load at nominal frequency, MW.
 * @param restOfGrid - The rest of the grid's response from the grid at the start of the tick; defaults to the responding machine.
 * @returns The grid after the tick.
 */
export function GridTick(grid: GridState, { plant, load, auxiliary = 0 }: GridBalance, restOfGrid: RestOfGrid = respondingRestOfGrid): GridState {
  const shortfall: number = loadAt(load, grid.frequency) - plant
  const response: RestOfGridState = restOfGrid(grid, Ceiling + auxiliary)
  const imbalance: number = response.restOfGrid - shortfall
  const frequency: number = grid.frequency + ((imbalance / SystemSize) * NominalFrequency * DeltaTime) / (2 * InertiaConstant)
  const [oldest = frequency, ...rest] = grid.recentFrequencies
  return {
    frequency,
    rocof: (frequency - oldest) / RocofWindow,
    recentFrequencies: [...rest, frequency],
    ...response,
    townDemand: grid.townDemand,
  }
}
