import { describe, expect, test } from "vitest"
import { CstSimulation } from "../const"
import { makeInitialState } from "../PowerPlantReducer"
import { TurbineState } from "../PowerPlantState"
import { ReversePowerPickup, ReversePowerTick } from "./ReversePower"

const { SyncRPM } = CstSimulation.CstTurbine

// Synchronised on the stiff grid at the given output (MW)
const onGrid = (electricOutput: number, patch: Partial<TurbineState> = {}): TurbineState => ({
  ...makeInitialState().Turbine,
  generatorBreaker: true,
  speedMode: "synchronised",
  rpm: SyncRPM,
  mainSteamValve: true,
  electricOutput,
  ...patch,
})

const { DeltaTime } = CstSimulation
const ticksIn = (seconds: number): number => Math.round(seconds / DeltaTime)

// The relay run for a number of seconds at a held output; the output stays what the turbine made, the relay only times it
const runFor = (seconds: number, start: TurbineState, controlPower = true): TurbineState => {
  let turbine: TurbineState = start
  for (let i = 0; i < ticksIn(seconds); i++) turbine = ReversePowerTick({ ...turbine, electricOutput: turbine.generatorBreaker ? start.electricOutput : 0 }, controlPower)
  return turbine
}

// The valve shut on the grid: the generator motors at the full motoring power
const Motoring = -5

describe("reverse power pickup (#202)", () => {
  // The sim motors at 5.0 MW with the valve shut (#201): the pickup is half of it
  test("is minus half the sim's own motoring power", () => {
    expect(ReversePowerPickup).toBeCloseTo(-2.5, 1)
  })
})

describe("the backup stage (#202)", () => {
  test("motoring without a turbine trip for 20 s trips the turbine and opens the breaker", () => {
    const justShort: TurbineState = runFor(19.9, onGrid(Motoring))
    expect(justShort.generatorBreaker).toBe(true)
    expect(justShort.turbineTripped).toBe(false)

    const opened: TurbineState = runFor(20, onGrid(Motoring))
    expect(opened.generatorBreaker).toBe(false)
    expect(opened.turbineTripped).toBe(true)
    expect(opened.turbineValvePosition).toBe(0)
    expect(opened.speedMode).toBe("free")
    expect(opened.reversePowerTripped).toBe(true)
  })

  test("a small negative output, above the pickup, never opens the breaker", () => {
    const after: TurbineState = runFor(60, onGrid(-1))
    expect(after.generatorBreaker).toBe(true)
    expect(after.turbineTripped).toBe(false)
    expect(after.reversePowerTripped).toBe(false)
  })

  test("the timer starts again when the output comes back above the pickup", () => {
    const partWay: TurbineState = runFor(15, onGrid(Motoring))
    const recovered: TurbineState = runFor(0.1, { ...partWay, electricOutput: 10 })
    expect(runFor(15, { ...recovered, electricOutput: Motoring }).generatorBreaker).toBe(true)
  })
})

describe("the sequential stage (#202)", () => {
  // A tripped turbine on the grid: the valve shut, Free, the speed held
  const tripped = (patch: Partial<TurbineState> = {}): TurbineState =>
    onGrid(Motoring, { turbineTripped: true, speedMode: "free", turbineValvePosition: 0, ...patch })

  test("with the turbine tripped, reverse power opens the breaker after 3 s", () => {
    expect(runFor(2.9, tripped()).generatorBreaker).toBe(true)
    const opened: TurbineState = runFor(3, tripped())
    expect(opened.generatorBreaker).toBe(false)
    expect(opened.reversePowerTripped).toBe(true)
    expect(opened.speedMode).toBe("free")
    expect(opened.loadSetpoint).toBe(0)
    expect(opened.loadReference).toBe(0)
    expect(opened.electricOutput).toBe(0)
  })

  test("is not armed without a turbine trip: 3 s of motoring leaves the breaker closed", () => {
    expect(runFor(3, onGrid(Motoring)).generatorBreaker).toBe(true)
  })

  test("times its 3 s from the turbine trip, not from the start of the motoring", () => {
    const motored: TurbineState = runFor(10, onGrid(Motoring))
    const afterTrip: TurbineState = runFor(2.9, { ...motored, turbineTripped: true })
    expect(afterTrip.generatorBreaker).toBe(true)
    expect(runFor(0.1, afterTrip).generatorBreaker).toBe(false)
  })
})

describe("control power (#202, ADR 0055)", () => {
  test("with the Safety bus dead neither stage opens the breaker and the generator keeps motoring", () => {
    const sequential: TurbineState = runFor(30, onGrid(Motoring, { turbineTripped: true, speedMode: "free" }), false)
    expect(sequential.generatorBreaker).toBe(true)
    const backup: TurbineState = runFor(30, onGrid(Motoring), false)
    expect(backup.generatorBreaker).toBe(true)
    expect(backup.turbineTripped).toBe(false)
    expect(backup.reversePowerTripped).toBe(false)
  })

  test("the timers run on, so the breaker opens on the first tick the Safety bus is back", () => {
    const dead: TurbineState = runFor(30, onGrid(Motoring, { turbineTripped: true, speedMode: "free" }), false)
    expect(runFor(0.1, dead).generatorBreaker).toBe(false)
  })
})

describe("the breaker open (#202)", () => {
  test("the relay does nothing and its timers stay at 0", () => {
    const open: TurbineState = runFor(30, onGrid(Motoring, { generatorBreaker: false, turbineTripped: true }))
    expect(open.sequentialReversePowerTime).toBe(0)
    expect(open.backupReversePowerTime).toBe(0)
    expect(open.reversePowerTripped).toBe(false)
  })

  test("in house load operation the generator goes on carrying the bus: the load and the setpoint 0, the output left to the tick", () => {
    const opened: TurbineState = runFor(3, onGrid(Motoring, { turbineTripped: true, speedMode: "free", unitAuxBreaker: true, loadSetpoint: 50 }))
    expect(opened.generatorBreaker).toBe(false)
    expect(opened.unitAuxBreaker).toBe(true)
    expect(opened.loadSetpoint).toBe(0)
  })
})
