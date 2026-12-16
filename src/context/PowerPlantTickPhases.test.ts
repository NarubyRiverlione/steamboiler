/**
 * Unit tests of the tick phases that carry their own arithmetic (#215); the phases as a whole are covered by
 * PowerPlantTick.test.ts and the golden scenarios.
 */
import { describe, expect, test } from "vitest"
import { CstDeaerator } from "./const"
import { DeaeratorState } from "./PowerPlantState"
import { isAtDeaeratorHighHigh, makeHotDeaerator } from "./Deaerator/DeaeratorTick"
import { Extraction } from "../utils/extractionHeater"
import { deaeratorTapFlow } from "./PowerPlantTickPhases"

const deaerator: DeaeratorState = { ...makeHotDeaerator(CstDeaerator.TotalVolume / 2), pressure: CstDeaerator.Pressure, tapDemand: 100 }
const extraction = (heaterPressure: number, flow = 0): Extraction => ({ flow, tapPressure: heaterPressure, heaterPressure, tapEnthalpy: 2700 })
// The heater line pressure at which the non-return valve is full open
const fullOpen: number = CstDeaerator.Pressure * (1 + CstDeaerator.ExtractionOpeningRange)

describe("deaeratorTapFlow", () => {
  test("passes nothing with the heater line at or below the setpoint: no backflow", () => {
    expect(deaeratorTapFlow(deaerator, extraction(CstDeaerator.Pressure), 200)).toBe(0)
    expect(deaeratorTapFlow(deaerator, extraction(1), 200)).toBe(0)
  })
  test("opens in proportion to the pressure margin over the setpoint", () => {
    const halfway: number = (CstDeaerator.Pressure + fullOpen) / 2
    expect(deaeratorTapFlow(deaerator, extraction(halfway), 200)).toBeCloseTo(CstDeaerator.ExtractionValveCapacity / 2)
  })
  test("passes at most the valve capacity above full opening", () => {
    expect(deaeratorTapFlow(deaerator, extraction(fullOpen * 2), 200)).toBe(CstDeaerator.ExtractionValveCapacity)
  })
  test("passes at most the demand of the last tick", () => {
    expect(deaeratorTapFlow({ ...deaerator, tapDemand: 5 }, extraction(fullOpen), 200)).toBe(5)
  })
  test("passes only what the turbine has left after the heater", () => {
    expect(deaeratorTapFlow(deaerator, extraction(fullOpen, 30), 40)).toBe(10)
    expect(deaeratorTapFlow(deaerator, extraction(fullOpen, 50), 40)).toBe(0)
  })
  test("measures the margin from the vessel pressure when air raises it above the setpoint", () => {
    const airy: DeaeratorState = { ...deaerator, pressure: fullOpen }
    expect(deaeratorTapFlow(airy, extraction(fullOpen), 200)).toBe(0)
  })
})

describe("isAtDeaeratorHighHigh", () => {
  test("is at the trip from the high-high level up", () => {
    const at = (share: number): boolean => isAtDeaeratorHighHigh({ ...deaerator, waterVolume: CstDeaerator.TotalVolume * share })
    expect(at(CstDeaerator.HighHighLevel - 0.01)).toBe(false)
    expect(at(CstDeaerator.HighHighLevel)).toBe(true)
  })
})
