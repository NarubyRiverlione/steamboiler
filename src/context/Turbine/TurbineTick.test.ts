import { describe, it, expect } from "vitest"
import TurbineTick from "./TurbineTick"
import { TurbineState } from "../PowerPlantState"

import { CstSimulation } from "../const"
import { loadAfter, ratedOutputMW, syncOutputMW } from "../../utils/turbineCalculations"
import { getInletIsentropicDrop } from "../../utils/steamTable"

describe("TurbineTick", () => {
  const initialState: TurbineState = { unitAuxBreaker: false,
    electricOutput: 0,
    loadSetpoint: 0,
    loadReference: 0,
    bypassValvePosition: 0,
    bypassSteamFlowOut: 0,
    turbineValvePosition: 0,
    turbineSteamFlowOut: 0,
    mainSteamValve: false,
    rpm: 0,
    runUpPoint: CstSimulation.CstTurbine.DefaultRunUpPoint,
    speedMode: "free",
    speedReference: 0,
    generatorBreaker: false,
    autoSync: false,
    pidIntegralError: 0,
    turbineTripped: false,
    sequentialReversePowerTime: 0,
    backupReversePowerTime: 0,
    reversePowerTripped: false,
  underFrequencyTime: 0,
  overFrequencyTime: 0,
  underFrequencyTripped: false,
  overFrequencyTripped: false,
    turningGearEngaged: false,
    glandSteamOn: false,
    glandSteamShutOff: false,
  }
  
  const valvePositions = [0, 0.25, 0.5, 0.75, 1]
  const boilerPressure = 20 // Example boiler pressure for testing
  const vacuum = CstSimulation.CstCondenser.VacuumLimit - 100 // condenser pressure well under the limit
  
  valvePositions.forEach((position) => {
    // No electricity at 0 RPM regardless of valve position
    const expectPower = 0 // No power at 0 RPM
    
    it(`should create ${String(expectPower)} MW at 0 RPM with ${String(position * 100)}% turbine Valve Position`, () => {
      const newState = TurbineTick(initialState, boilerPressure, vacuum)
      expect(newState.electricOutput).toBe(expectPower)
    })
  })
  
  // Generator load (#71, ADR 0027): the electric output is the load carried, an input to the shaft balance
  describe("generator load", () => {
    const { NoLoadFlowFraction, RatedSteamFlow, SyncRPM } = CstSimulation.CstTurbine
    const noLoadFlow: number = NoLoadFlowFraction * RatedSteamFlow
    const synced: TurbineState = {
      ...initialState,
      rpm: SyncRPM,
      generatorBreaker: true,
      mainSteamValve: true,
      turbineSteamFlowOut: noLoadFlow,
    }
    // the rated state: 540 °C steam (ADR 0044)
    const drop = (boiler: number, mbar: number): number => getInletIsentropicDrop(boiler, mbar / 1000, CstSimulation.CstTurbine.RatedSteamTemperature)
    // Steam flow that carries the load at sync speed: losses plus load / generator efficiency
    const flowFor = (loadMW: number, boiler: number, mbar: number): number =>
      noLoadFlow +
      (loadMW * 1e6) / CstSimulation.CstTurbine.GeneratorEfficiency /
        (drop(boiler, mbar) * 1000 * CstSimulation.CstTurbine.IsentropicEfficiency)

    const ratedTemp: number = CstSimulation.CstTurbine.RatedSteamTemperature
    const { MwControllerKi } = CstSimulation.CstTurbine
    // MW controller (#201): the valve moves by Ki x the error in pu of the rated output per second
    const valveStep = (errorMW: number): number => (MwControllerKi * errorMW * CstSimulation.DeltaTime) / ratedOutputMW
    const onGrid: TurbineState = { ...synced, speedMode: "synchronised", speedReference: SyncRPM, turbineValvePosition: 0.4 }

    describe("stiff grid (#201, ADR 0027)", () => {
      it("holds the speed at exactly 3000 rpm with the breaker closed, whatever the steam", () => {
        expect(TurbineTick({ ...synced, turbineSteamFlowOut: 0 }, 165, 31).rpm).toBe(SyncRPM)
        expect(TurbineTick({ ...synced, turbineSteamFlowOut: 150 }, 165, 31).rpm).toBe(SyncRPM)
        expect(TurbineTick({ ...synced, rpm: SyncRPM - 1.5 }, 165, 31).rpm).toBe(SyncRPM)
      })

      it("runs at 60 x the grid frequency while synchronised (#208): two poles, the grid sets the speed", () => {
        expect(TurbineTick(synced, 165, 31, 0, ratedTemp, true, 0, 49.8).rpm).toBeCloseTo(2988, 9)
        expect(TurbineTick(synced, 165, 31, 0, ratedTemp, true, 0, 50.1).rpm).toBeCloseTo(3006, 9)
        expect(TurbineTick(synced, 165, 31, 0, ratedTemp, true, 0, 50).rpm).toBe(SyncRPM)
      })

      it("leaves the free shaft alone whatever the grid frequency (#208)", () => {
        const opened: TurbineState = { ...synced, generatorBreaker: false, turbineSteamFlowOut: 0 }
        expect(TurbineTick(opened, 165, 31, 0, ratedTemp, true, 0, 49)).toEqual(TurbineTick(opened, 165, 31, 0, ratedTemp, true, 0))
      })

      it("makes the output from the steam: shaft power less the loss at 3000 rpm, x efficiency", () => {
        const result: TurbineState = TurbineTick({ ...synced, turbineSteamFlowOut: 100 }, 165, 31, 0, ratedTemp)
        expect(result.electricOutput).toBeCloseTo(syncOutputMW(100, drop(165, 31)), 9)
        expect(result.electricOutput).toBeGreaterThan(100)
      })

      it("reads 0 MW at the no-load flow over the rated drop", () => {
        // within 1 kW: the IF97 drop at the rated state is not exactly the 1496 kJ/kg the loss is sized on
        expect(TurbineTick(synced, 165, 31, 0, ratedTemp).electricOutput).toBeCloseTo(0, 2)
      })

      it("goes negative with the valve shut: the generator motors, about 5 MW", () => {
        const result: TurbineState = TurbineTick({ ...synced, turbineSteamFlowOut: 0 }, 165, 31)
        expect(result.electricOutput).toBeCloseTo(-5.0096, 3)
        expect(result.generatorBreaker).toBe(true)
      })

      it("takes less output from the same flow when the heater extracts steam at the tap (ADR 0031)", () => {
        const flowing: TurbineState = { ...synced, turbineSteamFlowOut: 100 }
        expect(TurbineTick(flowing, 165, 31, 30).electricOutput).toBeLessThan(TurbineTick(flowing, 165, 31).electricOutput)
        expect(TurbineTick(flowing, 165, 31, 0)).toEqual(TurbineTick(flowing, 165, 31))
      })

      it("never auto-opens the generator breaker on speed: motoring for a minute it stays closed", () => {
        let state: TurbineState = { ...onGrid, turbineSteamFlowOut: 0, loadSetpoint: 100, loadReference: 100 }
        for (let i = 0; i < 600; i++) state = TurbineTick(state, 165, 31)
        expect(state.generatorBreaker).toBe(true)
        expect(state.rpm).toBe(SyncRPM)
      })

      it("is free again on the tick the breaker is open: the shaft slows with no steam", () => {
        const opened: TurbineState = { ...synced, generatorBreaker: false, turbineSteamFlowOut: 0 }
        expect(TurbineTick(opened, 165, 31).rpm).toBeLessThan(SyncRPM)
        expect(TurbineTick(opened, 165, 31).electricOutput).toBe(0)
      })

      it("a trip with the breaker closed shuts the valve: Free, the output goes negative and the breaker stays closed", () => {
        let state: TurbineState = { ...onGrid, turbineSteamFlowOut: 80, loadSetpoint: 100, loadReference: 100 }
        state = TurbineTick(state, 165, CstSimulation.CstCondenser.VacuumLimit + 10)
        expect(state.turbineTripped).toBe(true)
        expect(state.turbineValvePosition).toBe(0)
        expect(state.speedMode).toBe("free")
        state = TurbineTick({ ...state, turbineSteamFlowOut: 0 }, 165, CstSimulation.CstCondenser.VacuumLimit + 10)
        expect(state.electricOutput).toBeLessThan(0)
        expect(state.generatorBreaker).toBe(true)
        expect(state.rpm).toBe(SyncRPM)
      })

      it("carries no load with the breaker open, whatever the setpoint says", () => {
        const result: TurbineState = TurbineTick({ ...synced, generatorBreaker: false, loadSetpoint: 50, loadReference: 50, electricOutput: 50 }, 165, 100)
        expect(result.electricOutput).toBe(0)
        expect(result.loadSetpoint).toBe(0)
        expect(result.loadReference).toBe(0)
      })
    })

    describe("load reference (#201)", () => {
      it("moves toward the setpoint at the load rate and keeps it from tick to tick", () => {
        const first: TurbineState = TurbineTick({ ...onGrid, loadSetpoint: 100 }, 165, 31)
        expect(first.loadReference).toBeCloseTo(loadAfter(0, 100), 9)
        const second: TurbineState = TurbineTick(first, 165, 31)
        expect(second.loadReference).toBeCloseTo(loadAfter(first.loadReference, 100), 9)
        expect(second.loadSetpoint).toBe(100)
      })

      it("comes down at the load rate when the setpoint drops, and stops at it", () => {
        expect(TurbineTick({ ...onGrid, loadReference: 1, loadSetpoint: 0 }, 165, 31).loadReference).toBeCloseTo(loadAfter(1, 0), 9)
        expect(TurbineTick({ ...onGrid, loadReference: 0.005, loadSetpoint: 0 }, 165, 31).loadReference).toBe(0)
      })

      it("is not the output: the output still comes from the steam", () => {
        const result: TurbineState = TurbineTick({ ...onGrid, loadSetpoint: 100, loadReference: 100 }, 165, 31, 0, ratedTemp)
        expect(result.electricOutput).toBeCloseTo(0, 2)
      })
    })

    describe("MW controller (#201)", () => {
      it("is bumpless at the close: with the output on the reference the valve stays where it was", () => {
        expect(TurbineTick(onGrid, 165, 31, 0, ratedTemp).turbineValvePosition).toBeCloseTo(0.4, 6)
      })

      it("is integral only: the valve moves by Ki x the error each tick, the same step every tick for the same error", () => {
        // 10 MW short: the reference at 10, the steam at the no-load flow gives 0 MW
        const short: TurbineState = { ...onGrid, loadSetpoint: 10, loadReference: 10 }
        const first: TurbineState = TurbineTick(short, 165, 31, 0, ratedTemp)
        expect(first.turbineValvePosition - 0.4).toBeCloseTo(valveStep(10 - first.electricOutput), 12)
        expect(first.turbineValvePosition - 0.4).toBeCloseTo(valveStep(10), 6)
        const second: TurbineState = TurbineTick({ ...first, turbineSteamFlowOut: short.turbineSteamFlowOut }, 165, 31, 0, ratedTemp)
        expect(second.turbineValvePosition - first.turbineValvePosition).toBeCloseTo(first.turbineValvePosition - 0.4, 12)
      })

      it("closes the valve when the output is above the reference", () => {
        const over: TurbineState = { ...onGrid, turbineSteamFlowOut: 100 }
        const output: number = syncOutputMW(100, drop(165, 31))
        expect(TurbineTick(over, 165, 31, 0, ratedTemp).turbineValvePosition - 0.4).toBeCloseTo(valveStep(-output), 9)
      })

      it("follows the ramped reference, not the setpoint", () => {
        const result: TurbineState = TurbineTick({ ...onGrid, loadSetpoint: 100 }, 165, 31, 0, ratedTemp)
        expect(result.turbineValvePosition - 0.4).toBeCloseTo(valveStep(loadAfter(0, 100)), 6)
      })

      it("saturates at a fully open valve", () => {
        const starved: TurbineState = { ...onGrid, turbineValvePosition: 1, turbineSteamFlowOut: 0, loadSetpoint: 200, loadReference: 200 }
        expect(TurbineTick(starved, 165, 31).turbineValvePosition).toBe(1)
      })

      it("leaves the speed PID's integral and reference alone", () => {
        const result: TurbineState = TurbineTick({ ...onGrid, pidIntegralError: 0, loadReference: 10, loadSetpoint: 10 }, 165, 31, 0, ratedTemp)
        expect(result.pidIntegralError).toBe(0)
        expect(result.speedReference).toBe(SyncRPM)
        expect(result.speedMode).toBe("synchronised")
      })

      it("holds the valve with the main steam valve closed", () => {
        expect(TurbineTick({ ...onGrid, mainSteamValve: false, turbineSteamFlowOut: 0, loadReference: 50, loadSetpoint: 50 }, 165, 31).turbineValvePosition).toBe(0.4)
      })

      it("may not open the valve while tripped, without the roll permissive or above the vacuum limit", () => {
        const short: TurbineState = { ...onGrid, loadSetpoint: 50, loadReference: 50 }
        expect(TurbineTick({ ...short, turbineTripped: true }, 165, 31, 0, ratedTemp).turbineValvePosition).toBe(0.4)
        expect(TurbineTick(short, 165, 31, 0, ratedTemp, false).turbineValvePosition).toBe(0.4)
      })

      it("is not active in Free: the valve stays where the operator put it", () => {
        expect(TurbineTick({ ...onGrid, speedMode: "free", loadSetpoint: 50, loadReference: 50 }, 165, 31, 0, ratedTemp).turbineValvePosition).toBe(0.4)
      })
    })

    it("in house load operation (unit aux breaker closed, generator breaker open) the load steps to the auxiliary load at once (#182, #189)", () => {
      const island: TurbineState = { ...synced, generatorBreaker: false, unitAuxBreaker: true, electricOutput: 50, loadSetpoint: 0 }
      expect(TurbineTick(island, 165, 31, 0, ratedTemp, true, 7).electricOutput).toBe(7)
    })

    it("with both breakers closed the output comes from the steam, not the auxiliary load", () => {
      const tied: TurbineState = { ...synced, unitAuxBreaker: true, turbineSteamFlowOut: flowFor(50, 165, 31) }
      expect(TurbineTick(tied, 165, 31, 0, ratedTemp, true, 7).electricOutput).toBeCloseTo(50, 2)
    })

    it("in house load operation the shaft slows when the steam falls short of the auxiliary load", () => {
      const island: TurbineState = { ...synced, generatorBreaker: false, unitAuxBreaker: true }
      expect(TurbineTick(island, 165, 31, 0, ratedTemp, true, 20).rpm).toBeLessThan(SyncRPM)
    })
  })

  describe("Synchronised mode (#135)", () => {
    const { SyncRPM } = CstSimulation.CstTurbine
    // House load operation: only the unit aux breaker closed, the shaft free, the Hold PID on 3000 rpm
    const sync: TurbineState = {
      ...initialState,
      mainSteamValve: true,
      turbineValvePosition: 0.3,
      rpm: SyncRPM,
      speedMode: "synchronised",
      speedReference: SyncRPM,
      unitAuxBreaker: true,
      pidIntegralError: 3,
      turbineSteamFlowOut: CstSimulation.CstTurbine.NoLoadFlowFraction * CstSimulation.CstTurbine.RatedSteamFlow,
    }

    it("in house load operation aims the PID at 3000 rpm and stays synchronised while the unit aux breaker holds", () => {
      const low: TurbineState = TurbineTick({ ...sync, rpm: SyncRPM - 1 }, 165, 31)
      expect(low.speedMode).toBe("synchronised")
      expect(low.speedReference).toBe(SyncRPM)
      expect(low.turbineValvePosition).toBeGreaterThan(0.3)
    })

    it("the auto-open of the unit aux breaker goes to Hold at sync speed, whatever run-up point was selected", () => {
      const result: TurbineState = TurbineTick({ ...sync, runUpPoint: 1500, rpm: SyncRPM - 1.99, turbineSteamFlowOut: 0 }, 165, 100, 0, 0, true, 20)
      expect(result.unitAuxBreaker).toBe(false)
      expect(result.speedMode).toBe("hold")
      expect(result.runUpPoint).toBe(SyncRPM)
      expect(result.speedReference).toBe(SyncRPM)
    })

    it("a trip returns to Free even if the breaker stays closed", () => {
      const result: TurbineState = TurbineTick({ ...sync, unitAuxBreaker: false, generatorBreaker: true }, 165, CstSimulation.CstCondenser.VacuumLimit + 100)
      expect(result.speedMode).toBe("free")
      expect(result.turbineTripped).toBe(true)
      expect(result.generatorBreaker).toBe(true)
    })
  })

  // Auto-sync (#203, ADR 0027): the reference goes to 3003, the breaker closes in the slip window, the switch turns itself off
  describe("auto-sync (#203)", () => {
    const { SyncRPM, AutoSyncOffset, NoLoadFlowFraction, RatedSteamFlow } = CstSimulation.CstTurbine
    const syncing: TurbineState = {
      ...initialState,
      mainSteamValve: true,
      turbineValvePosition: 0.3,
      turbineSteamFlowOut: NoLoadFlowFraction * RatedSteamFlow,
      rpm: SyncRPM - 1,
      speedMode: "hold",
      runUpPoint: SyncRPM,
      speedReference: SyncRPM,
      autoSync: true,
    }

    it("raises the speed reference to 3000 + 3 rpm while it waits for the window", () => {
      const result: TurbineState = TurbineTick(syncing, 165, 31)
      expect(result.speedReference).toBe(SyncRPM + AutoSyncOffset)
      expect(result.autoSync).toBe(true)
      expect(result.generatorBreaker).toBe(false)
    })

    it("closes the breaker at 0 MW once the slip is in the window, enters Synchronised and turns itself off", () => {
      const result: TurbineState = TurbineTick({ ...syncing, rpm: SyncRPM + 1 }, 165, 31)
      expect(result.generatorBreaker).toBe(true)
      expect(result.autoSync).toBe(false)
      expect(result.speedMode).toBe("synchronised")
      expect(result.loadSetpoint).toBe(0)
      expect(result.loadReference).toBe(0)
      expect(result.speedReference).toBe(SyncRPM)
    })

    it("does not close below sync speed (negative slip)", () => {
      expect(TurbineTick({ ...syncing, rpm: SyncRPM - 0.5 }, 165, 31).generatorBreaker).toBe(false)
    })

    it("turns itself off when the turbine leaves Hold (a trip)", () => {
      const result: TurbineState = TurbineTick({ ...syncing, rpm: SyncRPM + 1 }, 165, CstSimulation.CstCondenser.VacuumLimit + 100)
      expect(result.speedMode).toBe("free")
      expect(result.autoSync).toBe(false)
      expect(result.generatorBreaker).toBe(false)
    })

    it("a hand-closed breaker turns it off", () => {
      expect(TurbineTick({ ...syncing, generatorBreaker: true, speedMode: "synchronised" }, 165, 31).autoSync).toBe(false)
    })
  })

  describe("overspeed trip (ADR 0040)", () => {
    const { MaxRPM } = CstSimulation.CstTurbine
    // Free mode, breaker open, valve open and steam flowing: the unloaded rotor accelerates
    const open: TurbineState = {
      ...initialState,
      mainSteamValve: true,
      turbineValvePosition: 0.5,
      turbineSteamFlowOut: 50,
      pidIntegralError: 3,
      speedReference: 3000,
    }

    it("does not trip just below the limit", () => {
      const result: TurbineState = TurbineTick({ ...open, rpm: MaxRPM - 50 }, 165, 31)
      expect(result.rpm).toBeLessThan(MaxRPM)
      expect(result.turbineTripped).toBe(false)
      expect(result.turbineValvePosition).toBe(0.5)
    })

    it("trips when the speed reaches the limit with the valve open, with the full set of trip values", () => {
      const result: TurbineState = TurbineTick({ ...open, rpm: MaxRPM, speedMode: "hold", runUpPoint: 3000 }, 165, 31)
      expect(result.rpm).toBeGreaterThanOrEqual(MaxRPM)
      expect(result).toMatchObject({
        turbineValvePosition: 0,
        speedMode: "free",
        pidIntegralError: 0,
        speedReference: 0,
        turbineTripped: true,
      })
    })

    it("leaves the bypass valve and the main steam valve alone", () => {
      const result: TurbineState = TurbineTick({ ...open, rpm: MaxRPM, bypassValvePosition: 0.4 }, 165, 31)
      expect(result.bypassValvePosition).toBe(0.4)
      expect(result.mainSteamValve).toBe(true)
    })

    it("changes nothing with the valve shut", () => {
      const result: TurbineState = TurbineTick({ ...open, rpm: MaxRPM + 100, turbineValvePosition: 0 }, 165, 31)
      expect(result.turbineTripped).toBe(false)
      expect(result.speedMode).toBe("free")
    })
  })

  it("should calculate RPM based on steam flow and boiler pressure", () => {
    // Arrange
    const testState: TurbineState = {
      ...initialState,
      turbineSteamFlowOut: 50, // Some steam flow
    }
    
    // Act
    const result = TurbineTick(testState, boilerPressure, vacuum)
    
    // Assert
    expect(result.rpm).toBeGreaterThan(0) // RPM should increase with steam flow
  })
  
  describe("speed modes", () => {
    const { RunUpRate, HoldEngageWindow, PID_Kp, PID_Ki, PID_Kd } = CstSimulation.CstTurbine
    const { DeltaTime } = CstSimulation
    const rampPerTick: number = (RunUpRate * DeltaTime) / 60
    const ramping: TurbineState = {
      ...initialState,
      rpm: 1000,
      runUpPoint: 2500,
      speedMode: "rampUp",
      speedReference: 1000,
      mainSteamValve: true,
      turbineSteamFlowOut: 20,
    }

    describe("Ramp up", () => {
      it("moves the speed reference at the run-up rate", () => {
        expect(TurbineTick(ramping, boilerPressure, vacuum).speedReference).toBeCloseTo(1000 + rampPerTick, 9)
      })

      it("stops the reference at the selected point without overshoot", () => {
        const nearly: TurbineState = { ...ramping, speedReference: 2500 - rampPerTick / 2 }
        const once: TurbineState = TurbineTick(nearly, boilerPressure, vacuum)
        expect(once.speedReference).toBe(2500)
        expect(TurbineTick(once, boilerPressure, vacuum).speedReference).toBe(2500)
      })

      it("aims the PID at the reference: P, a zero-start I and D on this tick's rpm change", () => {
        const lagging: TurbineState = { ...ramping, speedReference: 1100, turbineSteamFlowOut: 0 }
        const result: TurbineState = TurbineTick(lagging, boilerPressure, vacuum)
        const error: number = result.speedReference - result.rpm
        const integral: number = Math.min(1, error * DeltaTime)
        const damping: number = (-PID_Kd * (result.rpm - lagging.rpm)) / DeltaTime
        const expected: number = Math.min(1, PID_Kp * error + PID_Ki * integral + damping)
        expect(expected).toBeGreaterThan(0)
        expect(result.turbineValvePosition).toBeCloseTo(expected, 6)
      })

      it("writes the updated integral error into the returned state", () => {
        const result: TurbineState = TurbineTick(ramping, boilerPressure, vacuum)
        expect(result.pidIntegralError).toBe(Math.min(1, (result.speedReference - result.rpm) * DeltaTime))
      })

      it("engages Hold on arrival: reference at the point and speed within the window", () => {
        const arrived: TurbineState = { ...ramping, rpm: 2500 - 1, runUpPoint: 2500, speedReference: 2500, turbineSteamFlowOut: 0 }
        expect(TurbineTick(arrived, boilerPressure, vacuum).speedMode).toBe("hold")
      })

      it("stays in Ramp up while the reference is still short of the point, even within the window", () => {
        const early: TurbineState = { ...ramping, rpm: 2500 - 1, speedReference: 2000 }
        expect(TurbineTick(early, boilerPressure, vacuum).speedMode).toBe("rampUp")
      })

      it("stays in Ramp up when the reference is at the point but the speed is outside the window", () => {
        const behind: TurbineState = { ...ramping, rpm: 2500 - HoldEngageWindow - 50, speedReference: 2500, turbineSteamFlowOut: 0 }
        expect(TurbineTick(behind, boilerPressure, vacuum).speedMode).toBe("rampUp")
      })
    })

    describe("Hold", () => {
      const holding: TurbineState = { ...ramping, speedMode: "hold", rpm: 1000, runUpPoint: 1500, speedReference: 1500 }

      it("aims the PID at the selected point with no ramp", () => {
        const result: TurbineState = TurbineTick(holding, boilerPressure, vacuum)
        expect(result.speedReference).toBe(1500)
        expect(result.speedMode).toBe("hold")
        expect(result.turbineValvePosition).toBeGreaterThan(0)
      })

      it("stays on when the speed leaves the window", () => {
        const far: TurbineState = { ...holding, rpm: 1500 + HoldEngageWindow + 100 }
        expect(TurbineTick(far, boilerPressure, vacuum).speedMode).toBe("hold")
      })
    })

    describe("PID inactive", () => {
      it("resets the integral and follows the speed in Free, keeping the mode", () => {
        const result: TurbineState = TurbineTick({ ...ramping, speedMode: "free", pidIntegralError: 0.4 }, boilerPressure, vacuum)
        expect(result.pidIntegralError).toBe(0)
        expect(result.speedReference).toBe(result.rpm)
        expect(result.speedMode).toBe("free")
      })

      it("resets the integral and follows the speed with the main steam valve closed, keeping the mode", () => {
        const result: TurbineState = TurbineTick({ ...ramping, mainSteamValve: false, pidIntegralError: 0.4 }, boilerPressure, vacuum)
        expect(result.pidIntegralError).toBe(0)
        expect(result.speedReference).toBe(result.rpm)
        expect(result.speedMode).toBe("rampUp")
      })

      it("does not move the valve in Free", () => {
        expect(TurbineTick({ ...ramping, speedMode: "free", turbineValvePosition: 0.3 }, boilerPressure, vacuum).turbineValvePosition).toBe(0.3)
      })

      it("re-opening the main steam valve in Ramp up starts the reference from the current speed", () => {
        const closed: TurbineState = TurbineTick({ ...ramping, rpm: 1500, mainSteamValve: false, speedReference: 1000, pidIntegralError: 0.9 }, boilerPressure, vacuum)
        const reopened: TurbineState = TurbineTick({ ...closed, mainSteamValve: true }, boilerPressure, vacuum)
        expect(reopened.speedReference).toBeCloseTo(closed.rpm + rampPerTick, 9)
        expect(reopened.pidIntegralError).toBe(Math.min(1, (reopened.speedReference - reopened.rpm) * DeltaTime))
      })
    })

    it("depends on its input alone: the same state gives the same tick", () => {
      const first: TurbineState = TurbineTick(ramping, boilerPressure, vacuum)
      TurbineTick(first, boilerPressure, vacuum) // a tick in between must not leak into the next call
      expect(TurbineTick(ramping, boilerPressure, vacuum)).toEqual(first)
    })
  })

  it("should gradually slow down when steam flow is cut to zero", () => {
    // Arrange - Start with a turbine at a significant RPM
    const initialRpm = 2000;
    const runningState: TurbineState = {
      ...initialState,
      rpm: initialRpm,
      turbineSteamFlowOut: 50, // Initial steam flow
      mainSteamValve: true
    };
    
    // Act - Cut steam flow to zero and run multiple ticks
    let currentState = runningState;
    const numTicks = 10;
    const boilerPressure = 20;
    
    // First tick with zero steam flow
    // Important: We need to set turbineSteamFlowOut to 0 to simulate cutting the steam flow
    currentState = TurbineTick(
      { ...currentState, turbineSteamFlowOut: 0 }, 
      boilerPressure,
      vacuum
    );
    
    // Assert - RPM should decrease but not immediately drop to zero
    expect(currentState.rpm).toBeLessThan(initialRpm);
    expect(currentState.rpm).toBeGreaterThan(0);
    
    // Run additional ticks to observe continued deceleration
    for (let i = 0; i < numTicks - 1; i++) {
      const previousRpm = currentState.rpm;
      currentState = TurbineTick(currentState, boilerPressure, vacuum);
      
      // Each tick should reduce RPM further due to friction
      expect(currentState.rpm).toBeLessThan(previousRpm);
    }
    
    // After multiple ticks, RPM should be lower than initial
    // The decrease is extremely small due to the high moment of inertia (25000 kg·m²) 
    // and low friction factor (0.01) in the turbine model
    expect(currentState.rpm).toBeLessThan(initialRpm);
    
    // For a large industrial turbine with high inertia, even a tiny decrease
    // confirms that the deceleration model is working correctly
    const actualDecrease = initialRpm - currentState.rpm;
    expect(actualDecrease).toBeGreaterThan(0);
    
    // We can also verify that multiple ticks result in a greater decrease
    // than a single tick would
    const singleTickState = TurbineTick(
      { ...runningState, turbineSteamFlowOut: 0 }, 
      boilerPressure,
      vacuum
    );
    const singleTickDecrease = initialRpm - singleTickState.rpm;
    expect(actualDecrease).toBeGreaterThan(singleTickDecrease);
  })

  describe("turbine trip above the vacuum limit", () => {
    const limit = CstSimulation.CstCondenser.VacuumLimit
    const running: TurbineState = {
      ...initialState,
      rpm: 1000,
      runUpPoint: 2000,
      speedMode: "hold",
      speedReference: 2000,
      mainSteamValve: true,
      turbineValvePosition: 0.3,
      turbineSteamFlowOut: 20,
      pidIntegralError: 0.4,
    }

    it("closes an open valve, returns to Free, clears the PID memory and sets the trip flag", () => {
      const result = TurbineTick(running, boilerPressure, limit + 0.1)
      expect(result).toMatchObject({
        turbineValvePosition: 0,
        speedMode: "free",
        pidIntegralError: 0,
        turbineTripped: true,
      })
    })

    it("a turbine trip also happens outside hold mode", () => {
      const result = TurbineTick({ ...running, speedMode: "free" }, boilerPressure, limit + 50)
      expect(result.turbineValvePosition).toBe(0)
      expect(result.turbineTripped).toBe(true)
    })

    it("does nothing at or below the limit", () => {
      for (const pressure of [limit, limit - 0.1]) {
        const result = TurbineTick({ ...running, speedMode: "free" }, boilerPressure, pressure)
        expect(result.turbineValvePosition).toBe(0.3)
        expect(result.turbineTripped).toBe(false)
        expect(result.pidIntegralError).toBe(0) // Free, so the integral is reset
      }
    })

    it("a closed valve gives no turbine trip", () => {
      const closed: TurbineState = { ...running, speedMode: "free", turbineValvePosition: 0 }
      expect(TurbineTick(closed, boilerPressure, limit + 100).turbineTripped).toBe(false)
    })

    it("in Hold above the limit the PID never raises a closed valve", () => {
      // rpm far under the setpoint: the PID would open the valve
      const closedHolding = { ...running, turbineValvePosition: 0 }
      expect(TurbineTick(closedHolding, boilerPressure, limit + 1).turbineValvePosition).toBe(0)
    })

    it("a Hold PID may not open the valve while the trip is latched, even with a good vacuum (ADR 0043)", () => {
      const tripped = { ...running, turbineValvePosition: 0, turbineTripped: true }
      const result = TurbineTick(tripped, boilerPressure, limit)
      expect(result.turbineValvePosition).toBe(0)
      expect(result.turbineTripped).toBe(true)
    })

    it("the flag stays set while the valve stays shut", () => {
      const tripped: TurbineState = { ...running, speedMode: "free", turbineValvePosition: 0, turbineTripped: true }
      expect(TurbineTick(tripped, boilerPressure, limit - 100).turbineTripped).toBe(true)
    })
  })
})
