/**
 * The phases of one plant tick (#215), in the order PowerPlantTick runs them: the power supply, the turbine protections,
 * the steam path out of the drum, the condenser side, the feed side back into the boiler, and the close of the tick
 * (pumps restored after a dead bus, UPS, auxiliary load, grid). Pure functions; the order and every value are those of
 * the single body they were split from.
 */
import { isAtOilPermissive } from "./Oil/OilTick"
import { BusPumps, isBusLive, restorePumps, stopPumps } from "./AuxiliaryBus"
import { DieselTick } from "./Diesel"
import { EmergencyDieselTick } from "./EmergencyDiesel"
import { auxiliaryLoadOf } from "./AuxiliaryLoad"
import { settleEmergencyChain, isSafetyBusLive, isVitalBusLive, upsChargeAfter } from "./SafetyBus"
import { rotorTurns, TurningGearTick } from "./Turbine/TurningGear"
import { GlandSteamTick, glandSteamMass } from "./Turbine/GlandSteam"
import { CondenserTick } from "./Condenser/CondenserTick"
import { OffFrequencyTick } from "./Turbine/OffFrequency"
import { ReversePowerTick } from "./Turbine/ReversePower"
import { gridBalanceOf, GridTick } from "./Grid"
import TurbineTick, { MainSteamValveLowPressureClosure, TurbineTripOnLowOil, TurbineTripWhenOpen } from "./Turbine/TurbineTick"
import BoilerTick, { BoilerRemoveSteam } from "./Boiler/BoilerTick"
import { DeaeratorResult, DeaeratorTick, isAtDeaeratorHighHigh } from "./Deaerator/DeaeratorTick"
import PowerPlantState, { BoilerState, CondenserState, DeaeratorState, HeaterState, OilState, TurbineState } from "./PowerPlantState"
import { CstDeaerator, CstSimulation } from "./const"
import { sprayInjection } from "./Boiler/Attemperator"
import { roomInKg } from "../utils/boilerCalculations"
import { getExhaustEnthalpy, getInletEnthalpy, getLiquidEnthalpy } from "../utils/steamTable"
import { shaftWorkFraction } from "../utils/turbineCalculations"
import { calculateExtraction, drainEnthalpyOf, Extraction, heatFeedwater } from "../utils/extractionHeater"

export type Supply = {
  supplied: PowerPlantState // after the diesels and the emergency chain, pumps as the operator set them
  deadBus: boolean
  state: PowerPlantState // what the sub-ticks see: every pump stopped on a dead bus
}

// The onsite diesel starts up, and its breaker opens on overload before anything is fed this tick (#169)
// The emergency chain changes over by itself: Aux→Vital opens on a dead Auxiliary bus, Vital→Safety on a dead Vital bus (#196)
// Dead bus (#141, ADR 0053): both breakers open, so every pump runs at flow 0 this tick; the operator's positions come back at the end
export function powerSupply(entry: PowerPlantState): Supply {
  const supplied: PowerPlantState = settleEmergencyChain(EmergencyDieselTick(DieselTick(entry)))
  const deadBus = !isBusLive(supplied)
  const state: PowerPlantState = deadBus ? { ...supplied, ...stopPumps(supplied) } : supplied
  return { supplied, deadBus, state }
}

// The turbine protections before any steam leaves through the valve: the main steam valve closes on low pressure
// (ADR 0026), the boiler high-high level trips the turbine (ADR 0041), the lube oil header of this tick trips a running
// turbine (ADR 0050), and a dead Vital bus stops an auto-sync in progress (#203)
export function protectTurbine(state: PowerPlantState, oil: OilState, levelHighHigh: boolean): TurbineState {
  const afterLowPressure: TurbineState = MainSteamValveLowPressureClosure(state.Turbine, state.Boiler.pressure)
  const afterLevel: TurbineState = levelHighHigh ? TurbineTripWhenOpen(afterLowPressure) : afterLowPressure
  const afterOil: TurbineState = TurbineTripOnLowOil(afterLevel, oil)
  return isVitalBusLive(state) || !afterOil.autoSync ? afterOil : { ...afterOil, autoSync: false }
}

