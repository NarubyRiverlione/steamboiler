import { describe, expect, test } from "vitest"
import { CstSimulation } from "../const"
import { makeInitialState } from "../PowerPlantReducer"
import { TurbineState } from "../PowerPlantState"
import { OffFrequencyTick } from "./OffFrequency"

const { SyncRPM } = CstSimulation.CstTurbine
const { DeltaTime } = CstSimulation

const onGrid = (patch: Partial<TurbineState> = {}): TurbineState => ({
  ...makeInitialState().Turbine,
  generatorBreaker: true,
  speedMode: "synchronised",
  rpm: SyncRPM,
  electricOutput: 100,
  loadSetpoint: 100,
  loadReference: 100,
  ...patch,
})

// The relay run for a number of seconds at a held grid frequency
const runFor = (seconds: number, frequency: number, start: TurbineState = onGrid(), controlPower = true): TurbineState => {
  let turbine: TurbineState = start
  for (let i = 0; i < Math.round(seconds / DeltaTime); i++) turbine = OffFrequencyTick(turbine, frequency, controlPower)
  return turbine
}

describe("under-frequency (ANSI 81U, #211)", () => {
  test("below 47.0 Hz opens the breaker at once", () => {
    const after = OffFrequencyTick(onGrid(), 46.9, true)
    expect(after.generatorBreaker).toBe(false)
    expect(after.underFrequencyTripped).toBe(true)
    expect(after.overFrequencyTripped).toBe(false)
    expect(after.loadSetpoint).toBe(0)
    expect(after.loadReference).toBe(0)
    expect(after.speedMode).toBe("hold")
    expect(after.runUpPoint).toBe(SyncRPM)
  })

  test("between 47.0 and 47.5 Hz opens after 20 s, not before", () => {
    expect(runFor(19.9, 47.2).generatorBreaker).toBe(true)
    const opened = runFor(20, 47.2)
    expect(opened.generatorBreaker).toBe(false)
    expect(opened.underFrequencyTripped).toBe(true)
  })

  test("leaving the band resets the delay", () => {
    const partway = runFor(15, 47.2)
    expect(partway.underFrequencyTime).toBeGreaterThan(0)
    const recovered = runFor(1, 49.9, partway)
    expect(recovered.underFrequencyTime).toBe(0)
    expect(runFor(15, 47.2, recovered).generatorBreaker).toBe(true)
  })

  test("47.5 Hz and above never trips", () => {
    expect(runFor(120, 47.5).generatorBreaker).toBe(true)
  })

  test("the turbine is not tripped, with the unit aux breaker open the output goes to 0", () => {
    const after = OffFrequencyTick(onGrid(), 46.5, true)
    expect(after.turbineTripped).toBe(false)
    expect(after.electricOutput).toBe(0)
  })

  test("with the unit aux breaker closed the unit goes on in house load operation", () => {
    const after = OffFrequencyTick(onGrid({ unitAuxBreaker: true }), 46.5, true)
    expect(after.generatorBreaker).toBe(false)
    expect(after.unitAuxBreaker).toBe(true)
    expect(after.speedMode).toBe("synchronised")
  })
})

describe("over-frequency (ANSI 81O, #211)", () => {
  test("above 51.5 Hz opens the breaker at once", () => {
    const after = OffFrequencyTick(onGrid(), 51.6, true)
    expect(after.generatorBreaker).toBe(false)
    expect(after.overFrequencyTripped).toBe(true)
    expect(after.underFrequencyTripped).toBe(false)
  })

  test("between 51.0 and 51.5 Hz opens after 30 minutes, not before", () => {
    expect(runFor(1799.9, 51.2).generatorBreaker).toBe(true)
    const opened = runFor(1800, 51.2)
    expect(opened.generatorBreaker).toBe(false)
    expect(opened.overFrequencyTripped).toBe(true)
  })

  test("leaving the band resets the delay", () => {
    const partway = runFor(600, 51.2)
    expect(partway.overFrequencyTime).toBeGreaterThan(0)
    expect(runFor(1, 50, partway).overFrequencyTime).toBe(0)
  })

  test("51.0 Hz and below never trips", () => {
    expect(runFor(3600, 51).generatorBreaker).toBe(true)
  })
})

describe("the relay acts only with the breaker closed and control power (#211, ADR 0055)", () => {
  test("an open breaker is never touched and keeps no time", () => {
    const open = onGrid({ generatorBreaker: false, speedMode: "hold" })
    const after = runFor(60, 47.2, open)
    expect(after.underFrequencyTime).toBe(0)
    expect(OffFrequencyTick(open, 46, true).underFrequencyTripped).toBe(false)
  })

  test("with the Safety bus dead the timers run on and nothing opens, then it opens on the first tick the bus is back", () => {
    const dead = runFor(30, 47.2, onGrid(), false)
    expect(dead.generatorBreaker).toBe(true)
    expect(dead.underFrequencyTime).toBeCloseTo(30, 1)
    const back = OffFrequencyTick(dead, 47.2, true)
    expect(back.generatorBreaker).toBe(false)
    expect(back.underFrequencyTripped).toBe(true)
  })

  test("an instant trip waits for control power too", () => {
    expect(OffFrequencyTick(onGrid(), 46, false).generatorBreaker).toBe(true)
  })
})
