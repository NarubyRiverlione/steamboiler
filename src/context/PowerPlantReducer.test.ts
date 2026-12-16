import { describe, expect, test } from "vitest"
import { CstDeaerator, CstOil, CstSimulation, CstSuperheater } from "./const"
import PowerPlantAction from "./PowerPlantActions"
import PowerPlantState, { SpeedMode } from "./PowerPlantState"
import PowerPlantTick from "./PowerPlantTick"
import { makeInitialState, powerPlantReducer } from "./PowerPlantReducer"
import { ratedOutputMW } from "../utils/turbineCalculations"
import { isVitalBusLive } from "./SafetyBus"

const { CstBoiler, CstCondenser, CstTurbine } = CstSimulation
// The lube oil pump runs: the turbine valve may open (ADR 0050)
const base: PowerPlantState = { ...makeInitialState(), Oil: { pumpRunning: true, headerPressure: CstOil.NominalPressure } }
const reduce = (action: PowerPlantAction, state: PowerPlantState = base) => powerPlantReducer(state, action)

describe("powerPlantReducer", () => {
  test("SIMULATE_TICK advances the plant by one tick", () => {
    expect(reduce({ type: "SIMULATE_TICK" })).toEqual(PowerPlantTick(base))
  })

  test("LOAD_STATE replaces the whole state", () => {
    const burning: PowerPlantState = reduce({ type: "SET_GAS_RATE", payload: { gasRateCommand: 0.5 } })
    expect(reduce({ type: "LOAD_STATE", payload: { state: burning } })).toBe(burning)
    expect(reduce({ type: "LOAD_STATE", payload: { state: base } }, burning)).toBe(base)
  })

  describe("boiler", () => {
    test("the gas knob sets the rate command and leaves the gas flow to the tick", () => {
      const turned: PowerPlantState = reduce({ type: "SET_GAS_RATE", payload: { gasRateCommand: 0.6 } })
      expect(turned.Boiler.gasRateCommand).toBe(0.6)
      expect(turned.Boiler.gasFlow).toBe(0)
    })

    test("the command is clamped to the knob travel", () => {
      expect(reduce({ type: "SET_GAS_RATE", payload: { gasRateCommand: 7 } }).Boiler.gasRateCommand).toBe(1)
      expect(reduce({ type: "SET_GAS_RATE", payload: { gasRateCommand: -7 } }).Boiler.gasRateCommand).toBe(-1)
    })

    describe("burner trip", () => {
      const lowLowVolume: number = CstBoiler.TotalVolume * CstBoiler.BurnerLowLowLevel - 1
      const raise = (gasRateCommand: number): PowerPlantAction => ({
        type: "SET_GAS_RATE",
        payload: { gasRateCommand },
      })
      const tripped: PowerPlantState = {
        ...base,
        Boiler: { ...base.Boiler, waterVolume: lowLowVolume, burnerTripped: true },
      }

      test("turning the knob up is refused while the water is below the burner low-low level", () => {
        const next: PowerPlantState = reduce(raise(1), tripped)
        expect(next.Boiler.gasRateCommand).toBe(0)
        expect(next.Boiler.gasFlow).toBe(0)
        expect(next.Boiler.burnerTripped).toBe(true)
      })

      test("a trip in the tick centres the knob and zeroes the gas", () => {
        const burning: PowerPlantState = {
          ...base,
          Boiler: { ...base.Boiler, waterVolume: lowLowVolume, gasFlow: 5000, gasRateCommand: 0.8 },
        }
        const next: PowerPlantState = reduce({ type: "SIMULATE_TICK" }, burning)
        expect(next.Boiler.burnerTripped).toBe(true)
        expect(next.Boiler.gasFlow).toBe(0)
        expect(next.Boiler.gasRateCommand).toBe(0)
      })

      test("a raise past the dead zone is refused while the trip is latched, even with the water back (ADR 0043)", () => {
        const refilled: PowerPlantState = {
          ...tripped,
          Boiler: { ...tripped.Boiler, waterVolume: lowLowVolume + 2 },
        }
        expect(reduce(raise(0.5), refilled)).toBe(refilled)
      })

      test("a raise after the trip reset turns the knob and leaves the flag clear", () => {
        const refilled: PowerPlantState = {
          ...tripped,
          Boiler: { ...tripped.Boiler, waterVolume: lowLowVolume + 2 },
        }
        const next: PowerPlantState = reduce(raise(0.5), reduce({ type: "RESET_TRIP", payload: { trip: "burner" } }, refilled))
        expect(next.Boiler.gasRateCommand).toBe(0.5)
        expect(next.Boiler.burnerTripped).toBe(false)
      })

      test("a deflection inside the dead zone does not restart the burner", () => {
        const refilled: PowerPlantState = {
          ...tripped,
          Boiler: { ...tripped.Boiler, waterVolume: lowLowVolume + 2 },
        }
        expect(reduce(raise(CstBoiler.GasRateDeadZone), refilled).Boiler.burnerTripped).toBe(true)
      })

      test("the gas ramps up from 0 after the restart", () => {
        const refilled: PowerPlantState = {
          ...tripped,
          Boiler: { ...tripped.Boiler, waterVolume: lowLowVolume + 2 },
        }
        const reset: PowerPlantState = reduce({ type: "RESET_TRIP", payload: { trip: "burner" } }, refilled)
        const next: PowerPlantState = reduce({ type: "SIMULATE_TICK" }, reduce(raise(1), reset))
        expect(next.Boiler.gasFlow).toBeGreaterThan(0)
        expect(next.Boiler.gasFlow).toBeLessThan(CstBoiler.GasRateMax)
      })

      test("centring or lowering the knob is always allowed and leaves the trip as it was", () => {
        for (const command of [0, -1]) {
          const next: PowerPlantState = reduce(raise(command), tripped)
          expect(next.Boiler.burnerTripped).toBe(true)
        }
      })
    })

    test("drain valve toggles", () => {
      const opened = reduce({ type: "TOGGLE_DRAIN_VALVE" })
      expect(opened.Boiler.drainValveOpen).toBe(true)
      expect(reduce({ type: "TOGGLE_DRAIN_VALVE" }, opened).Boiler.drainValveOpen).toBe(false)
    })
  })

  describe("condenser", () => {
    test("air extraction pump and SJAE are set on and off", () => {
      const on = reduce({ type: "SET_AIR_EXTRACTION_PUMP_ENABLED", payload: { isAirExtractionPumpEnabled: true } })
      expect(on.Condenser.isAirExtractionPumpEnabled).toBe(true)
      expect(
        reduce({ type: "SET_AIR_EXTRACTION_PUMP_ENABLED", payload: { isAirExtractionPumpEnabled: false } }, on)
          .Condenser.isAirExtractionPumpEnabled,
      ).toBe(false)
      expect(reduce({ type: "SET_SJAE_ENABLED", payload: { isSjaeEnabled: true } }).Condenser.isSjaeEnabled).toBe(
        true,
      )
    })

    test("a tripped air pump cannot be started but can be stopped (#166)", () => {
      const cold: PowerPlantState = makeInitialState()
      const tripped: PowerPlantState = { ...cold, Condenser: { ...cold.Condenser, airPumpTripped: true } }
      const start = reduce({ type: "SET_AIR_EXTRACTION_PUMP_ENABLED", payload: { isAirExtractionPumpEnabled: true } }, tripped)
      expect(start.Condenser.isAirExtractionPumpEnabled).toBe(false)
    })

    const valves = [
      (delta: number): PowerPlantAction => ({ type: "SET_SJAE_VALVE_POSITION", payload: { sjaeValvePosition: delta } }),
      (delta: number): PowerPlantAction => ({
        type: "SET_RECIRCULATION_PUMP_VALVE_POSITION",
        payload: { recirculationPumpValvePosition: delta },
      }),
      (delta: number): PowerPlantAction => ({
        type: "SET_CONDENSATION_PUMP_VALVE_POSITION",
        payload: { condensationPumpValvePosition: delta },
      }),
      (delta: number): PowerPlantAction => ({
        type: "SET_MAKEUP_VALVE_POSITION",
        payload: { makeupValvePosition: delta },
      }),
      (delta: number): PowerPlantAction => ({
        type: "SET_REJECT_VALVE_POSITION",
        payload: { rejectValvePosition: delta },
      }),
    ]
    const fields = [
      "sjaeValvePosition",
      "recirculationPumpValvePosition",
      "condensationPumpValvePosition",
      "makeupValvePosition",
      "rejectValvePosition",
    ] as const

    test.each([0, 1, 2, 3, 4])("valve %i moves by its delta and stays within 0..1", (i) => {
      const position = (s: PowerPlantState) => s.Condenser[fields[i]]
      const opened = reduce(valves[i](0.25))
      expect(position(opened)).toBe(0.25)
      expect(position(reduce(valves[i](-0.1), opened))).toBeCloseTo(0.15)
      expect(position(reduce(valves[i](5)))).toBe(1)
      expect(position(reduce(valves[i](-5), opened))).toBe(0)
    })
  })

  describe("condensation pump low-low", () => {
    const lowLow = CstCondenser.HotwellLowLow
    const atLevel = (level: number, extra: Partial<PowerPlantState["Condenser"]> = {}): PowerPlantState => ({
      ...base,
      Condenser: { ...base.Condenser, hotwellWaterVolume: level * CstCondenser.TotalVolume, ...extra },
    })
    const pump = (delta: number, state: PowerPlantState) =>
      reduce({ type: "SET_CONDENSATION_PUMP_VALVE_POSITION", payload: { condensationPumpValvePosition: delta } }, state)
        .Condenser

    test("opening is refused below low-low and the state is unchanged", () => {
      const state = atLevel(lowLow - 0.01)
      expect(
        reduce(
          { type: "SET_CONDENSATION_PUMP_VALVE_POSITION", payload: { condensationPumpValvePosition: 0.1 } },
          state,
        ),
      ).toBe(state)
    })

    test("opening is allowed at and above low-low", () => {
      expect(pump(0.1, atLevel(lowLow)).condensationPumpValvePosition).toBe(0.1)
      expect(pump(0.1, atLevel(0.7)).condensationPumpValvePosition).toBe(0.1)
    })

    test("closing is allowed below low-low", () => {
      expect(pump(-0.1, atLevel(lowLow - 0.01, { condensationPumpValvePosition: 0.3 })).condensationPumpValvePosition).toBeCloseTo(0.2)
    })

    test("an opening is refused while the trip is latched, even above low-low; the flag only goes with a reset", () => {
      const tripped = (level: number) => atLevel(level, { condensationPumpTripped: true })
      const state = tripped(lowLow)
      expect(reduce({ type: "SET_CONDENSATION_PUMP_VALVE_POSITION", payload: { condensationPumpValvePosition: 0.1 } }, state)).toBe(state)
      expect(pump(-0.1, tripped(lowLow)).condensationPumpTripped).toBe(true)
      const reset: PowerPlantState = reduce({ type: "RESET_TRIP", payload: { trip: "condensationPump" } }, state)
      expect(pump(0.1, reset).condensationPumpValvePosition).toBe(0.1)
    })
  })

  describe("feed pump (#112)", () => {
    const lowLow = CstDeaerator.LowLowLevel
    const atLevel = (level: number, extra: Partial<PowerPlantState["Deaerator"]> = {}): PowerPlantState => ({
      ...base,
      Deaerator: { ...base.Deaerator, waterVolume: level * CstDeaerator.TotalVolume, ...extra },
    })
    const pump = (delta: number, state: PowerPlantState): PowerPlantState["Deaerator"] =>
      reduce({ type: "SET_FEED_PUMP_VALVE_POSITION", payload: { feedPumpValvePosition: delta } }, state).Deaerator

    test("moves by its delta and stays within 0..1", () => {
      const opened = pump(0.25, atLevel(0.5))
      expect(opened.feedPumpValvePosition).toBe(0.25)
      expect(pump(-0.1, { ...base, Deaerator: opened }).feedPumpValvePosition).toBeCloseTo(0.15)
      expect(pump(5, atLevel(0.5)).feedPumpValvePosition).toBe(1)
      expect(pump(-5, { ...base, Deaerator: opened }).feedPumpValvePosition).toBe(0)
    })

    test("opening is refused below low-low and the state is unchanged", () => {
      const state = atLevel(lowLow - 0.01)
      expect(reduce({ type: "SET_FEED_PUMP_VALVE_POSITION", payload: { feedPumpValvePosition: 0.1 } }, state)).toBe(state)
    })

    test("opening is allowed at low-low and closing below it", () => {
      expect(pump(0.1, atLevel(lowLow)).feedPumpValvePosition).toBe(0.1)
      expect(pump(-0.1, atLevel(lowLow - 0.01, { feedPumpValvePosition: 0.3 })).feedPumpValvePosition).toBeCloseTo(0.2)
    })

    test("an opening is refused while the trip is latched, even above low-low; the flag only goes with a reset", () => {
      const state: PowerPlantState = atLevel(lowLow, { feedPumpTripped: true })
      expect(reduce({ type: "SET_FEED_PUMP_VALVE_POSITION", payload: { feedPumpValvePosition: 0.1 } }, state)).toBe(state)
      expect(pump(-0.1, state).feedPumpTripped).toBe(true)
      const reset: PowerPlantState = reduce({ type: "RESET_TRIP", payload: { trip: "feedPump" } }, state)
      expect(pump(0.1, reset).feedPumpValvePosition).toBe(0.1)
    })
  })

  describe("feed pump at the boiler high-high level (#62, ADR 0041)", () => {
    const high = CstBoiler.HighHighLevel
    const boilerAt = (level: number, tripped = false): PowerPlantState => ({
      ...base,
      Boiler: { ...base.Boiler, waterVolume: level * CstBoiler.TotalVolume, boilerLevelHighTripped: tripped },
      Deaerator: { ...base.Deaerator, waterVolume: 0.5 * CstDeaerator.TotalVolume },
    })
    const move = (delta: number, state: PowerPlantState): PowerPlantState =>
      reduce({ type: "SET_FEED_PUMP_VALVE_POSITION", payload: { feedPumpValvePosition: delta } }, state)

    test("opening is refused at 70% and above, the state is unchanged", () => {
      const state: PowerPlantState = boilerAt(high, true)
      expect(move(0.1, state)).toBe(state)
      expect(move(0.1, boilerAt(high + 0.1))).toEqual(boilerAt(high + 0.1))
    })

    test("opening is allowed below 70%", () => {
      expect(move(0.1, boilerAt(high - 0.001)).Deaerator.feedPumpValvePosition).toBe(0.1)
    })

    test("closing is always allowed", () => {
      const open: PowerPlantState = { ...boilerAt(high), Deaerator: { ...boilerAt(high).Deaerator, feedPumpValvePosition: 0.3 } }
      expect(move(-0.1, open).Deaerator.feedPumpValvePosition).toBeCloseTo(0.2)
    })

    test("an opening is refused while the flag is latched, even below 70%; the flag only goes with a reset", () => {
      const state: PowerPlantState = boilerAt(high - 0.05, true)
      expect(move(0.1, state)).toBe(state)
      expect(move(-0.1, state).Boiler.boilerLevelHighTripped).toBe(true)
      const reset: PowerPlantState = reduce({ type: "RESET_TRIP", payload: { trip: "boilerHighHigh" } }, state)
      expect(move(0.1, reset).Deaerator.feedPumpValvePosition).toBe(0.1)
    })
  })

  describe("turbine", () => {
    const atPressure = (pressure: number): PowerPlantState => ({ ...base, Boiler: { ...base.Boiler, pressure } })

    test("main steam valve only opens above the minimum pressure", () => {
      const min = CstTurbine.MainSteamValveMinimumPressure
      expect(reduce({ type: "TOGGLE_MAIN_STEAM_VALVE" }, atPressure(min)).Turbine.mainSteamValve).toBe(false)
      expect(reduce({ type: "TOGGLE_MAIN_STEAM_VALVE" }, atPressure(min + 0.1)).Turbine.mainSteamValve).toBe(true)
    })

    test("main steam valve closes when open, at any pressure", () => {
      const open = reduce({ type: "TOGGLE_MAIN_STEAM_VALVE" }, atPressure(20))
      expect(reduce({ type: "TOGGLE_MAIN_STEAM_VALVE" }, open).Turbine.mainSteamValve).toBe(false)
      const openLowPressure = { ...open, Boiler: { ...open.Boiler, pressure: 1 } }
      expect(reduce({ type: "TOGGLE_MAIN_STEAM_VALVE" }, openLowPressure).Turbine.mainSteamValve).toBe(false)
    })

    test.each([
      ["ADJUST_STEAM_BYPASS_VALVE", "bypassValvePosition"],
      ["ADJUST_STEAM_TURBINE_VALVE", "turbineValvePosition"],
    ] as const)("%s moves %s by its delta and stays within 0..1", (type, field) => {
      const act = (delta: number): PowerPlantAction =>
        type === "ADJUST_STEAM_BYPASS_VALVE"
          ? { type, payload: { bypassValvePosition: delta } }
          : { type, payload: { turbineValvePosition: delta } }
      // under vacuum and with the rotor on the turning gear, so the turbine valve may open
      const vacuum = { ...base, Condenser: { ...base.Condenser, pressure: CstCondenser.VacuumLimit }, Turbine: { ...base.Turbine, turningGearEngaged: true } }
      const opened = reduce(act(0.3), vacuum)
      expect(opened.Turbine[field]).toBe(0.3)
      expect(reduce(act(5), vacuum).Turbine[field]).toBe(1)
      expect(reduce(act(-5), opened).Turbine[field]).toBe(0)
    })

    describe("overspeed limit", () => {
      const limit = CstSimulation.CstTurbine.MaxRPM
      // a good vacuum, so only the speed can refuse
      const atRpm = (rpm: number, turbineValvePosition = 0): PowerPlantState => ({
        ...base,
        Condenser: { ...base.Condenser, pressure: CstCondenser.VacuumLimit },
        Turbine: { ...base.Turbine, rpm, turbineValvePosition },
      })
      const turbineValve = (delta: number, state: PowerPlantState) =>
        reduce({ type: "ADJUST_STEAM_TURBINE_VALVE", payload: { turbineValvePosition: delta } }, state).Turbine

      test("opening is refused at the limit and above, and the state is unchanged", () => {
        for (const rpm of [limit, limit + 1]) {
          const state = atRpm(rpm, 0.2)
          expect(reduce({ type: "ADJUST_STEAM_TURBINE_VALVE", payload: { turbineValvePosition: 0.1 } }, state)).toBe(state)
        }
      })

      test("opening is allowed just below the limit", () => {
        expect(turbineValve(0.1, atRpm(limit - 0.1)).turbineValvePosition).toBe(0.1)
      })

      test("closing is always allowed", () => {
        expect(turbineValve(-0.1, atRpm(limit + 100, 0.3)).turbineValvePosition).toBeCloseTo(0.2)
      })

      test("an opening is refused while the trip is latched, even below the limit", () => {
        const state = atRpm(limit - 1)
        const tripped: PowerPlantState = { ...state, Turbine: { ...state.Turbine, turbineTripped: true } }
        expect(reduce({ type: "ADJUST_STEAM_TURBINE_VALVE", payload: { turbineValvePosition: 0.1 } }, tripped)).toBe(tripped)
      })
    })

    describe("vacuum limit", () => {
      const limit = CstCondenser.VacuumLimit
      const atCondenser = (pressure: number, turbineValvePosition = 0): PowerPlantState => ({
        ...base,
        Condenser: { ...base.Condenser, pressure },
        Turbine: { ...base.Turbine, turbineValvePosition, turningGearEngaged: true }, // the rotor turns, so only the vacuum can refuse
      })
      const turbineValve = (delta: number, state: PowerPlantState) =>
        reduce({ type: "ADJUST_STEAM_TURBINE_VALVE", payload: { turbineValvePosition: delta } }, state).Turbine

      test("the limit is 327 mbar absolute (-0.7 kg/cm² gauge, design-basis.md)", () => {
        expect(limit).toBe(327)
      })

      test("opening is refused just above the limit and the state is unchanged", () => {
        const state = atCondenser(limit + 0.1, 0.2)
        expect(reduce({ type: "ADJUST_STEAM_TURBINE_VALVE", payload: { turbineValvePosition: 0.1 } }, state)).toBe(
          state,
        )
      })

      test("opening is allowed at and just below the limit", () => {
        expect(turbineValve(0.1, atCondenser(limit)).turbineValvePosition).toBe(0.1)
        expect(turbineValve(0.1, atCondenser(limit - 0.1)).turbineValvePosition).toBe(0.1)
      })

      test("closing is allowed above the limit", () => {
        expect(turbineValve(-0.1, atCondenser(limit + 100, 0.3)).turbineValvePosition).toBeCloseTo(0.2)
      })

      test("an opening is refused while the trip is latched, even at the limit; closing leaves the flag set", () => {
        const state = atCondenser(limit)
        const tripped: PowerPlantState = { ...state, Turbine: { ...state.Turbine, turbineTripped: true } }
        expect(reduce({ type: "ADJUST_STEAM_TURBINE_VALVE", payload: { turbineValvePosition: 0.1 } }, tripped)).toBe(tripped)
        expect(turbineValve(-0.1, tripped).turbineTripped).toBe(true)
      })
    })

    describe("speed modes", () => {
      const turbine = (patch: Partial<PowerPlantState["Turbine"]>): PowerPlantState => ({
        ...base,
        Turbine: { ...base.Turbine, ...patch },
      })
      const setMode = (speedMode: SpeedMode, state: PowerPlantState) =>
        reduce({ type: "SET_SPEED_MODE", payload: { speedMode } }, state)
      const select = (runUpPoint: number, state: PowerPlantState) =>
        reduce({ type: "SELECT_RUN_UP_POINT", payload: { runUpPoint } }, state)
      const open = { mainSteamValve: true }

      test("starts in Free at the default run-up point", () => {
        expect(base.Turbine.speedMode).toBe("free")
        expect(base.Turbine.runUpPoint).toBe(CstTurbine.SyncRPM)
        expect(CstTurbine.RunUpPoints).toEqual([500, 1500, 2500, 3000])
      })

      test("Free is always allowed", () => {
        for (const mode of ["rampUp", "hold"] as const) {
          expect(setMode("free", turbine({ ...open, speedMode: mode })).Turbine.speedMode).toBe("free")
        }
        expect(setMode("free", base)).toEqual(base)
      })

      test("Ramp up starts the reference at the current speed", () => {
        const next = setMode("rampUp", turbine({ ...open, rpm: 700, runUpPoint: 1500, pidIntegralError: 0.5 })).Turbine
        expect(next).toMatchObject({ speedMode: "rampUp", speedReference: 700, pidIntegralError: 0 })
      })

      test("Ramp up is refused with the main steam valve closed or a point not above the speed", () => {
        const closed = turbine({ rpm: 700, runUpPoint: 1500 })
        expect(setMode("rampUp", closed)).toBe(closed)
        for (const rpm of [1500, 1800]) {
          const notAbove = turbine({ ...open, rpm, runUpPoint: 1500 })
          expect(setMode("rampUp", notAbove)).toBe(notAbove)
        }
      })

      test("Hold engages within ±5 rpm of the point and is refused outside it", () => {
        const window = CstTurbine.HoldEngageWindow
        expect(window).toBe(5)
        for (const rpm of [1500 - window, 1500, 1500 + window]) {
          const next = setMode("hold", turbine({ ...open, rpm, runUpPoint: 1500 })).Turbine
          expect(next).toMatchObject({ speedMode: "hold", speedReference: 1500 })
        }
        for (const rpm of [1500 - window - 1, 1500 + window + 1]) {
          const outside = turbine({ ...open, rpm, runUpPoint: 1500 })
          expect(setMode("hold", outside)).toBe(outside)
        }
      })

      test("selecting a point in Free only selects the target", () => {
        const next = select(2500, turbine({ rpm: 3000 })).Turbine
        expect(next).toMatchObject({ runUpPoint: 2500, speedMode: "free" })
      })

      test("a value that is not a run-up point is refused", () => {
        expect(select(1234, base)).toBe(base)
      })

      test("a point above the speed starts Ramp up from Hold, from the current speed", () => {
        const hold = turbine({ ...open, speedMode: "hold", rpm: 500, runUpPoint: 500, speedReference: 500 })
        expect(select(1500, hold).Turbine).toMatchObject({
          runUpPoint: 1500,
          speedMode: "rampUp",
          speedReference: 500,
        })
      })

      test("a point above the speed retargets a running Ramp up and keeps its reference and integral", () => {
        const ramp = turbine({ ...open, speedMode: "rampUp", rpm: 900, runUpPoint: 1500, speedReference: 920, pidIntegralError: 0.2 })
        expect(select(2500, ramp).Turbine).toMatchObject({
          runUpPoint: 2500,
          speedMode: "rampUp",
          speedReference: 920,
          pidIntegralError: 0.2,
        })
      })

      test("a point at or below the speed is refused in Ramp up and Hold", () => {
        for (const speedMode of ["rampUp", "hold"] as const) {
          for (const point of [500, 1500]) {
            const state = turbine({ ...open, speedMode, rpm: 1500, runUpPoint: 2500, speedReference: 1500 })
            expect(select(point, state)).toBe(state)
          }
        }
      })

      test("a point is refused in Ramp up or Hold with the main steam valve closed", () => {
        const state = turbine({ speedMode: "hold", rpm: 500, runUpPoint: 500 })
        expect(select(1500, state)).toBe(state)
      })
    })

    describe("auto-sync switch (#203)", () => {
      const holding = (patch: Partial<PowerPlantState["Turbine"]> = {}): PowerPlantState => ({
        ...base,
        Turbine: { ...base.Turbine, speedMode: "hold", runUpPoint: CstTurbine.SyncRPM, rpm: CstTurbine.SyncRPM - 1, generatorBreaker: false, ...patch },
      })
      const setAuto = (on: boolean, state: PowerPlantState): PowerPlantState => reduce({ type: "SET_AUTO_SYNC", payload: { on } }, state)

      test("turns on in Hold at the 3000 rpm run-up point", () => {
        expect(setAuto(true, holding()).Turbine.autoSync).toBe(true)
      })

      test.each([
        ["Free", { speedMode: "free" as const }],
        ["Ramp up", { speedMode: "rampUp" as const }],
        ["Synchronised", { speedMode: "synchronised" as const }],
        ["Hold at another run-up point", { runUpPoint: 1500 }],
        ["the breaker closed", { generatorBreaker: true }],
      ])("is refused in %s", (_name, patch) => {
        const state: PowerPlantState = holding(patch)
        expect(setAuto(true, state)).toBe(state)
      })

      test("turns off by hand", () => {
        const on: PowerPlantState = setAuto(true, holding())
        expect(setAuto(false, on).Turbine.autoSync).toBe(false)
      })

      test("ignores commands with the vital bus dead", () => {
        const dead: PowerPlantState = { ...holding(), vitalFeedBreaker: false, emyBreaker: false }
        expect(isVitalBusLive(dead)).toBe(false)
        expect(setAuto(true, dead)).toBe(dead)
      })
    })

    describe("generator breaker", () => {
      const atRpm = (rpm: number): PowerPlantState => ({ ...base, Turbine: { ...base.Turbine, rpm } })
      const toggle = (state: PowerPlantState) => reduce({ type: "TOGGLE_GENERATOR_BREAKER" }, state).Turbine

      test("closes only at a slip of 0 to +SyncSlipMax rpm (#203)", () => {
        const max = CstTurbine.SyncSlipMax
        expect(CstTurbine.SyncRPM).toBe(3000)
        expect(toggle(atRpm(CstTurbine.SyncRPM)).generatorBreaker).toBe(true)
        expect(toggle(atRpm(CstTurbine.SyncRPM + max)).generatorBreaker).toBe(true)
        expect(toggle(atRpm(CstTurbine.SyncRPM - 1)).generatorBreaker).toBe(false)
        expect(toggle(atRpm(CstTurbine.SyncRPM + max + 1)).generatorBreaker).toBe(false)
        expect(toggle(atRpm(CstTurbine.MaxRPM)).generatorBreaker).toBe(false)
        expect(toggle(atRpm(0)).generatorBreaker).toBe(false)
      })

      test("a close outside the window leaves the state unchanged", () => {
        const outside: PowerPlantState = atRpm(CstTurbine.SyncRPM - 1)
        expect(reduce({ type: "TOGGLE_GENERATOR_BREAKER" }, outside)).toBe(outside)
      })

      test("opens when closed", () => {
        const closed = reduce({ type: "TOGGLE_GENERATOR_BREAKER" }, atRpm(CstTurbine.SyncRPM))
        expect(toggle(closed).generatorBreaker).toBe(false)
      })

      // The tile stays lit after a reverse power opening until a new sync (#202)
      test("a new close puts out the REVERSE POWER tile", () => {
        const afterRelay: PowerPlantState = { ...base, Turbine: { ...base.Turbine, rpm: CstTurbine.SyncRPM, reversePowerTripped: true } }
        expect(toggle(afterRelay).reversePowerTripped).toBe(false)
        expect(toggle(atRpm(0)).reversePowerTripped).toBe(false)
      })

      // The tiles stay lit after an ANSI 81 opening until a new sync (#211)
      test("a new close puts out the UNDER FREQUENCY and OVER FREQUENCY tiles", () => {
        const afterRelay: PowerPlantState = { ...base, Turbine: { ...base.Turbine, rpm: CstTurbine.SyncRPM, underFrequencyTripped: true, overFrequencyTripped: true } }
        expect(toggle(afterRelay).underFrequencyTripped).toBe(false)
        expect(toggle(afterRelay).overFrequencyTripped).toBe(false)
      })

      describe("Synchronised mode (#135)", () => {
        const speedModes: SpeedMode[] = ["free", "rampUp", "hold"]
        const synced = (speedMode: SpeedMode): PowerPlantState => ({
          ...base,
          Turbine: { ...base.Turbine, rpm: CstTurbine.SyncRPM + 1, speedMode, speedReference: 1234, pidIntegralError: 5 },
        })
        const closedState: PowerPlantState = reduce({ type: "TOGGLE_GENERATOR_BREAKER" }, synced("hold"))

        test.each(speedModes)("closing from %s enters synchronised at 3000 with the integral cleared", (speedMode) => {
          const { speedMode: mode, speedReference, pidIntegralError, generatorBreaker, runUpPoint } = toggle(synced(speedMode))
          expect([generatorBreaker, mode, speedReference, pidIntegralError, runUpPoint]).toEqual([true, "synchronised", CstTurbine.SyncRPM, 0, CstTurbine.SyncRPM])
        })

        test("a refused close (out of the window) leaves the mode alone", () => {
          const state: PowerPlantState = { ...synced("rampUp"), Turbine: { ...synced("rampUp").Turbine, rpm: 2000 } }
          expect(toggle(state).speedMode).toBe("rampUp")
        })

        test.each(speedModes)("with the breaker closed SET_SPEED_MODE %s leaves the state unchanged", (speedMode) => {
          expect(reduce({ type: "SET_SPEED_MODE", payload: { speedMode } }, closedState)).toBe(closedState)
        })

        test.each(CstTurbine.RunUpPoints)("with the breaker closed SELECT_RUN_UP_POINT %s leaves the state unchanged", (runUpPoint) => {
          expect(reduce({ type: "SELECT_RUN_UP_POINT", payload: { runUpPoint } }, closedState)).toBe(closedState)
        })

        // A load rejection (#201, ADR 0027): the speed controls take over at sync speed, the shaft is free from the next tick
        test("opening by hand ends Synchronised in Hold at 3000 rpm, the integral cleared", () => {
          const opened = toggle({ ...closedState, Turbine: { ...closedState.Turbine, pidIntegralError: 7, runUpPoint: 1500 } })
          expect([opened.generatorBreaker, opened.speedMode, opened.pidIntegralError, opened.speedReference, opened.runUpPoint]).toEqual([
            false,
            "hold",
            0,
            CstTurbine.SyncRPM,
            CstTurbine.SyncRPM,
          ])
        })

        test("opening by hand in Free (after a trip) stays in Free", () => {
          const tripped: PowerPlantState = { ...closedState, Turbine: { ...closedState.Turbine, speedMode: "free", turbineTripped: true } }
          expect(toggle(tripped).speedMode).toBe("free")
        })

        describe("hand valve steps (#201)", () => {
          const step = (delta: number, state: PowerPlantState): PowerPlantState =>
            reduce({ type: "ADJUST_STEAM_TURBINE_VALVE", payload: { turbineValvePosition: delta } }, state)
          // oil on the header and a good vacuum, so only the MW controller can refuse an opening
          const owned: PowerPlantState = {
            ...closedState,
            Oil: { pumpRunning: true, headerPressure: CstOil.NominalPressure },
            Condenser: { ...closedState.Condenser, pressure: CstCondenser.OptimalPressure },
            Turbine: { ...closedState.Turbine, turbineValvePosition: 0.4 },
          }

          test.each([0.1, -0.1])("a step of %s is refused while the MW controller owns the valve", (delta) => {
            expect(step(delta, owned)).toBe(owned)
          })

          test("are allowed in Free with the breaker closed (after a trip reset): no controller owns the valve", () => {
            const free: PowerPlantState = { ...owned, Turbine: { ...owned.Turbine, speedMode: "free" } }
            expect(step(-0.1, free).Turbine.turbineValvePosition).toBeCloseTo(0.3, 9)
            expect(step(0.1, free).Turbine.turbineValvePosition).toBeCloseTo(0.5, 9)
          })
        })
      })
    })
  })

  describe("load setpoint", () => {
    const withTurbine = (patch: Partial<PowerPlantState["Turbine"]>): PowerPlantState => ({
      ...base,
      Turbine: { ...base.Turbine, ...patch },
    })
    const setLoad = (loadSetpoint: number, state: PowerPlantState) =>
      reduce({ type: "SET_LOAD_SETPOINT", payload: { loadSetpoint } }, state)

    test("is refused with the breaker open and leaves the state unchanged", () => {
      const state = withTurbine({ generatorBreaker: false })
      expect(setLoad(50, state)).toBe(state)
    })

    test("is set with the breaker closed, in any speed mode", () => {
      for (const speedMode of ["free", "rampUp", "hold"] as const) {
        const state = withTurbine({ generatorBreaker: true, speedMode })
        expect(setLoad(50, state).Turbine.loadSetpoint).toBe(50)
      }
    })

    test("is limited to 0 up to the load setpoint limit, above the rated output", () => {
      const state = withTurbine({ generatorBreaker: true })
      expect(setLoad(-5, state).Turbine.loadSetpoint).toBe(0)
      expect(setLoad(1000, state).Turbine.loadSetpoint).toBe(CstTurbine.LoadSetpointLimit)
      expect(CstTurbine.LoadSetpointLimit).toBeGreaterThan(ratedOutputMW)
    })

    test("opening the breaker by hand drops the load, the reference and the setpoint to 0", () => {
      const state = withTurbine({ generatorBreaker: true, rpm: CstTurbine.SyncRPM, electricOutput: 40, loadSetpoint: 60, loadReference: 50 })
      const opened = reduce({ type: "TOGGLE_GENERATOR_BREAKER" }, state).Turbine
      expect(opened.generatorBreaker).toBe(false)
      expect(opened.electricOutput).toBe(0)
      expect(opened.loadSetpoint).toBe(0)
      expect(opened.loadReference).toBe(0)
    })

    test("closing the breaker starts with no load", () => {
      const closed = reduce({ type: "TOGGLE_GENERATOR_BREAKER" }, withTurbine({ rpm: CstTurbine.SyncRPM })).Turbine
      expect(closed.generatorBreaker).toBe(true)
      expect(closed.loadSetpoint).toBe(0)
    })
  })

  describe("deaerator", () => {
    test("the start-up vent opens and closes on the toggle, and nothing else changes", () => {
      const opened: PowerPlantState = reduce({ type: "TOGGLE_DEAERATOR_VENT" })
      expect(opened.Deaerator.startUpVentOpen).toBe(true)
      expect({ ...opened.Deaerator, startUpVentOpen: false }).toEqual(base.Deaerator)
      expect(reduce({ type: "TOGGLE_DEAERATOR_VENT" }, opened).Deaerator.startUpVentOpen).toBe(false)
      expect(opened.Boiler).toBe(base.Boiler)
    })

    test("the cold plant starts with the vent shut and the vessel full of air at atmospheric pressure", () => {
      expect(base.Deaerator.startUpVentOpen).toBe(false)
      expect(base.Deaerator.airMass).toBeGreaterThan(80)
      expect(base.Deaerator.pressure).toBeCloseTo(1.01325, 5)
    })
  })

  test("leaves the other subsystems untouched", () => {
    const next = reduce({ type: "SELECT_RUN_UP_POINT", payload: { runUpPoint: 500 } })
    expect(next.Boiler).toBe(base.Boiler)
    expect(next.Condenser).toBe(base.Condenser)
  })
})

