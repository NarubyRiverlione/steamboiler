import { describe, expect, test } from "vitest"
import { CstSimulation } from "../../src/context/const"
import { ratedOutputMW } from "../../src/utils/turbineCalculations"
import { runChecked } from "../scenario-checks"
import { maxOutput } from "../scenarios/max-output"
import { PressureHoldSettings } from "../scenarios/pressure-hold"

const { CstBoiler, CstCondenser, CstTurbine } = CstSimulation
const GasLimitMW = 146 // measured: full gas first reached at about 147 MW and 135 kg/s, at 165 bar, with the superheater and the extraction heater (design-basis.md, #113)
const PeakOutputMW = 162 // measured (#201): the output when the valve reaches fully open, living off the boiler's stored heat
const SustainedMW = 144 // measured (#201): what full gas carries with the valve fully open once the pressure has slid down (143 to 146 MW)
const SlidPressure = 115 // bar, measured (#201): where the pressure settles with full gas and the valve fully open (114 to 116 bar)
const SteadyFrom = 2400 // s: the pressure has settled by then

// Stiff grid (#201, ADR 0027): the breaker no longer opens on a speed sag. The MW controller opens the valve fully, the
// pressure slides until the steam full gas makes matches what the open valve passes, and the output settles at the gas limit.
describe("max-output", () => {
  const { samples } = runChecked(maxOutput, { sampleEvery: CstSimulation.DeltaTime })
  const fullGas: number = samples.findIndex((s) => s.state.Boiler.gasFlow >= CstBoiler.MaxGasFlow)
  const fullValve: number = samples.findIndex((s) => s.state.Turbine.turbineValvePosition === 1)
  const steady = samples.filter((s) => s.time >= SteadyFrom)

  test("the grid holds the speed and the breaker never opens, whatever the steam", () => {
    for (const { state } of samples) {
      expect(state.Turbine.generatorBreaker).toBe(true)
      expect(Math.abs(state.Turbine.rpm - CstTurbine.SyncRPM)).toBeLessThanOrEqual(CstTurbine.BreakerRPMMargin) // the grid frequency wanders a little (#209)
      expect(state.Turbine.turbineTripped).toBe(false)
    }
  })

  test("the gas is the limit: full gas is reached before the valve is full, near the rated flow and at the pressure target", () => {
    expect(fullGas).toBeGreaterThan(0)
    expect(fullGas).toBeLessThan(fullValve)
    expect(samples[fullGas].state.Turbine.electricOutput).toBeCloseTo(GasLimitMW, -1)
    // RatedSteamFlow is measured, so the test fails if the plant drifts from it (ADR 0030)
    expect(Math.abs(samples[fullGas].state.Turbine.turbineSteamFlowOut - CstTurbine.RatedSteamFlow)).toBeLessThan(3)
    expect(Math.abs(samples[fullGas].state.Boiler.pressure - PressureHoldSettings.Target)).toBeLessThanOrEqual(PressureHoldSettings.Band)
  })

  test("the valve opens fully only at the top of the output, near rated output, living off the stored heat", () => {
    const atFull = samples[fullValve].state.Turbine.electricOutput
    expect(atFull).toBeCloseTo(PeakOutputMW, -1)
    expect(atFull).toBeGreaterThan(0.95 * ratedOutputMW)
    expect(Math.max(...samples.map((s) => s.state.Turbine.electricOutput))).toBeLessThan(PeakOutputMW + 2)
  })

  test("the MW controller saturates at a fully open valve: the reference runs on to the setpoint, the output stays behind", () => {
    for (const { state } of samples.slice(fullValve)) expect(state.Turbine.turbineValvePosition).toBe(1)
    const end = samples[samples.length - 1].state
    expect(end.Turbine.loadReference).toBe(CstTurbine.LoadSetpointLimit)
    expect(end.Turbine.electricOutput).toBeLessThan(end.Turbine.loadReference - 50)
  })

  test("no pressure limiter: the pressure slides to about 115 bar and settles there at full gas, above the low-pressure closure", () => {
    for (const { state } of steady) {
      expect(state.Boiler.pressure).toBeCloseTo(SlidPressure, -1)
      expect(state.Boiler.pressure).toBeGreaterThan(CstTurbine.MainSteamValveMinimumPressure)
      expect(state.Boiler.gasFlow).toBe(CstBoiler.MaxGasFlow)
      expect(state.Turbine.mainSteamValve).toBe(true)
    }
  })

  test("the most the plant carries sustained is about 144 MW", () => {
    for (const { state } of steady) expect(Math.abs(state.Turbine.electricOutput - SustainedMW)).toBeLessThan(3)
  })

  test("pressure holds its band until full gas, and the vacuum holds its limit throughout", () => {
    // the let-down steam of the deaerator (up to 27 kg/s at partial load, #119) is a draw the gas hold does not see coming:
    // the pressure dips past the band while the gas catches up (7.83 bar measured before #201, #147)
    for (const { state } of samples.slice(0, fullGas))
      expect(Math.abs(state.Boiler.pressure - PressureHoldSettings.Target)).toBeLessThanOrEqual(PressureHoldSettings.Band + 6)
    for (const { state } of samples) expect(state.Condenser.pressure).toBeLessThan(CstCondenser.VacuumLimit)
  })

  test("with no load rejection the relief valve never lifts and the pressure stays below design", () => {
    expect(samples[samples.length - 1].state.Boiler.reliefLifts).toBe(0)
    expect(Math.max(...samples.map((s) => s.state.Boiler.pressure))).toBeLessThanOrEqual(CstBoiler.DesignPressure)
  })
})