export type SteamPath = {
  boiler: BoilerState // the drum after the bypass and the turbine valve took their steam
  boilerPressure: number // bar, after the bypass removal
  turbine: TurbineState // ticked, with the turning gear and the gland steam
  turbineFlow: number // kg/s through the turbine valve, the spray water included
  bypassFlow: number // kg/s through the bypass, the spray water included
  drumFlow: number // kg/s of steam that left the drum
  sprayFlow: number // kg/s of attemperator spray
  glandMass: number // kg the gland steam took from the drum this tick
}

// The steam out of the drum: the bypass, the turbine, then the turbine valve; the attemperator spray joins it
export function steamPath(state: PowerPlantState, boiler: BoilerState, turbine: TurbineState, oil: OilState, deadBus: boolean): SteamPath {
  const bypassResult = BoilerRemoveSteam(boiler, turbine, "BYPASS")

  const turbineTicked: TurbineState = TurbineTick(
    bypassResult.turbineState,
    bypassResult.boilerState.pressure,
    state.Condenser.pressure,
    state.Heater.extractionFlow + state.Deaerator.extractionFlow,
    state.Boiler.steamTemperature,
    isAtOilPermissive(oil) && rotorTurns(bypassResult.turbineState),
    auxiliaryLoadOf(state),
    state.Grid.frequency, // the grid frequency of the last tick (#208): one tick of delay
  )
  // Turning gear (ADR 0051): holds the stopped rotor at gear speed, throws itself out above standstill speed, drops out on low oil
  // Gland seal steam (ADR 0047): shut off when the rotor stops turning
  const turbineNewState: TurbineState = GlandSteamTick(TurningGearTick(turbineTicked, oil, !deadBus))

  const drumResult = BoilerRemoveSteam(bypassResult.boilerState, bypassResult.turbineState, "TURBINE")

  // Attemperator (ADR 0044): the spray water joins all the steam that left the drum, between the superheater stages. It comes
  // from the feed pump discharge, so it cannot exceed what the pump delivered in the last tick, and the steam flows below
  // (turbine, bypass, extraction, condenser) count it. The boiler is fed the rest of the pump outflow.
  const drumFlow: number = drumResult.turbineState.turbineSteamFlowOut + drumResult.turbineState.bypassSteamFlowOut
  const { flow: sprayFlow, share: sprayShare } = sprayInjection(
    drumFlow,
    state.Boiler.sprayValvePosition,
    state.Deaerator.outflowMass / CstSimulation.DeltaTime,
  )

  return {
    boiler: drumResult.boilerState,
    boilerPressure: bypassResult.boilerState.pressure,
    turbine: turbineNewState,
    turbineFlow: drumResult.turbineState.turbineSteamFlowOut * sprayShare,
    bypassFlow: drumResult.turbineState.bypassSteamFlowOut * sprayShare,
    drumFlow,
    sprayFlow,
    // What the gland steam takes from the boiler returns to the hotwell; it cannot take more steam than the drum holds
    glandMass: Math.min(glandSteamMass(turbineNewState), drumResult.boilerState.steamMass),
  }
}

// Deaerator tap (ADR 0036): the non-return valve passes steam in proportion to the pressure margin of the heater line at
// the tap over the setpoint (nothing at or below it, so no backflow), and only what the turbine has left after the
// heater. It follows the demand of the last tick. Air raises the vessel pressure above the setpoint, and the tap
// cannot push steam into a vessel above its own pressure.
export function deaeratorTapFlow(deaerator: DeaeratorState, extraction: Extraction, turbineFlow: number): number {
  const tapBackPressure: number = Math.max(CstDeaerator.Pressure, deaerator.pressure)
  const tapOpening: number = Math.min(
    1,
    Math.max(0, (extraction.heaterPressure - tapBackPressure) / (tapBackPressure * CstDeaerator.ExtractionOpeningRange)),
  )
  return Math.min(deaerator.tapDemand, CstDeaerator.ExtractionValveCapacity * tapOpening, Math.max(0, turbineFlow - extraction.flow))
}

export type CondenserSide = {
  condenser: CondenserState
  extraction: Extraction
  tapFlow: number // kg/s of steam to the deaerator tap
  deaeratorHighHigh: boolean // the condensation pump is shut by the deaerator high-high level (ADR 0045), latched
}

