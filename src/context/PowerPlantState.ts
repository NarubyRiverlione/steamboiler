export type BoilerState = {
  gasFlow: number // liters/second, the integral of the gas rate command
  gasRateCommand: number // -1 to 1, the gas knob: 0 holds, positive raises, negative lowers (#15)
  waterMass: number // kg, the state; volume and level are derived from it
  waterVolume: number // liters, derived: mass × specific volume at the boiler temperature
  deltaWaterMass: number // kg change over the last tick
  temperature: number // Celsius
  pressure: number // bar
  energy: number // kJ
  steamMass: number // kg - Mass of steam currently in the boiler
  deltaSteamMass: number // kg/s generated steam
  energyDelta: number // kJ/s
  heatLoss: number // kW lost to the surroundings
  heatingRate: number // K/s rise of the water temperature, smoothed over HeatingRateWindow
  heatingRateOverLimit: boolean // alarm: heating rate above HeatingRateLimit
  drainValveOpen: boolean
  drainedTotal: number // kg drained since start (totalizer)
  reliefValveOpen: boolean // relief valve lifted (automatic, see GLOSSARY.md)
  ventedTotal: number // kg of steam vented to the atmosphere since start (totalizer)
  reliefLifts: number // lifts of the relief valve since start (counter)
  burnerTripped: boolean // set by the low-low level trip, cleared by the next gas raise past the dead zone
  boilerLevelHighTripped: boolean // set by the high-high level trip of the feed pump (ADR 0041), cleared by the next successful opening of the feed pump
  stackTemperature: number // Celsius, flue gas after the economizer (ADR 0029)
  boilerEfficiency: number // 0-1, heat into the water over fuel heat; 0 with no gas
  returnTemperatureOut: number // Celsius, the Return after the economizer (the hotwell temperature when it takes no heat)
  steamTemperature: number // Celsius, the steam after the superheater and attemperator (one lumped lag, steam and metal together, ADR 0044); saturation with no flow
  superheaterHeat: number // kW the flue gas gives the steam in the superheater
  sprayValvePosition: number // 0-1 (0-100%) open, the attemperator valve: the PID moves it in Auto, the operator in Manual
  sprayFlow: number // kg/s of feedwater the attemperator injects into the steam, taken from the feed pump discharge
  attemperatorAuto: boolean // Auto: the PID holds the steam temperature; Manual: the operator sets the valve
  attemperatorIntegralError: number // K·s, the accumulated error of the PID, clamped
}
export type CondenserState = {
  pressure: number // in mBar (negative pressure)
  airMass: number // kg of air in the shell, the state; the air pressure follows from it (ADR 0035)
  ventedTotal: number // kg of steam the hood relief let out since start (totalizer): what the exchanger cannot take
  hotwellWaterMass: number // kg, the state
  hotwellWaterVolume: number // liters, derived: mass × specific volume at the hotwell temperature
  hotwellTemperature: number // Celsius
  intakeFlowRate: number // kg/s turbine exhaust plus bypass steam into the condenser
  returnRate: number // kg returned to the deaerator over the last tick
  condensationRate: number // kg/s into the hotwell: steam condensed plus exhaust moisture
  coolingRate: number
  coolingWaterOutletTemperature: number // Celsius, the cooling water after the condenser (the intake temperature with no flow)
  isAirExtractionPumpEnabled: boolean
  airPumpTripped: boolean // set by the seal water cavitation trip (#166), cleared only by a trip reset; the pump stops and cannot start
  sealWaterTemperature: number // Celsius of the air pump's seal water: its vapour pressure is the pump's lowest pressure (ADR 0035)
  sealWaterCoolerOn: boolean // the seal water cooler works; a scenario takes it away, no operator action yet (#166)
  isSjaeEnabled: boolean
  sjaeValvePosition: number // 0-1 (0-100%) open
  recirculationPumpValvePosition: number // 0-1 (0-100%) open
  condensationPumpValvePosition: number // 0-1 (0-100%) open
  condensationPumpTripped: boolean // set by the low-low trip, cleared by the next successful opening
  makeupValvePosition: number // 0-1 (0-100%) open, water from outside into the hotwell
  rejectValvePosition: number // 0-1 (0-100%) open, hotwell water out of the loop
  makeupTotal: number // kg of makeup since start (totalizer)
  rejectTotal: number // kg rejected since start (totalizer)
  deltaWaterMass: number // kg change of the hotwell over the last tick
}
export type SpeedMode = "free" | "rampUp" | "hold" | "synchronised" // Free: operator moves the valve; Ramp up, Hold and Synchronised: the PID does (ADR 0021); Synchronised is entered by closing the breaker, never chosen (#135)
export type TurbineState = {
  electricOutput: number // MW: on the grid the steam's shaft power less the loss, x efficiency, negative when motoring (#201); in house load operation the auxiliary load, a resisting torque (ADR 0027)
  loadSetpoint: number // MW, the operator's load target; the load reference moves toward it at LoadRate
  loadReference: number // MW, the setpoint ramped at LoadRate: what the MW controller makes the output follow (#201)
  bypassValvePosition: number // 0-1 (0-100%) open
  bypassSteamFlowOut: number // kg/s
  turbineValvePosition: number // 0-1 (0-100%) open
  turbineSteamFlowOut: number // kg/s
  mainSteamValve: boolean // open/close MSV
  rpm: number // Current RPM of the turbine
  runUpPoint: number // Selected run-up point (rpm): the target of Ramp up and Hold
  speedMode: SpeedMode // Free, Ramp up, Hold or Synchronised
  speedReference: number // rpm the PID aims at in Ramp up; follows the speed while the PID is inactive
  generatorBreaker: boolean // Whether the generator breaker is closed: the generator's tie to the grid, the export goes through it (Phase 4, #189)
  unitAuxBreaker: boolean // Whether the unit aux breaker is closed: the generator feeds the auxiliary bus; open in every scenario and a new game (#189, ADR 0053)
  autoSync: boolean // The auto-sync turn switch: raises the speed reference to SyncRPM + AutoSyncOffset, closes the generator breaker in the slip window, then turns itself off (#203, ADR 0027)
  pidIntegralError: number // Ramp up / Hold PID accumulated rpm error (rpm·s, clamped to ±1)
  turbineTripped: boolean // set by a turbine trip, cleared only by a trip reset
  sequentialReversePowerTime: number // s the reverse power relay has picked up with the turbine tripped (the sequential stage, #202)
  backupReversePowerTime: number // s the reverse power relay has picked up, tripped or not (the backup stage, #202)
  reversePowerTripped: boolean // set when either reverse power stage opens the generator breaker, cleared by the next close (#202): the REVERSE POWER tile
  underFrequencyTime: number // s the grid frequency has stayed in the under-frequency band with the generator breaker closed (ANSI 81, #211)
  overFrequencyTime: number // s the grid frequency has stayed in the over-frequency band with the generator breaker closed (ANSI 81, #211)
  underFrequencyTripped: boolean // set when ANSI 81 opens the generator breaker on under-frequency, cleared by the next close (#211): the UNDER FREQUENCY tile
  overFrequencyTripped: boolean // set when ANSI 81 opens the generator breaker on over-frequency, cleared by the next close (#211): the OVER FREQUENCY tile
  turningGearEngaged: boolean // the turning gear holds the stopped rotor at a few rpm; the valve cannot open on a stopped rotor off the gear (ADR 0051)
  glandSteamOn: boolean // gland seal steam, an operator switch: the glands are sealed while it is on (ADR 0047)
  glandSteamShutOff: boolean // set when the plant shut the steam off because the rotor stopped, cleared when the steam is admitted again; an operator switch-off does not set it (ADR 0047)
}

