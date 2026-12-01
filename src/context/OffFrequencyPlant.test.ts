import { describe, expect, test } from "vitest"
import turbineSync from "../../sim/snapshots/turbine-sync.json"
import { ALARMS } from "../navigation/alarms"
import { isInBreakerWindow, unitAuxBreakerCloseRefusal } from "../utils/turbineCalculations"
import { CstSimulation } from "./const"
import PowerPlantState from "./PowerPlantState"
import PowerPlantTick from "./PowerPlantTick"
import { makeInitialState } from "./PowerPlantReducer"
import { validatedState } from "./startPresets"

const { SyncRPM, BreakerRPMMargin } = CstSimulation.CstTurbine

// The settled sync at the given grid frequency (set directly: the frequency cannot move before #209)
const syncedAt = (frequency: number): PowerPlantState => {
  const state: PowerPlantState = validatedState("turbine-sync", turbineSync)
  return { ...state, Grid: { ...state.Grid, frequency } }
}

describe("ANSI 81 in the plant tick (#211)", () => {
  test("an instant under-frequency trip opens the breaker and lights UNDER FREQUENCY, the turbine stays untripped", () => {
    const after: PowerPlantState = PowerPlantTick(syncedAt(46.5))
    expect(after.Turbine.generatorBreaker).toBe(false)
    expect(after.Turbine.turbineTripped).toBe(false)
    expect(ALARMS.find((a) => a.id === "underFrequency")?.active(after)).toBe(true)
    expect(ALARMS.find((a) => a.id === "overFrequency")?.active(after)).toBe(false)
  })

  test("an instant over-frequency trip lights OVER FREQUENCY", () => {
    const after: PowerPlantState = PowerPlantTick(syncedAt(51.8))
    expect(after.Turbine.generatorBreaker).toBe(false)
    expect(ALARMS.find((a) => a.id === "overFrequency")?.active(after)).toBe(true)
    expect(ALARMS.find((a) => a.id === "underFrequency")?.active(after)).toBe(false)
  })

  test("nominal frequency leaves the breaker closed and both tiles dark", () => {
    const after: PowerPlantState = PowerPlantTick(syncedAt(50))
    expect(after.Turbine.generatorBreaker).toBe(true)
    expect(ALARMS.find((a) => a.id === "underFrequency")?.active(after)).toBe(false)
    expect(ALARMS.find((a) => a.id === "overFrequency")?.active(after)).toBe(false)
  })

  test("with the Safety bus dead nothing opens", () => {
    const dead: PowerPlantState = { ...syncedAt(46.5), safetyFeedBreaker: false, upsCharge: 0 }
    expect(PowerPlantTick(dead).Turbine.generatorBreaker).toBe(true)
  })
})

describe("the ±2 rpm window applies with the generator breaker open only (#211)", () => {
  const turbine = (patch: Partial<PowerPlantState["Turbine"]>): PowerPlantState["Turbine"] => ({ ...makeInitialState().Turbine, ...patch })
  const far: number = SyncRPM + BreakerRPMMargin + 50

  test("open breaker, outside the window: close refused, lamp dark", () => {
    const t = turbine({ rpm: far })
    expect(unitAuxBreakerCloseRefusal(t)).toBeDefined()
    expect(isInBreakerWindow(t)).toBe(false)
  })

  test("open breaker, inside the window: close allowed, lamp lit", () => {
    const t = turbine({ rpm: SyncRPM + BreakerRPMMargin })
    expect(unitAuxBreakerCloseRefusal(t)).toBeUndefined()
    expect(isInBreakerWindow(t)).toBe(true)
  })

  test("synchronised, whatever the shaft speed: close never refused, lamp lit", () => {
    const t = turbine({ rpm: far, generatorBreaker: true, speedMode: "synchronised" })
    expect(unitAuxBreakerCloseRefusal(t)).toBeUndefined()
    expect(isInBreakerWindow(t)).toBe(true)
  })
})
