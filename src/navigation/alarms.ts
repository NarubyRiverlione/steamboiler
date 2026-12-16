/** The alarm flags of the plant: the annunciator has one tile per entry, and a part's LED lights from the flags it owns. */

import { CstDeaerator, CstOil, CstSimulation, CstSuperheater } from "../context/const"
import { deaeratorLevel } from "../context/Deaerator/DeaeratorTick"
import type PowerPlantState from "../context/PowerPlantState"
import { isBatteryFeeding } from "../context/SafetyBus"
import { boilerLevel } from "../utils/boilerCalculations"
import { hotwellLevel } from "../utils/condenserCalculation"
import { isSealWaterWarning } from "../utils/sealWaterCalculation"
import type { PartId } from "./plantParts"

export type AlarmId = "heatingRateOverLimit" | "burnerTripped" | "condensationPumpTripped" | "airPumpSealWaterHigh" | "airPumpTripped" | "turbineTripped" | "boilerLevelHigh" | "boilerLevelHighTripped" | "hotwellLevelLow" | "hotwellLevelHigh" | "hotwellLevelHighHigh" | "boilerLevelLow" | "deaeratorLevelLow" | "deaeratorLevelHigh" | "feedPumpTripped" | "deaeratorHighHighTripped" | "steamTemperatureHigh" | "lubeOilPressureLow" | "glandSteamShutOff" | "upsOnBattery" | "reversePower" | "underFrequency" | "overFrequency"

// error = red tile backlight, warning = yellow; every alarm must declare one
export type AlarmSeverity = "error" | "warning"

export type Alarm = {
  readonly id: AlarmId
  readonly label: string
  readonly severity: AlarmSeverity
  readonly part: PartId
  readonly active: (state: PowerPlantState) => boolean
}

const { HotwellLow, HotwellHigh, HotwellHighHigh } = CstSimulation.CstCondenser
const { HighLevel, LowLevel } = CstSimulation.CstBoiler

export const ALARMS: readonly Alarm[] = [
  { id: "heatingRateOverLimit", label: "Heating rate over limit", severity: "warning", part: "boiler", active: (s: PowerPlantState) => s.Boiler.heatingRateOverLimit },
  { id: "burnerTripped", label: "Burner trip", severity: "error", part: "boiler", active: (s: PowerPlantState) => s.Boiler.burnerTripped },
  { id: "boilerLevelLow", label: "Boiler level low", severity: "warning", part: "boiler", active: (s: PowerPlantState) => boilerLevel(s.Boiler.waterVolume) < LowLevel },
  { id: "boilerLevelHigh", label: "Boiler level high", severity: "warning", part: "boiler", active: (s: PowerPlantState) => boilerLevel(s.Boiler.waterVolume) >= HighLevel },
  { id: "boilerLevelHighTripped", label: "Boiler level high-high trip", severity: "error", part: "boiler", active: (s: PowerPlantState) => s.Boiler.boilerLevelHighTripped },
  { id: "condensationPumpTripped", label: "Condensation pump trip", severity: "error", part: "condenser", active: (s: PowerPlantState) => s.Condenser.condensationPumpTripped },
  { id: "airPumpSealWaterHigh", label: "Air pump seal water hot", severity: "warning", part: "condenser", active: (s: PowerPlantState) => isSealWaterWarning(s.Condenser.sealWaterTemperature) },
  { id: "airPumpTripped", label: "Air pump trip", severity: "error", part: "condenser", active: (s: PowerPlantState) => s.Condenser.airPumpTripped },
  { id: "turbineTripped", label: "Turbine trip", severity: "error", part: "turbine", active: (s: PowerPlantState) => s.Turbine.turbineTripped },
  // Either reverse power stage opened the generator breaker; out on the next close (#202)
  { id: "reversePower", label: "Reverse power", severity: "error", part: "generation", active: (s: PowerPlantState) => s.Turbine.reversePowerTripped },
  // ANSI 81 opened the generator breaker on under- or over-frequency; out on the next close (#211)
  { id: "underFrequency", label: "Under frequency", severity: "error", part: "generation", active: (s: PowerPlantState) => s.Turbine.underFrequencyTripped },
  { id: "overFrequency", label: "Over frequency", severity: "error", part: "generation", active: (s: PowerPlantState) => s.Turbine.overFrequencyTripped },
  { id: "hotwellLevelLow", label: "Hotwell level low", severity: "warning", part: "condenser", active: (s: PowerPlantState) => hotwellLevel(s.Condenser.hotwellWaterVolume) < HotwellLow },
  { id: "hotwellLevelHigh", label: "Hotwell level high", severity: "warning", part: "condenser", active: (s: PowerPlantState) => hotwellLevel(s.Condenser.hotwellWaterVolume) >= HotwellHigh },
  { id: "hotwellLevelHighHigh", label: "Hotwell level high-high", severity: "error", part: "condenser", active: (s: PowerPlantState) => hotwellLevel(s.Condenser.hotwellWaterVolume) >= HotwellHighHigh },
  { id: "deaeratorLevelLow", label: "Deaerator level low", severity: "warning", part: "deaerator", active: (s: PowerPlantState) => deaeratorLevel(s.Deaerator.waterVolume) < CstDeaerator.LowLevel },
  { id: "deaeratorLevelHigh", label: "Deaerator level high", severity: "warning", part: "deaerator", active: (s: PowerPlantState) => deaeratorLevel(s.Deaerator.waterVolume) >= CstDeaerator.HighLevel },
  { id: "deaeratorHighHighTripped", label: "Deaerator level high-high trip", severity: "error", part: "deaerator", active: (s: PowerPlantState) => s.Deaerator.deaeratorHighHighTripped },
  { id: "steamTemperatureHigh", label: "Steam temperature high", severity: "warning", part: "steam", active: (s: PowerPlantState) => s.Boiler.steamTemperature >= CstSuperheater.AlarmTemperature },
  // Derived (ADR 0050): the header below the permissive pressure, so the cold plant with the pump off starts lit, as the real plant does
  { id: "lubeOilPressureLow", label: "Lube oil pressure low", severity: "warning", part: "turbineAux", active: (s: PowerPlantState) => s.Oil.headerPressure < CstOil.PermissivePressure },
  // The plant flag of the automatic shut-off (ADR 0047): the rotor stopped while the steam was on; the tile opens the Turbine aux page
  { id: "glandSteamShutOff", label: "Gland steam shut off", severity: "warning", part: "turbineAux", active: (s: PowerPlantState) => s.Turbine.glandSteamShutOff },
  // The battery feeds the Safety bus (Vital→Safety open); the tile shows once the Vital bus is back, the annunciator sits on it (#196)
  { id: "upsOnBattery", label: "UPS on battery", severity: "warning", part: "emergencyPower", active: (s: PowerPlantState) => isBatteryFeeding(s) },
  { id: "feedPumpTripped", label: "Feed pump trip", severity: "error", part: "deaerator", active: (s: PowerPlantState) => s.Deaerator.feedPumpTripped },
]
