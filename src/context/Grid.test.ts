import { describe, expect, test } from "vitest"
import { CstSimulation } from "./const"
import { gridBalanceOf, GridTick, initialGrid, respondingRestOfGrid, RestOfGrid } from "./Grid"
import { makeInitialState, powerPlantReducer } from "./PowerPlantReducer"
import PowerPlantState, { GridState, TurbineState } from "./PowerPlantState"

const { DeltaTime } = CstSimulation
const ticksIn = (seconds: number): number => Math.round(seconds / DeltaTime)

// A rest of the grid that does not respond: it keeps supplying a fixed output, to test the swing equation alone
const fixedAt =
  (mw: number): RestOfGrid =>
  () => ({ scheduled: mw, primary: 0, restOfGrid: mw })

const runFor = (seconds: number, start: GridState, plant: number, load: number, restOfGrid?: RestOfGrid): GridState => {
  let grid: GridState = start
  for (let i = 0; i < ticksIn(seconds); i++) grid = GridTick(grid, { plant, load }, restOfGrid)
  return grid
}

describe("the rest of the grid at rest (#209)", () => {
  test("a plant that is off the grid and a town at its demand leave 50.00 Hz and the rest of the grid at the demand", () => {
    const grid = runFor(600, initialGrid, 0, 1000)
    expect(grid.frequency).toBe(50)
    expect(grid.restOfGrid).toBe(1000)
  })
})

describe("the primary response (#209)", () => {
  const rest = (patch: Partial<GridState>): GridState => ({ ...initialGrid, ...patch })

  test("is zero inside the 10 mHz deadband", () => {
    expect(respondingRestOfGrid(rest({ frequency: 49.995 }), 1000).primary).toBe(0)
    expect(respondingRestOfGrid(rest({ frequency: 50.01 }), 1000).primary).toBe(0)
  })

  // Droop 5 %, 1050 MW online: 1050 / (0.05 · 50) = 420 MW per Hz, beyond the deadband: 0.2 Hz low is 0.19 Hz outside it
  test("aims at 420 MW per Hz of error beyond the deadband, through a 10 s lag", () => {
    const first = respondingRestOfGrid(rest({ frequency: 49.8, scheduled: 900 }), 1000)
    expect(first.primary).toBeCloseTo((0.19 * 420 * 0.1) / 10, 9)
    let state = rest({ frequency: 49.8, scheduled: 900 })
    for (let i = 0; i < ticksIn(10); i++) state = { ...state, primary: respondingRestOfGrid(state, 1000).primary }
    expect(state.primary / (0.19 * 420)).toBeCloseTo(1 - Math.exp(-1), 2)
  })

  test("backs off when the frequency is high", () => {
    expect(respondingRestOfGrid(rest({ frequency: 50.2, scheduled: 900 }), 1000).primary).toBeLessThan(0)
  })
})

describe("the secondary control (#209)", () => {
  test("raises the scheduled output while the frequency is low, 420 MW/Hz over the 120 s time constant", () => {
    const first = respondingRestOfGrid({ ...initialGrid, frequency: 49.9, scheduled: 900 }, 1000)
    expect(first.scheduled - 900).toBeCloseTo(((420 * 0.1) / 120) * 0.1, 9)
  })

  test("lowers it while the frequency is high, and never below 0", () => {
    expect(respondingRestOfGrid({ ...initialGrid, frequency: 50.1, scheduled: 900 }, 1000).scheduled).toBeLessThan(900)
    expect(respondingRestOfGrid({ ...initialGrid, frequency: 50.1, scheduled: 0 }, 1000).scheduled).toBe(0)
  })

  test("holds the scheduled output at the ceiling instead of winding up", () => {
    const grid = respondingRestOfGrid({ ...initialGrid, frequency: 49, scheduled: 1000 }, 1000)
    expect(grid.scheduled).toBe(1000)
    expect(grid.restOfGrid).toBe(1000)
  })
})

describe("the rest of the grid answering a disturbance (#209)", () => {
  const balance = (plant: number, townDemand = 1000): { plant: number; load: number } => ({ plant, load: townDemand })
  const run = (seconds: number, start: GridState, plant: number, demand?: number): GridState => {
    let grid: GridState = start
    for (let i = 0; i < ticksIn(seconds); i++) grid = GridTick(grid, balance(plant, demand))
    return grid
  }
  // The plant carried 150 MW and the rest of the grid the other 850 MW, at 50.00 Hz
  const loaded: GridState = { ...initialGrid, restOfGrid: 850, scheduled: 850 }

  test("a plant trip from 150 MW stays inside the spare capacity: the frequency falls, then 50.00 Hz returns", () => {
    let grid: GridState = loaded
    let nadir = 50
    for (let i = 0; i < ticksIn(1800); i++) {
      grid = GridTick(grid, balance(0))
      nadir = Math.min(nadir, grid.frequency)
    }
    expect(nadir).toBeLessThan(49)
    expect(grid.frequency).toBeCloseTo(50, 3)
    expect(grid.restOfGrid).toBeCloseTo(1000, 1)
  })

  test("the headroom is finite: past it the frequency settles low and stays there", () => {
    // 1060 + the plant's 150 MW against a ceiling of 1000: 210 MW more than the 150 spare
    const grid = run(1800, loaded, 150, 1210)
    expect(grid.restOfGrid).toBe(1000)
    expect(grid.frequency).toBeLessThan(49)
    expect(run(60, grid, 150, 1210).frequency).toBeCloseTo(grid.frequency, 1)
  })

  test("a demand step inside the spare capacity is restored to 50.00 Hz", () => {
    expect(run(1800, loaded, 150, 1100).frequency).toBeCloseTo(50, 3)
  })

  test("the rest of the grid never supplies more than the ceiling plus the plant's auxiliary load", () => {
    let grid: GridState = loaded
    for (let i = 0; i < ticksIn(600); i++) {
      grid = GridTick(grid, { plant: 0, load: 1004, auxiliary: 4 })
      expect(grid.restOfGrid).toBeLessThanOrEqual(1004)
    }
  })
})