export type HeaterState = {
  extractionFlow: number // kg/s of turbine steam taken at the tap, zero with no turbine flow or no Return
  tapPressure: number // bar, at the turbine tap: proportional to turbine flow
  heaterPressure: number // bar, the tap pressure less the line drop
  returnTemperature: number // Celsius, the Return after the heater and its drain, what the economizer receives
}

export type DeaeratorState = {
  waterMass: number // kg, the state; volume and level are derived from it
  waterVolume: number // liters, derived: mass x specific volume at the water temperature
  temperature: number // Celsius, the water and the outflow
  pressure: number // bar, the total pressure: air pressure plus the saturation pressure of the water (ADR 0038)
  saturationPressure: number // bar, of the water temperature; the gap to the pressure is the air
  airMass: number // kg of non-condensable air in the vessel; the vessel starts full of air at atmospheric pressure (ADR 0038)
  airPressure: number // bar, the air partial pressure at the water temperature, derived from airMass
  startUpVentOpen: boolean // the manual start-up vent, an operator action
  reliefValveOpen: boolean // the 4 bar relief valve, decided on the pressure at the start of each tick (full lift, then reseats)
  ventedTotal: number // kg of steam the vents and the relief let out since start (totalizer): leaves the water balance, returns as makeup demand
  safeToClose: boolean // the lamp: the air partial pressure is under SafeToClosePressure
  warnVentClosedWithAir: boolean // flag: the start-up vent is closed while air is present
  warnVentOpenNoAir: boolean // flag: the start-up vent is open with no air left, so steam is lost
  extractionFlow: number // kg/s of turbine steam taken at the tap through the non-return valve
  tapDemand: number // kg/s the pressure loop asks of the tap for the next tick (the extraction follows the last tick's demand, like the heater)
  extractionValvePosition: number // 0-1 (0-100%) open, derived from the flow it passes
  letDownFlow: number // kg/s of boiler steam taken through the let-down valve (auxiliary line)
  letDownValvePosition: number // 0-1 (0-100%) open, derived from the flow it passes
  outflowMass: number // kg the feed pump delivered toward the boiler over the last tick
  deltaWaterMass: number // kg change of the vessel over the last tick: the level trend the operator damps on
  feedPumpValvePosition: number // 0-1 (0-100%) open: the boiler feed pump, a flow actuator (ADR 0030)
  feedPumpTripped: boolean // set by the low-low trip, cleared by the next successful opening
  deaeratorHighHighTripped: boolean // set by the high-high trip of the condensation pump (#129, ADR 0045), cleared only by a trip reset
}

