/**
 * Off-frequency protection (ANSI 81, #211, ADR 0027): the generator breaker opens when the grid frequency leaves its band, so a
 * generator that is no longer wanted on a sick grid goes off it. Reads the grid frequency, not the shaft rpm, and acts only
 * while the breaker is closed. Per direction an instant limit and a band with a plain delay that resets on leaving it.
 */
import { CstSimulation } from "../const"
import { TurbineState } from "../PowerPlantState"
import { openedGeneratorBreaker } from "./GeneratorBreaker"

const { CstTurbine, DeltaTime } = CstSimulation

// Half a tick of slack, so a delay that is a whole number of ticks is reached on that tick despite the float sum
const isPast = (time: number, delay: number): boolean => time >= delay - DeltaTime / 2

type OffFrequencyTimers = Pick<TurbineState, "underFrequencyTime" | "overFrequencyTime">

const timersCleared: OffFrequencyTimers = { underFrequencyTime: 0, overFrequencyTime: 0 }

const isInUnderBand = (frequency: number): boolean => frequency >= CstTurbine.UnderFrequencyInstant && frequency < CstTurbine.UnderFrequencyBandTop
const isInOverBand = (frequency: number): boolean => frequency > CstTurbine.OverFrequencyBandBottom && frequency <= CstTurbine.OverFrequencyInstant

// The timers one tick on: each runs while the frequency is in its band, resets to 0 outside it
const timersAfter = (turbine: TurbineState, frequency: number): OffFrequencyTimers => ({
  underFrequencyTime: isInUnderBand(frequency) ? turbine.underFrequencyTime + DeltaTime : 0,
  overFrequencyTime: isInOverBand(frequency) ? turbine.overFrequencyTime + DeltaTime : 0,
})

const isUnderTrip = (timed: TurbineState, frequency: number): boolean =>
  frequency < CstTurbine.UnderFrequencyInstant || isPast(timed.underFrequencyTime, CstTurbine.UnderFrequencyDelay)

const isOverTrip = (timed: TurbineState, frequency: number): boolean =>
  frequency > CstTurbine.OverFrequencyInstant || isPast(timed.overFrequencyTime, CstTurbine.OverFrequencyDelay)

/**
 * One tick of the relay, after the turbine has its output for the tick. With the Safety bus dead (no control power, ADR 0055)
 * the timers run on but nothing opens; the breaker opens on the first tick the bus is back. The turbine is not tripped.
 *
 * @param turbine - The turbine state after this tick's turbine tick and reverse power relay.
 * @param frequency - The grid frequency in Hz.
 * @param controlPower - True with the Safety bus live: the relay can open the breaker.
 * @returns The turbine state with the timers advanced and, when an element trips, the breaker open and its tile set.
 */
export function OffFrequencyTick(turbine: TurbineState, frequency: number, controlPower: boolean): TurbineState {
  if (!turbine.generatorBreaker) return { ...turbine, ...timersCleared }
  const timed: TurbineState = { ...turbine, ...timersAfter(turbine, frequency) }
  if (!controlPower) return timed
  const under: boolean = isUnderTrip(timed, frequency)
  const over: boolean = isOverTrip(timed, frequency)
  if (!under && !over) return timed
  return { ...openedGeneratorBreaker(timed), ...timersCleared, underFrequencyTripped: under, overFrequencyTripped: over }
}
