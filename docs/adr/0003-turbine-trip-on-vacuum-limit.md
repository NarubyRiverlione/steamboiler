# The turbine valve trips above the vacuum limit

The turbine valve may only be open, or be opened, while condenser pressure is at or below the **vacuum limit**: one named condenser constant, with its value and source recorded in [design-basis.md](../plant/design-basis.md). If pressure rises above it while the valve is open, a **turbine trip** closes the valve fully, returns the speed mode to Free and clears the PID memory. The operator can always close the valve by hand; reopening is refused until the vacuum is back. Decided in #37.

## Considered options

- **Block opening only:** refuse a larger valve position above the limit, but leave an open valve where it is. Simpler, but the turbine then keeps sending exhaust into a condenser that cannot take it, and safety depends on the operator noticing in time.
- **Turbine trip (chosen):** what real low-vacuum protection does. The exhaust has nowhere to go without vacuum, so the turbine stops taking steam.
- **A window around the old intake bell curve (60–100 mbar):** rejected. #20 takes the bell curve out of the condenser intake, and nothing in a real plant refuses a vacuum for being too deep. The limit is one-sided.
- **A separate start-up permissive, stricter than the trip point:** rejected for now. After a trip the valve stays shut until the operator acts, so one threshold cannot make it keep tripping and reopening, and a second value would be one more number to justify.

## Consequences

- The limit applies wherever the valve position changes: the operator action and the speed PID in the tick. Ramp up and Hold cannot get around it.
- A trip returns to Free, also from the synchronised speed mode ([ADR 0027](0027-generator-load-is-a-resisting-torque.md), #135), although the generator breaker stays closed: the grid holds the speed and the reverse power relay opens the breaker 3 s later (the sequential trip, #202). So the PID cannot restart the turbine on its own once vacuum recovers. Its memory is cleared, so the next Ramp up or Hold starts without a wound-up error.
- `TurbineState` carries a trip flag that the turbine panel shows. The flag is set by a trip and cleared only by the trip reset, once the cause has gone ([ADR 0043](0043-trip-reset.md)).
- Scenarios have to pull vacuum before they open the turbine valve: SJAE enabled and its valve opened once the boiler is above the main steam valve minimum pressure.
- The bypass valve is not affected, and the trip does not open the generator breaker itself: reverse power does (#202, ADR 0027).
- The vacuum limit is no longer the only cause of a turbine trip: the main steam valve closing on low pressure with the turbine valve open trips the turbine the same way ([ADR 0026](0026-valve-flow-follows-pressure.md)).
- Overspeed is a third cause: at or above `MaxRPM` with the valve open the turbine trips the same way ([ADR 0040](0040-turbine-trip-on-overspeed.md)).
