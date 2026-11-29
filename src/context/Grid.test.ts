import { describe, expect, test } from "vitest"
import { CstSimulation } from "./const"
import { gridBalanceOf, GridTick, initialGrid, RestOfGrid } from "./Grid"
import { makeInitialState } from "./PowerPlantReducer"
import PowerPlantState, { GridState, TurbineState } from "./PowerPlantState"

const { DeltaTime } = CstSimulation
const ticksIn = (seconds: number): number => Math.round(seconds / DeltaTime)

// A rest of the grid that does not respond: it keeps supplying what it supplied at the start (#209 makes it respond)
const fixedAt =
  (mw: number): RestOfGrid =>
  () =>
    mw

const runFor = (seconds: number, start: GridState, plant: number, load: number, restOfGrid?: RestOfGrid): GridState => {
  let grid: GridState = start
  for (let i = 0; i < ticksIn(seconds); i++) grid = GridTick(grid, { plant, load }, restOfGrid)
  return grid
}

describe("the rest of the grid as a placeholder (#208)", () => {
  test("makes up the imbalance exactly, so the frequency stays at 50.00 Hz", () => {
    const grid = runFor(60, initialGrid, 150, 1000)
    expect(grid.frequency).toBe(50)
    expect(grid.rocof).toBe(0)
    expect(grid.restOfGrid).toBeCloseTo(850, 9)
  })

  test("follows a plant output step at once", () => {
    const grid = runFor(1, runFor(10, initialGrid, 150, 1000), 100, 1000)
    expect(grid.frequency).toBe(50)
    expect(grid.restOfGrid).toBeCloseTo(900, 9)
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
    expect(gridBalanceOf(plant({}, { generatorBreaker: true }))).toEqual({ plant: 120, load: 1004 })
  })

  test("on the grid with the auxiliary bus on the unit aux breaker: the auxiliary load is still a grid load", () => {
    expect(gridBalanceOf(plant({ gridSupplyBreaker: false }, { generatorBreaker: true, unitAuxBreaker: true }))).toEqual({ plant: 120, load: 1004 })
  })

  test("in house load operation the plant is off the grid: nothing in, the town alone", () => {
    expect(gridBalanceOf(plant({ gridSupplyBreaker: false }, { generatorBreaker: false, unitAuxBreaker: true }))).toEqual({ plant: 0, load: 1000 })
  })

  test("on the diesel alone the auxiliary load is not on the grid", () => {
    expect(gridBalanceOf(plant({ gridSupplyBreaker: false, dieselBreaker: true }))).toEqual({ plant: 0, load: 1000 })
  })

  test("with the generator motoring the plant draws from the grid", () => {
    expect(gridBalanceOf(plant({}, { generatorBreaker: true, electricOutput: -5 })).plant).toBe(-5)
  })
})
