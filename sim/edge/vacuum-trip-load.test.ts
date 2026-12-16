import { describe, expect, test } from "vitest"
import { CstSimulation } from "../../src/context/const"
import { runChecked } from "../scenario-checks"
import { CoolingLostAt, vacuumTripLoad } from "../scenarios/vacuum-trip-load"

const { SyncRPM } = CstSimulation.CstTurbine

describe("vacuum-trip-load (#202)", () => {
  const { samples } = runChecked(vacuumTripLoad)
  const tripped: number = samples.findIndex((s) => s.state.Turbine.turbineTripped)
  const opened: number = samples.findIndex((s) => !s.state.Turbine.generatorBreaker)
  const after = samples.filter((s) => s.time >= CoolingLostAt)

  test("the plant carries 125 MW until the cooling water goes, then trips on the vacuum limit with the breaker closed", () => {
    expect(samples[tripped - 1].state.Turbine.electricOutput).toBeCloseTo(125, 0)
    expect(samples[tripped].time).toBeGreaterThanOrEqual(CoolingLostAt)
    expect(samples[tripped].state.Turbine.turbineValvePosition).toBe(0)
    expect(samples[tripped].state.Turbine.generatorBreaker).toBe(true)
  })

  test("the generator motors on the held speed until the sequential stage opens the breaker about 3 s after the trip", () => {
    const delay: number = samples[opened].time - samples[tripped].time
    expect(delay).toBeGreaterThanOrEqual(3)
    expect(delay).toBeLessThan(3.5)
    expect(samples[opened - 1].state.Turbine.electricOutput).toBeLessThan(-4)
    expect(samples[opened].state.Turbine.reversePowerTripped).toBe(true)
  })

  test("no overspeed: the shaft never passes sync speed and coasts down after the opening", () => {
    for (const { state } of after) expect(state.Turbine.rpm).toBeLessThanOrEqual(SyncRPM + 3) // the grid frequency may be a little above 50 Hz when the plant trips (#209)
    expect(samples[samples.length - 1].state.Turbine.rpm).toBeLessThan(SyncRPM - 500)
  })
})