describe("attemperator actions (#113, ADR 0044)", () => {
  const manual = (position: number): PowerPlantState => ({
    ...base,
    Boiler: { ...base.Boiler, attemperatorAuto: false, sprayValvePosition: position },
  })

  test("the plant starts with the attemperator in Auto and the valve shut", () => {
    expect(base.Boiler.attemperatorAuto).toBe(true)
    expect(base.Boiler.sprayValvePosition).toBe(0)
  })

  test("SET_ATTEMPERATOR_AUTO switches the mode", () => {
    const toManual: PowerPlantState = reduce({ type: "SET_ATTEMPERATOR_AUTO", payload: { attemperatorAuto: false } })
    expect(toManual.Boiler.attemperatorAuto).toBe(false)
  })

  test("switching back to Auto carries the valve position over: the integral is what holds it (bumpless)", () => {
    const next: PowerPlantState = reduce({ type: "SET_ATTEMPERATOR_AUTO", payload: { attemperatorAuto: true } }, manual(0.2))
    expect(next.Boiler.attemperatorAuto).toBe(true)
    expect(next.Boiler.attemperatorIntegralError).toBeCloseTo(0.2 / CstSuperheater.PID_Ki, 6)
  })

  test("SET_SPRAY_VALVE_POSITION moves the valve by the change in Manual, within 0 to 1", () => {
    const position = (delta: number, from: number): number =>
      reduce({ type: "SET_SPRAY_VALVE_POSITION", payload: { sprayValvePosition: delta } }, manual(from)).Boiler.sprayValvePosition
    expect(position(0.1, 0.2)).toBeCloseTo(0.3, 9)
    expect(position(-1, 0.2)).toBe(0)
    expect(position(1, 0.2)).toBe(1)
  })

  test("in Auto the PID owns the valve: the operator cannot move it", () => {
    const state: PowerPlantState = { ...base, Boiler: { ...base.Boiler, sprayValvePosition: 0.2 } }
    expect(reduce({ type: "SET_SPRAY_VALVE_POSITION", payload: { sprayValvePosition: 0.5 } }, state)).toBe(state)
  })
})