// The steam that reaches the condenser this tick, after the extraction heater and the deaerator tap took theirs
export function condenserSide(state: PowerPlantState, steam: SteamPath): CondenserSide {
  const steamTemperature: number = state.Boiler.steamTemperature
  // Extraction heater (ADR 0031): the steam it takes follows from the heat the feedwater takes, and leaves the turbine
  // before the condenser. The feedwater is last tick's outflow of the deaerator, a lag of one tick.
  const extraction: Extraction = calculateExtraction({
    turbineFlow: steam.turbineFlow,
    workFraction: shaftWorkFraction(state.Turbine.rpm),
    boilerPressure: steam.boilerPressure,
    steamTemperature,
    returnFlow: state.Deaerator.outflowMass / CstSimulation.DeltaTime - state.Boiler.sprayFlow,
    returnTemperature: state.Deaerator.temperature,
  })
  const tapFlow: number = deaeratorTapFlow(state.Deaerator, extraction, steam.turbineFlow)

  // Bypass steam leaves at the steam temperature, with no bypass spray (ADR 0032, ADR 0044)
  const steamFromBypass: { flow: number; enthalpy: number } = {
    flow: steam.bypassFlow,
    enthalpy: getInletEnthalpy(steam.boilerPressure, steamTemperature),
  }
  // Exhaust enthalpy at the same pressures as the enthalpy drop in TurbineTick, less the work the shaft takes at its
  // speed: at standstill the exhaust is the inlet steam
  const steamFromTurbine: { flow: number; enthalpy: number } = {
    flow: steam.turbineFlow - extraction.flow - tapFlow,
    enthalpy: getExhaustEnthalpy(
      steam.boilerPressure,
      state.Condenser.pressure / 1000,
      CstSimulation.CstTurbine.IsentropicEfficiency,
      shaftWorkFraction(state.Turbine.rpm),
      steamTemperature,
    ),
  }
  // The condensation pump stops short of a full deaerator: the room (at the vessel temperature) less the steam and the heater
  // drain that join the water in the same tick (the let-down steam of the last tick)
  const deaeratorRoom: number = Math.max(
    0,
    roomInKg(CstDeaerator.TotalVolume, state.Deaerator.waterVolume, state.Deaerator.temperature) -
      (extraction.flow + tapFlow + state.Deaerator.letDownFlow) * CstSimulation.DeltaTime,
  )
  // The high-high level (ADR 0045) shuts the condensation pump before anything is returned this tick, and latches
  const deaeratorHighHigh: boolean = state.Deaerator.deaeratorHighHighTripped || isAtDeaeratorHighHigh(state.Deaerator)
  const condenser: CondenserState = CondenserTick(
    state.Condenser,
    state.Boiler.pressure,
    steamFromBypass,
    steamFromTurbine,
    deaeratorRoom,
    { sealed: steam.turbine.glandSteamOn, returnMass: steam.glandMass },
    deaeratorHighHigh,
  )
  return { condenser, extraction, tapFlow, deaeratorHighHigh }
}

export type FeedSide = { boiler: BoilerState; deaerator: DeaeratorState; heater: HeaterState }

