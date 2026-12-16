import { describe, expect, test } from "vitest"
import { CstSimulation } from "../../src/context/const"
import { runChecked } from "../scenario-checks"
import { FullRejectionAt, fullLoadRejection } from "../scenarios/full-load-rejection"
import { LoadTarget } from "../scenarios/turbine-load"

const { CstBoiler, CstTurbine } = CstSimulation
const { SyncRPM, BreakerRPMMargin, MaxRPM } = CstTurbine
const PeakRPM = 3093 // measured (#201): 103.1% of sync speed, 0.4 s after the open
const CaughtWithin = 10 // s: back within ±2 rpm of sync speed (measured 7.5 s)
const BurnerTripAfter = 109 // s, measured (#201): the burner trips on the low-low drum level

describe("full-load-rejection", () => {
  const { samples } = runChecked(fullLoadRejection)
  const before = samples.filter((s) => s.time < FullRejectionAt)
  const after = samples.filter((s) => s.time >= FullRejectionAt)

  test("the plant carries the full load on the grid at 3000 rpm before the breaker opens", () => {
    const last = before[before.length - 1].state
    expect(Math.abs(last.Turbine.electricOutput - LoadTarget)).toBeLessThan(0.5)
    expect(Math.abs(last.Turbine.rpm - SyncRPM)).toBeLessThanOrEqual(BreakerRPMMargin)
    expect(last.Turbine.unitAuxBreaker).toBe(false)
  })

  test("opening by hand ends Synchronised in Hold at 3000 rpm and drops the load, the reference and the setpoint to 0", () => {
    const opened = after[0].state.Turbine
    expect(opened.generatorBreaker).toBe(false)
    expect(opened.speedMode).toBe("hold")
    expect(opened.runUpPoint).toBe(SyncRPM)
    expect([opened.electricOutput, opened.loadReference, opened.loadSetpoint]).toEqual([0, 0, 0])
  })

  test("goal (ADR 0040): the speed peaks at about 103% and the overspeed trip does not act", () => {
    const peak: number = Math.max(...after.map((s) => s.state.Turbine.rpm))
    expect(peak).toBeCloseTo(PeakRPM, -1)
    expect(peak).toBeLessThan(MaxRPM)
    for (const { state } of after) expect(state.Turbine.turbineTripped).toBe(false)
  })

  test("goal: Hold shuts the valve and brings the speed back within ±2 rpm in under 10 s, and holds it there", () => {
    expect(Math.min(...after.filter((s) => s.time < FullRejectionAt + 5).map((s) => s.state.Turbine.turbineValvePosition))).toBe(0)
    for (const { state } of after.filter((s) => s.time >= FullRejectionAt + CaughtWithin)) {
      expect(state.Turbine.speedMode).toBe("hold")
      expect(Math.abs(state.Turbine.rpm - SyncRPM)).toBeLessThanOrEqual(BreakerRPMMargin)
    }
  })

  test("the relief valve takes the steam the turbine no longer does and keeps the pressure below design", () => {
    expect(after[after.length - 1].state.Boiler.reliefLifts).toBeGreaterThan(0)
    expect(Math.max(...samples.map((s) => s.state.Boiler.pressure))).toBeLessThanOrEqual(CstBoiler.DesignPressure)
  })

  // Recorded, not a goal: the relief vents faster than the loop operator's feed hold makes up, and the burner trips on the
  // low-low drum level (ADR 0017) about 110 s after the rejection. The speed controls are unaffected.
  test("the drum level falls under the venting and the burner trips about 110 s after the rejection", () => {
    const tripped = after.find((s) => s.state.Boiler.burnerTripped)
    expect(tripped).toBeDefined()
    expect((tripped?.time ?? 0) - FullRejectionAt).toBeCloseTo(BurnerTripAfter, -1)
  })
})