export type OilState = {
  pumpRunning: boolean // the lube oil pump, an operator action (ADR 0050)
  headerPressure: number // bar g, the lube oil header: builds toward nominal with the pump running, decays without it
}

export type DieselStatus = "stopped" | "starting" | "running"

export type DieselState = {
  status: DieselStatus // the start/stop switch: RUN is starting for CstDiesel.StartTime, then running (#169)
  startElapsed: number // s since RUN while starting, 0 otherwise
}

export type EmySelector = "OFF" | "AUTO" | "ON"

export type EmergencyDieselState = DieselState & {
  warmupElapsed: number // s since running, 0 while not running; Ready to close once it reaches CstEmergencyDiesel.WarmUpTime (#198)
}

// The town grid (#208, ADR 0046 M3): one frequency, no angle, no tie line
export type GridState = {
  frequency: number // Hz, the grid frequency; the shaft runs at 60 × this while synchronised (two poles)
  rocof: number // Hz/s, rate of change of frequency over the last CstGrid.RocofWindow
  recentFrequencies: number[] // Hz, the frequency at the end of each of the last RocofWindow / DeltaTime ticks, oldest first
  restOfGrid: number // MW the rest of the grid supplies: scheduled + primary, limited to 0 .. CstGrid.Ceiling plus the plant's grid-fed auxiliary load (#209)
  scheduled: number // MW the secondary control has scheduled (starts at the town demand); moved by an integral on the frequency error
  primary: number // MW the droop response adds to the scheduled output, after its first-order lag
  townDemand: number // MW the town draws at nominal frequency; starts at CstGrid.TownDemand, stepped by GRID_DEMAND_STEP (#209)
}

type PowerPlantState = {
  Boiler: BoilerState
  Deaerator: DeaeratorState
  Heater: HeaterState
  Condenser: CondenserState
  Turbine: TurbineState
  Oil: OilState
  gridSupplyBreaker: boolean // the grid feeds the auxiliary bus while closed; closed in every scenario and a new game (#141, ADR 0053)
  Diesel: DieselState
  dieselBreaker: boolean // the onsite diesel feeds the auxiliary bus while closed; open in every scenario and a new game (#169, ADR 0053)
  EmergencyDiesel: EmergencyDieselState // the EMY diesel on the Vital bus: no rating, no overload (#198, ADR 0056)
  emySelector: EmySelector // OFF never starts, AUTO starts on a dead Vital bus and keeps running, ON is the test run (#198)
  emyBreaker: boolean // EMY diesel to Vital bus: automatic only, closes on a dead Vital bus once the diesel runs (#198)
  vitalFeedBreaker: boolean // Aux→Vital: opens by itself on a dead Auxiliary bus; the operator closes it on a live one, with control power (#196, ADR 0056)
  safetyFeedBreaker: boolean // Vital→Safety: opens by itself on a dead Vital bus, the battery takes over; the operator closes it on a live Vital bus, no control power (#196)
  upsCharge: number // percent 0-100; drains while the battery feeds (Vital→Safety open), recharges only with it closed on a live Vital bus
  simulationEnded: boolean // latched when the UPS charge reaches 0% with the Vital bus dead: the tick no longer advances the plant (#143, #196)
  auxiliaryLoad: number // MW, what the pumps and turbine auxiliaries draw (#140); net output = electric output - this
  Grid: GridState // the town grid (#208): ticked last in PowerPlantTick, read by the turbine on the next tick
}
export default PowerPlantState
