import { describe, expect, test } from "vitest"
import { CstSimulation } from "../../src/context/const"
import PowerPlantState from "../../src/context/PowerPlantState"
import { powerPlantReducer } from "../../src/context/PowerPlantReducer"
import { loadSnapshot } from "../snapshot"

const { SyncRPM, SyncSlipMax } = CstSimulation.CstTurbine

// Edge (#203): the hand close is supervised by the same positive-slip window as the auto-sync. From the settled run-up
// (Hold at 3000 rpm, breaker open) the generator below the grid (negative slip) is refused, 0 to +4 rpm accepted.
describe("hand close of the generator breaker, slip window (#203)", () => {
  const runUp: PowerPlantState = loadSnapshot("turbine-runup")
  const closeAt = (rpm: number): boolean =>
    powerPlantReducer({ ...runUp, Turbine: { ...runUp.Turbine, rpm } }, { type: "TOGGLE_GENERATOR_BREAKER" }).Turbine.generatorBreaker

  test("refused below 3000 rpm (negative slip)", () => {
    expect(closeAt(SyncRPM - 1)).toBe(false)
    expect(closeAt(SyncRPM - 2)).toBe(false)
  })

  test("accepted from 0 to +4 rpm of slip", () => {
    expect(closeAt(SyncRPM)).toBe(true)
    expect(closeAt(SyncRPM + SyncSlipMax)).toBe(true)
  })

  test("refused above +4 rpm", () => {
    expect(closeAt(SyncRPM + SyncSlipMax + 1)).toBe(false)
  })
})
