import { describe, expect, test } from "vitest"
import { runChecked } from "../scenario-checks"
import { gridPlantTrip, TripAt } from "../scenarios/grid-plant-trip"

// The numbers for a plant trip at full load (125 MW) go into docs/plant/design-basis.md and turbine.md (#209)
describe("grid-plant-trip", () => {
  const { samples, nadir } = runChecked(gridPlantTrip)
  const before = samples.filter((s) => s.time < TripAt)
  const after = samples.filter((s) => s.time >= TripAt)

  test("the plant has carried its load with the frequency inside the sync window and the grid settled before the trip", () => {
    expect(before[before.length - 1].state.Turbine.electricOutput).toBeGreaterThan(124)
    for (const { state } of before.filter((s) => s.time > 60)) expect(Math.abs(state.Grid.frequency - 50)).toBeLessThan(0.033)
    expect(Math.abs(before[before.length - 1].state.Grid.frequency - 50)).toBeLessThan(0.01)
  })

  test("goal: the frequency falls with a RoCoF of about 0.5 Hz/s to a nadir under 49 Hz (the shedding stage of #212, reported, not tuned)", () => {
    expect(Math.min(...after.map((s) => s.state.Grid.rocof))).toBeLessThan(-0.4)
    expect(nadir?.frequency).toBeGreaterThan(48.5)
    expect(nadir?.frequency).toBeLessThan(49)
    expect(nadir?.time).toBeGreaterThan(TripAt)
    expect(nadir?.time).toBeLessThan(TripAt + 10)
  })

  test("goal: the frequency is back inside the standard range (±0.2 Hz) within a minute and restored to 50.00 Hz within 15 minutes", () => {
    const lastOutside = after.filter((s) => Math.abs(s.state.Grid.frequency - 50) > 0.2).at(-1)
    expect((lastOutside?.time ?? TripAt) - TripAt).toBeLessThan(60)
    const at15 = after.find((s) => s.time >= TripAt + 900)
    expect(Math.abs((at15?.state.Grid.frequency ?? 0) - 50)).toBeLessThan(0.01)
  })

  test("the trip uses the spare: the rest of the grid ends at its ceiling, carrying the whole town and the auxiliary load", () => {
    const last = after[after.length - 1].state
    expect(last.Grid.restOfGrid).toBeGreaterThan(1000)
    expect(last.Grid.restOfGrid).toBeLessThan(1010)
  })
})
