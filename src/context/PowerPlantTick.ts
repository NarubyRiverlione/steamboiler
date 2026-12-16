/**
 * One tick of the whole plant (0.1 s): the phases of PowerPlantTickPhases.ts in their order (#215). The order is the
 * tick order of docs/dev/architecture.md.
 */
import { OilTick } from "./Oil/OilTick"
import { BoilerBurnerTrip, BoilerLevelHighTrip, BoilerVent, isAtBoilerHighHigh } from "./Boiler/BoilerTick"
import PowerPlantState, { BoilerState, OilState, TurbineState } from "./PowerPlantState"
import {
  closeTick,
  CondenserSide,
  condenserSide,
  FeedSide,
  feedSide,
  powerSupply,
  protectTurbine,
  reversePower,
  steamPath,
  SteamPath,
  Supply,
} from "./PowerPlantTickPhases"

export default function PowerPlantTick(entry: PowerPlantState): PowerPlantState {
  // The simulation has ended (the UPS ran flat, #143): nothing advances
  if (entry.simulationEnded) return entry
  const supply: Supply = powerSupply(entry)
  const { state } = supply

  // The relief valve vents to the atmosphere first, upstream of the main steam valve; that steam leaves the loop
  const ventedBoiler: BoilerState = BoilerVent(BoilerLevelHighTrip(BoilerBurnerTrip(state.Boiler)))
  // The high-high level (ADR 0041) trips the turbine and shuts the feed pump valve before anything is delivered this tick
  const levelHighHigh: boolean = isAtBoilerHighHigh(state.Boiler)
  const oil: OilState = OilTick(state.Oil)
  const turbine: TurbineState = protectTurbine(state, oil, levelHighHigh)

  const steam: SteamPath = steamPath(state, ventedBoiler, turbine, oil, supply.deadBus)
  const condensate: CondenserSide = condenserSide(state, steam)
  const feed: FeedSide = feedSide(state, steam, condensate, ventedBoiler.burnerTripped, levelHighHigh)

  return closeTick(
    supply,
    {
      boiler: feed.boiler,
      heater: feed.heater,
      turbine: reversePower(supply.supplied, steam),
      pumps: { Condenser: condensate.condenser, Deaerator: feed.deaerator, Oil: oil },
    },
    levelHighHigh,
    condensate.deaeratorHighHigh,
  )
}