// Deaerator: takes this tick's Return and the heater drain, holds 3 bar with the tap steam and the let-down valve, and the
// feed pump delivers its outflow through the heater to the boiler. `burnerTripped` is the latched low-low trip of the
// vented boiler, so the let-down valve does not chatter at the level; `levelHighHigh` shuts the feed pump (ADR 0041).
export function feedSide(
  state: PowerPlantState,
  steam: SteamPath,
  condensate: CondenserSide,
  burnerTripped: boolean,
  levelHighHigh: boolean,
): FeedSide {
  const { extraction, tapFlow } = condensate
  const deaerator: DeaeratorResult = DeaeratorTick(levelHighHigh ? { ...state.Deaerator, feedPumpValvePosition: 0 } : state.Deaerator, {
    intake: { mass: condensate.condenser.returnRate, temperature: condensate.condenser.hotwellTemperature },
    drain: { mass: extraction.flow * CstSimulation.DeltaTime, enthalpy: drainEnthalpyOf(extraction.heaterPressure) },
    tapSteam: { mass: tapFlow * CstSimulation.DeltaTime, enthalpy: extraction.tapEnthalpy },
    boiler: { pressure: steam.boilerPressure, steamMass: steam.boiler.steamMass, lowLevel: burnerTripped },
    // The feed pump stops short of a full boiler (ADR 0004)
    boilerRoom: roomInKg(CstSimulation.CstBoiler.TotalVolume, state.Boiler.waterVolume, state.Boiler.temperature),
  })

  // The spray water left the pump discharge before the heater, so the heater heats the rest of the outflow
  const feedMass: number = deaerator.outflow.mass - steam.sprayFlow * CstSimulation.DeltaTime
  // The heater heats the deaerator outflow; its drain went back into the deaerator
  const feedwaterTemperature: number = heatFeedwater(feedMass, deaerator.outflow.temperature, extraction.flow * CstSimulation.DeltaTime, extraction)

  // The let-down steam leaves the boiler and comes back as water in the outflow, which joins before the boiler state is recalculated
  const boilerRemovedSteam: BoilerState = {
    ...steam.boiler,
    steamMass: steam.boiler.steamMass - deaerator.letDownMass - steam.glandMass,
    waterMass: steam.boiler.waterMass + feedMass,
  }
  // The economizer heats the feedwater with the flue gas; it arrives from the heater
  const boilerTicked: BoilerState = BoilerTick(
    boilerRemovedSteam,
    { flow: Math.max(0, feedMass) / CstSimulation.DeltaTime, temperature: feedwaterTemperature },
    { flow: steam.drumFlow, sprayFlow: steam.sprayFlow, sprayEnthalpy: getLiquidEnthalpy(deaerator.outflow.temperature) },
  )
  return {
    // The net change over the tick against the previous state: the feed inflow joined before BoilerTick, so it would cancel out (#121)
    boiler: { ...boilerTicked, deltaWaterMass: boilerTicked.waterMass - state.Boiler.waterMass },
    deaerator: { ...deaerator.state, deaeratorHighHighTripped: condensate.deaeratorHighHigh },
    heater: {
      extractionFlow: extraction.flow,
      tapPressure: extraction.tapPressure,
      heaterPressure: extraction.heaterPressure,
      returnTemperature: feedwaterTemperature,
    },
  }
}

export type TickResult = { boiler: BoilerState; heater: HeaterState; turbine: TurbineState; pumps: BusPumps }

// The close of the tick: the pumps come back after a dead bus; the UPS charge (#143, #196) follows the breakers of the
// tick's start, and flat with the Vital bus dead ends the simulation; the auxiliary load (#140) is metered from the new
// state, so a trip this tick already stops the pump; the town grid (#208) ticks last, after the reverse power relay, so a
// generator breaker opened this tick no longer feeds the grid
export function closeTick(supply: Supply, ticked: TickResult, levelHighHigh: boolean, deaeratorHighHigh: boolean): PowerPlantState {
  const { supplied, deadBus, state } = supply
  const pumps: BusPumps = deadBus ? restorePumps(supplied, ticked.pumps, levelHighHigh, deaeratorHighHigh) : ticked.pumps
  const next: PowerPlantState = { ...supplied, Boiler: ticked.boiler, Heater: ticked.heater, Turbine: ticked.turbine, ...pumps }
  const upsCharge: number = upsChargeAfter(supplied)
  const metered: PowerPlantState = {
    ...next,
    upsCharge,
    simulationEnded: !isVitalBusLive(supplied) && upsCharge <= 0,
    auxiliaryLoad: auxiliaryLoadOf(next),
  }
  return { ...metered, Grid: GridTick(state.Grid, gridBalanceOf(metered)) }
}

// The generator breaker's relays on the Safety bus of the tick's start: reverse power (#202) times this tick's output, then
// off-frequency (ANSI 81, #211) reads the grid frequency of the last tick, the one the turbine ran at
export function reversePower(supplied: PowerPlantState, steam: SteamPath): TurbineState {
  const controlPower: boolean = isSafetyBusLive(supplied)
  const afterReversePower: TurbineState = ReversePowerTick(
    { ...steam.turbine, bypassSteamFlowOut: steam.bypassFlow, turbineSteamFlowOut: steam.turbineFlow },
    controlPower,
  )
  return OffFrequencyTick(afterReversePower, supplied.Grid.frequency, controlPower)
}