describe("the swing equation on the whole system (#208)", () => {
  // 1200 MW system, H = 4 s: a 60 MW shortfall is 0.05 pu, so df/dt = 0.05 · 50 / (2 · 4) = 0.3125 Hz/s at the step
  const initialRate = (balance: { plant: number; load: number }, restOfGrid: RestOfGrid): number =>
    (GridTick(initialGrid, balance, restOfGrid).frequency - 50) / DeltaTime

  test("a plant output step against a rest of the grid that does not respond starts at RoCoF = ΔP/S · f₀/(2H)", () => {
    expect(initialRate({ plant: 90, load: 1000 }, fixedAt(850))).toBeCloseTo(-0.3125, 9)
  })

  test("a demand step of the same size gives the same initial fall", () => {
    expect(initialRate({ plant: 150, load: 1060 }, fixedAt(850))).toBeCloseTo(-0.3125, 9)
  })

  test("a surplus raises the frequency at the same rate", () => {
    expect(initialRate({ plant: 210, load: 1000 }, fixedAt(850))).toBeCloseTo(0.3125, 9)
  })

  // Over the first 500 ms the load damping has taken up about 2 % of the shortfall
  test("the RoCoF read over the first 500 ms window is within a few percent of the initial rate", () => {
    const grid = runFor(0.5, initialGrid, 90, 1000, fixedAt(850))
    expect(grid.rocof).toBeLessThan(0)
    expect(grid.rocof / -0.3125).toBeGreaterThan(0.97)
  })

  // Load damping 1 %/%: the load falls 10 MW per 0.5 Hz, so a 60 MW shortfall settles at 50 − 60/1000 · 50 = 47.0 Hz;
  // the time constant is 2·H·S / (D·load) = 9.6 s, so after 2 min it is settled
  test("the load damping settles the frequency where the load has fallen by the shortfall", () => {
    const grid = runFor(120, initialGrid, 90, 1000, fixedAt(850))
    expect(grid.frequency).toBeCloseTo(47, 2)
    expect(grid.rocof).toBeCloseTo(0, 3)
  })

  test("after one time constant the frequency has covered about 63 % of its fall", () => {
    const grid = runFor(9.6, initialGrid, 90, 1000, fixedAt(850))
    expect(50 - grid.frequency).toBeCloseTo(3 * 0.632, 1)
  })
})

describe("RoCoF over a 500 ms window (#208)", () => {
  test("is the change over the last 500 ms, so the first tick of a step reads a fifth of the true rate", () => {
    const grid = GridTick(initialGrid, { plant: 90, load: 1000 }, fixedAt(850))
    expect(grid.frequency).toBeLessThan(50)
    expect(grid.rocof).toBeCloseTo((grid.frequency - 50) / 0.5, 9)
  })
})

describe("the plant's part of the balance (#208)", () => {
  const plant = (patch: Partial<PowerPlantState>, turbine: Partial<TurbineState> = {}): PowerPlantState => {
    const start: PowerPlantState = makeInitialState()
    return { ...start, auxiliaryLoad: 4, ...patch, Turbine: { ...start.Turbine, electricOutput: 120, ...turbine } }
  }

  test("on the grid with the auxiliary bus on the grid supply: the gross output in, the auxiliary load on the town's", () => {
    expect(gridBalanceOf(plant({}, { generatorBreaker: true }))).toEqual({ plant: 120, load: 1004, auxiliary: 4 })
  })

  test("on the grid with the auxiliary bus on the unit aux breaker: the auxiliary load is still a grid load", () => {
    expect(gridBalanceOf(plant({ gridSupplyBreaker: false }, { generatorBreaker: true, unitAuxBreaker: true }))).toEqual({ plant: 120, load: 1004, auxiliary: 4 })
  })

  test("in house load operation the plant is off the grid: nothing in, the town alone", () => {
    expect(gridBalanceOf(plant({ gridSupplyBreaker: false }, { generatorBreaker: false, unitAuxBreaker: true }))).toEqual({ plant: 0, load: 1000, auxiliary: 0 })
  })

  test("on the diesel alone the auxiliary load is not on the grid", () => {
    expect(gridBalanceOf(plant({ gridSupplyBreaker: false, dieselBreaker: true }))).toEqual({ plant: 0, load: 1000, auxiliary: 0 })
  })

  test("with the generator motoring the plant draws from the grid", () => {
    expect(gridBalanceOf(plant({}, { generatorBreaker: true, electricOutput: -5 })).plant).toBe(-5)
  })
})

describe("the scripted demand step (#209)", () => {
  test("sets the town demand, which is then the load of the balance", () => {
    const stepped = powerPlantReducer(makeInitialState(), { type: "GRID_DEMAND_STEP", payload: { townDemand: 1060 } })
    expect(stepped.Grid.townDemand).toBe(1060)
    expect(gridBalanceOf(stepped).load).toBeGreaterThanOrEqual(1060)
  })

  test("never sets a negative demand", () => {
    expect(powerPlantReducer(makeInitialState(), { type: "GRID_DEMAND_STEP", payload: { townDemand: -5 } }).Grid.townDemand).toBe(0)
  })
})
