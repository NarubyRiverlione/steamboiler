import { describe, expect, test } from "vitest"
import { CstSimulation } from "../../src/context/const"
import { runChecked } from "../scenario-checks"
import { GasLostAt, shortOfGas } from "../scenarios/short-of-gas"

const { MainSteamValveMinimumPressure, SyncRPM } = CstSimulation.CstTurbine

describe("short-of-gas (#202)", () => {
  const { samples } = runChecked(shortOfGas)
  const closed: number = samples.findIndex((s) => !s.state.Turbine.mainSteamValve)
  const opened: number = samples.findIndex((s) => !s.state.Turbine.generatorBreaker)

  test("the MW controller opens the turbine valve fully as the pressure slides", () => {
    const beforeClosure = samples.slice(0, closed).filter((s) => s.time > GasLostAt)
    expect(beforeClosure.some((s) => s.state.Turbine.turbineValvePosition === 1)).toBe(true)
    for (const { state } of beforeClosure) expect(state.Turbine.generatorBreaker).toBe(true)
  })

  test("the 10 bar closure trips the turbine on the grid, and the sequential stage opens the breaker about 3 s later", () => {
    expect(samples[closed - 1].state.Boiler.pressure).toBeLessThanOrEqual(MainSteamValveMinimumPressure)
    expect(samples[closed].state.Turbine.turbineTripped).toBe(true)
    expect(samples[closed].state.Turbine.generatorBreaker).toBe(true)
    // The closure cuts the steam on its own tick, so that tick already counts toward the 3 s
    const delay: number = samples[opened].time - samples[closed].time
    expect(delay).toBeGreaterThan(2.85)
    expect(delay).toBeLessThan(3.5)
    expect(samples[opened].state.Turbine.reversePowerTripped).toBe(true)
  })

  test("no overspeed: the shaft coasts down from sync speed", () => {
    for (const { state } of samples.slice(opened)) expect(state.Turbine.rpm).toBeLessThanOrEqual(SyncRPM)
  })
})