describe("condensation pump at the deaerator high-high level (#129, ADR 0045)", () => {
  const high = CstDeaerator.HighHighLevel
  const deaeratorAt = (level: number, tripped = false): PowerPlantState => ({
    ...base,
    Deaerator: { ...base.Deaerator, waterVolume: level * CstDeaerator.TotalVolume, deaeratorHighHighTripped: tripped },
    Condenser: { ...base.Condenser, hotwellWaterVolume: 0.7 * CstCondenser.TotalVolume },
  })
  const move = (delta: number, state: PowerPlantState): PowerPlantState =>
    reduce({ type: "SET_CONDENSATION_PUMP_VALVE_POSITION", payload: { condensationPumpValvePosition: delta } }, state)

  test("opening is refused at and above the high-high level, allowed below", () => {
    expect(move(0.1, deaeratorAt(high))).toEqual(deaeratorAt(high))
    expect(move(0.1, deaeratorAt(high - 0.01)).Condenser.condensationPumpValvePosition).toBe(0.1)
  })

  test("opening is refused while the flag is set, even below the level; closing is allowed", () => {
    const state: PowerPlantState = deaeratorAt(0.5, true)
    expect(move(0.1, state)).toBe(state)
    const open: PowerPlantState = { ...state, Condenser: { ...state.Condenser, condensationPumpValvePosition: 0.3 } }
    expect(move(-0.1, open).Condenser.condensationPumpValvePosition).toBeCloseTo(0.2)
  })

  test("the reset is refused until the level is below high-high, then clears the flag and the pump may open", () => {
    const at: PowerPlantState = deaeratorAt(high, true)
    expect(reduce({ type: "RESET_TRIP", payload: { trip: "deaeratorHighHigh" } }, at)).toBe(at)
    const reset: PowerPlantState = reduce({ type: "RESET_TRIP", payload: { trip: "deaeratorHighHigh" } }, deaeratorAt(high - 0.01, true))
    expect(reset.Deaerator.deaeratorHighHighTripped).toBe(false)
    expect(move(0.1, reset).Condenser.condensationPumpValvePosition).toBe(0.1)
  })
})
