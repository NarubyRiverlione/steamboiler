# Steam Power Plant

A simulated steam power plant: a gas-fired drum boiler drives a turbine and generator, and a condenser returns the steam as water to the boiler.

## Language

### Limits

**Design pressure**:
The highest pressure the boiler may ever reach: 180 bar.
_Avoid_: Max pressure, pressure limit

**Design temperature**:
The highest boiler water temperature: the saturation temperature at design pressure (about 357 °C).
_Avoid_: Max temperature

**Working pressure**:
The pressure the boiler normally runs at when producing steam: 165 bar. Below the design pressure.
_Avoid_: Operating pressure, normal pressure

**Saturation pressure**:
The pressure at which the boiler water boils at its current temperature. In the boiler, pressure follows it (never below atmospheric).
_Avoid_: Boiling pressure, vapour pressure

**Saturation temperature**:
The temperature at which water boils at a given pressure. Condensate leaves the condenser at the saturation temperature of the condenser pressure (about 41 °C at 80 mbar).
_Avoid_: Boiling temperature

**Relief valve**:
The boiler's automatic safety valve. It opens fully at 178 bar and closes again at 171 bar, passes at least all the steam the boiler can make at full gas, and cannot be operated by hand.
_Avoid_: Safety valve, pressure cap, blow-off

**Lift**:
One opening of the relief valve, from opening to closing.
_Avoid_: Trip (a turbine trip closes the turbine valve; a burner trip shuts the gas), pop

**Blowdown**:
The pressure drop between the relief valve opening and closing: 7 bar, about 4% of the opening pressure.
_Avoid_: Hysteresis, deadband

**Vent**:
Steam released by the relief valve to the atmosphere. It leaves the loop and is counted in the mass balance.
_Avoid_: Leak, bleed

### Turbine and generator

**Sync speed**:
The turbine speed at which the generator matches the 50 Hz grid: 3000 rpm.
_Avoid_: Max RPM, rated speed

**Rated steam flow**:
The steam flow the plant is rated for, the full-gas steam flow: 134 kg/s, what full gas makes at 165 bar with the superheater taking its heat first and the Return heated by the extraction heater, measured in a headless run (#113, was 192 with saturated steam in #88, 158 with no heater in #82 and 161 in #74, [ADR 0030](docs/adr/0030-return-pays-real-enthalpy.md)). Rated output follows from it: about 152 MWe at the 31 mbar design vacuum.
_Avoid_: Nominal flow

**Valve capacity**:
The steam flow through the turbine valve or the bypass when fully open at working pressure: 200 kg/s each. The flow falls with boiler pressure. A valve limit, not a steady flow.
_Avoid_: Max steam removal, rated steam flow

**Electric output**:
The power the generator delivers, in MW. On the grid it comes from the steam: the shaft power less the shaft loss at sync speed, times the generator efficiency, 0 MW at the no-load flow and below zero when motoring. In house load operation it is the auxiliary load the generator carries; with both breakers open it is 0 MW.
_Avoid_: Power, electricity, MW readout

**Load**:
The electric power the generator carries. On the grid the speed is held and the load is what the steam makes (the electric output); in house load operation it is a resisting torque on the free shaft, so more load slows it and the hold controller opens the valve.
_Avoid_: Demand, consumption, shaft load, generator torque

**Load setpoint**:
The load the operator asks for, in MW, from 0 up to the load setpoint limit, above the rated output. Only settable with the breaker closed. The load reference moves toward it at the load rate. The Generation page shows it as the outlined needle of the load dial, beside the solid needle of the actual load, and the load knob sets it.
_Avoid_: Net demand, demand, target load

**Load rate**:
The rate at which the load reference moves toward the load setpoint: 3% of the rated output per minute, up and down. When the breaker opens the load is lost at once, whatever the load rate.

**Load reference**:
The load setpoint ramped at the load rate, in MW: what the MW controller makes the electric output follow. 0 with the generator breaker open. The Generation page shows it beside the generator load.
_Avoid_: Load target, ramped setpoint, demand

**MW controller**:
The controller that moves the turbine valve while the generator is synchronised on the grid, toward the load reference. Pure integral: the valve moves at a speed in proportion to the MW error, with a 20 s reset, from where it was at the close up to fully open. It replaces the speed controller on the grid; hand steps of the turbine valve are refused while it owns the valve.
_Avoid_: Load controller, governor, MW PID

**Motoring**:
The generator on the grid taking power instead of giving it: too little steam to cover the shaft loss, so the grid turns the shaft and the electric output reads below zero (5.0 MW in with the valve shut). Reverse power protection is the relay that ends it.
_Avoid_: Reverse load, negative generation

**ANSI 81 (off-frequency protection)**:
The protection that opens the generator breaker when the grid frequency stays outside its band: instantly below 47.0 Hz or above 51.5 Hz, after 20 s between 47.0 and 47.5 Hz, after 30 min between 51.0 and 51.5 Hz. It reads the grid frequency, not the shaft speed, and does not trip the turbine, so the unit can sync again once the frequency recovers. It needs control power from the Safety bus. The **UNDER FREQUENCY** and **OVER FREQUENCY** tiles light when it opens the breaker and go out on the next close.
_Avoid_: Frequency trip (the turbine is not tripped)

**Reverse power**:
The protection relay (ANSI 32) that opens the generator breaker when the generator motors: it picks up below minus half the motoring power (−2.5 MW). Its sequential stage acts after 3 s while the turbine is tripped; its backup stage acts after 20 s of motoring without a trip and trips the turbine too. It needs control power from the Safety bus. The REVERSE POWER tile lights when it opens the breaker.
_Avoid_: Reverse power trip (it is a breaker opening; only the backup stage trips the turbine), anti-motoring

**Sequential trip**:
The order of a non-fault turbine trip: the valves shut first and the generator breaker opens only once reverse power proves the shaft is no longer driven, so it cannot overspeed. Every turbine trip in the sim goes this way.
_Avoid_: Delayed trip, sequential stop
_Avoid_: Ramp rate (that is the run-up rate), load ramp

**Generator breaker**:
The breaker between the generator and the plant's grid connection. Closed, the generator can carry load; open, the electric output is 0 MW.
_Avoid_: Main breaker, sync breaker

**Grid supply breaker**:
The station supply: through it the grid feeds the auxiliary bus. It carries no export. Closing it while the unit aux breaker is closed opens the unit aux breaker on the same tick.

**Slip**:
The generator speed less the grid speed (3000 rpm), in rpm (1 rpm is 0.0167 Hz on the two-pole generator). The generator breaker closes only at a positive slip of 0 to +4 rpm (0 to +0.067 Hz), by hand or by auto-sync.
_Avoid_: speed error, detuning

**Auto-sync**:
The turn switch on the Generation page that closes the generator breaker for the operator: allowed only in Hold at 3000 rpm, it aims the speed at 3003 rpm, closes the breaker once the slip is in the window (at 0 MW) and turns itself off. No phase check yet (the synchroscope of M4).
_Avoid_: synchroniser, auto close

**Town grid**:
The grid the plant feeds: a town with a demand of its own (1000 MW) and the rest of the grid as one aggregate supplier, about 1200 MW in all, so the plant is about 13 % of it and moves its frequency. One frequency, no angle, no tie line.
_Avoid_: Infinite bus, network, the grid (alone, when the town grid is meant)

**Grid frequency**:
The one frequency of the town grid, in Hz: it rises while supply exceeds the load and falls while the load exceeds it, slowed by the system's inertia (H = 4 s). While the generator breaker is closed it sets the shaft speed (60 × the frequency, two poles). It moves with the balance of the town's demand against the plant and the rest of the grid: a plant trip shows a RoCoF and a nadir.
_Avoid_: Generator frequency (that follows the shaft, and equals it only on the grid), line frequency

**RoCoF**:
Rate of change of frequency: the grid frequency change over the last 500 ms, in Hz/s. A 60 MW shortfall on the town grid starts at about −0.31 Hz/s.
_Avoid_: Frequency slope, df/dt (in text)

**Headroom**:
The spare capacity of the rest of the grid, in MW: its ceiling (the town demand, 1000 MW, plus the plant's own auxiliary load) less what it supplies. About what the plant is not supplying (152 MW at rated output), none with the plant off the grid. It does not regenerate: a full-load plant trip uses it all, and a further disturbance finds nothing left, so the frequency keeps falling.
_Avoid_: Reserve, spinning reserve

**Secondary control**:
The slow integral on the frequency error that moves the rest of the grid's scheduled output, so the frequency returns to 50.00 Hz after a disturbance and while the plant ramps its load (time constant 120 s). Behind it the primary response (droop 5 %, 10 s lag, 10 mHz deadband) acts at once but leaves an offset.
_Avoid_: AGC, load-frequency control

**Unit aux breaker**:
Lets the generator feed the auxiliary bus. It closes only inside the ±2 rpm window and auto-opens when the speed leaves it. Closing it while the grid supply breaker is closed opens the grid supply breaker on the same tick (the seamless transfer: the bus is never dead).
_Avoid_: Incomer, station service breaker

**Auxiliary bus**:
The electrical bus that powers the plant's own pumps and turbine auxiliaries.
_Avoid_: Station bus, house bus

**Auxiliary load**:
The electric power the plant's own pumps and turbine auxiliaries draw, in MW: the feed, condensation, recirculation and air extraction pumps, the lube oil pump and the turning gear motor. Burner fan, vents and lighting are not counted. Not the basic load on synchronising.
_Avoid_: Station service, parasitic load, house load (see house load operation)

**Net output**:
The electric output less the auxiliary load, in MW. Negative means the plant imports power, drawn from the grid supply.
_Avoid_: Net demand, net load

**House load operation**:
The generator carries only the auxiliary bus, with the unit aux breaker closed and the generator breaker open: the unit runs on its own load (the island). The unit aux breaker's ±2 rpm speed window applies here only, with the shaft free; while synchronised the shaft follows the grid and ANSI 81 protects. Opening the generator breaker at a high load is a load rejection that the unit may not survive.
_Avoid_: Island mode, islanding

**Diesel generator**:
The onsite standby generator that can feed the auxiliary bus on its own, for an island start. It needs the Vital bus as cooling power: RUN does nothing while it is dead, and the diesel stops when it dies. It is sized for the auxiliary load at start-up flows, so the plant cannot run at full output on it.
_Avoid_: Emergency generator, black-start unit, diesel set

**Diesel breaker**:
The breaker through which the diesel generator feeds the auxiliary bus.
_Avoid_: Emergency breaker

**Island start**:
Bringing the plant up from every source dead: the EMY diesel gives the Vital bus, the big diesel starts on its cooling power and closes onto the dead Auxiliary bus, Aux→Vital takes the Vital bus over and the EMY selector goes to OFF. Scenario `island-start`.
_Avoid_: Dark start, black start, cold start

**Dead bus**:
The grid supply breaker, the unit aux breaker and the diesel breaker are all open: the auxiliary bus has no supply and every pump stops. The pumps resume at their set positions when a breaker closes. This is the Auxiliary bus only: the Vital bus is dead when the Aux→Vital breaker is open or the Auxiliary bus is dead, and the Safety bus when neither the Vital bus nor the UPS feeds it.
_Avoid_: Blackout, loss of power

**Vital bus**:
The electrical bus that carries the controller controls, the board's LCD readouts and the annunciator. Live when the Aux→Vital breaker is closed and the Auxiliary bus is live, or when the EMY breaker is closed. It has no battery: a dead Auxiliary bus kills it and the Aux→Vital breaker opens by itself.
_Avoid_: Control bus, DC bus (the model has no DC distribution)

**Safety bus**:
The electrical bus that carries breaker control power and the trip reset. Fed by the Vital bus through the Vital→Safety breaker, or by the UPS while that breaker is open. Dead when neither feeds it: the Vital bus is dead and the UPS charge is 0%, or the Vital→Safety breaker is open and the UPS charge is 0%.
_Avoid_: Emergency bus, DC bus

**Control power**:
The power from the safety bus that the breaker coils and the trip reset need. Without it, breaker commands do nothing. Two exceptions: the Vital→Safety breaker needs none (a flat battery stays recoverable), and the local mechanical trips need none. The Aux→Vital breaker needs it to close.
_Avoid_: DC supply, trip supply

**UPS**:
The battery that takes the Safety bus by itself when the Vital bus dies. It runs about 30 minutes; at 0% charge with the Vital bus dead the simulation ends.
_Avoid_: Battery, backup power

**UPS charge**:
The UPS's stored energy in percent, 0 to 100. Drains at a constant rate whenever the battery feeds the Safety bus (the Vital→Safety breaker is open), also with the Vital bus back; recharges at one fixed rate only while that breaker is closed and the Vital bus is live.

**Battery breaker**:
The derived breaker that connects the UPS battery to the Safety bus: closed exactly when the Vital→Safety breaker is open. It has no operator control.
_Avoid_: Battery switch, UPS breaker

**EMY diesel**:
The standby set on the Vital bus (`EmergencyDiesel`), with a selector OFF / AUTO / ON. AUTO starts it on a dead Vital bus and keeps it running until the selector goes to OFF and back; ON is the test run. No rating, no overload. After the start time a fixed warm-up lights Ready to close.
_Avoid_: Emergency generator

**EMY breaker**:
The breaker (`emyBreaker`) from the EMY diesel to the Vital bus. Automatic only, no operator control: it closes when the diesel runs and the Aux→Vital breaker does not feed the Vital bus, and opens when that breaker closes.

**Aux→Vital breaker**:
The breaker (`vitalFeedBreaker`) that feeds the Vital bus from the Auxiliary bus. It opens by itself on a dead Auxiliary bus; the operator closes it, only while the Auxiliary bus is live, and it needs control power.
_Avoid_: Vital breaker

**Vital→Safety breaker**:
The breaker (`safetyFeedBreaker`) that feeds the Safety bus from the Vital bus. It opens by itself when the Vital bus is dead and the battery takes over in the same tick; the operator closes it, only while the Vital bus is live, and it needs no control power.
_Avoid_: Safety breaker

**Vacuum limit**:
The highest condenser pressure at which the turbine valve may be open or be opened. Above it the exhaust steam has nowhere to go, so the turbine is not allowed to take steam.
_Avoid_: Bell curve, optimal pressure, vacuum permissive

**Free mode**:
The speed mode in which the operator moves the turbine valve by hand and no controller acts on it.
_Avoid_: Manual mode

**Ramp up**:
The speed mode for every start: the turbine valve moves automatically so the turbine climbs to the selected run-up point at the run-up rate. On arrival it engages hold mode at that point. It only goes up.
_Avoid_: Run-up mode, auto start

**Hold mode**:
The speed mode that keeps the turbine at the selected run-up point by moving the turbine valve. It engages only within ±5 rpm of that point, and never takes the turbine to a new speed. It is also the mode that adds steam when the auxiliary load is added to the free shaft in house load operation, and the one a load rejection ends in.
_Avoid_: Autopilot, speed hold, cruise

**Synchronised mode**:
The speed mode the turbine is in while a breaker ties the generator to a load. On the grid the speed is held at 3000 rpm and the MW controller moves the valve; in house load operation it keeps the turbine at sync speed like hold mode at 3000 rpm. The operator cannot choose another speed mode or run-up point while it lasts. Closing the breaker enters it; opening the generator breaker (with the unit aux breaker open) or the unit aux breaker's auto-open ends it in hold mode at 3000 rpm, opening the unit aux breaker by hand ends it in free mode, and a turbine trip ends it in free mode. It holds when the generator breaker opens with the unit aux breaker closed.
_Avoid_: Grid mode, sync hold

**Run-up point**:
One of the fixed speeds the operator can select: 500, 1500, 2500 or 3000 rpm (sync speed). Ramp up climbs to it and hold mode keeps it.
_Avoid_: Setpoint (on its own), soak point

**Run-up rate**:
The rate, in rpm per minute, at which Ramp up moves its speed reference toward the selected run-up point. The turbine is brought up gradually to protect the rotor, not as fast as the steam would take it.
_Avoid_: Acceleration, ramp rate, spin-up

**No-load flow**:
The steam flow that holds the turbine at sync speed with the breaker open: it only covers the turbine's own losses (windage and bearings).
_Avoid_: Idle flow, minimum flow

**Turbine trip**:
The automatic, full closing of the turbine valve when condenser pressure rises above the vacuum limit, or when the main steam valve closes on low pressure with the turbine valve open. It also returns the speed mode to Free; the turbine only takes steam again when the operator reopens the valve.
_Avoid_: Trip (on its own); for the operator's planned stop see Shutdown

**Exhaust quality**:
The share of the turbine exhaust that is still vapour, by mass. The rest is exhaust moisture, already liquid when it reaches the condenser.
_Avoid_: Dryness, wetness

### Flue gas

**Superheater**:
A passive bank of tubes first in the flue gas path, before the boiler surface, that heats the steam leaving the boiler to about 540 °C. It has no valve in the steam path: its heat follows from the gas, its surface and the steam flow ([ADR 0044](docs/adr/0044-superheater-with-spray-attemperator.md)).
_Avoid_: Reheater (steam that goes back to the boiler between turbine stages: not built)

**Steam temperature**:
The temperature of the steam after the superheater and the attemperator, one lumped state with a lag of 100 s. Held at 540 °C by the attemperator; saturation with no flow. The high steam temperature alarm is at 555 °C.
_Avoid_: Superheater temperature, boiler temperature (the water)

**Attemperator**:
The spray valve that injects feedwater into the steam between the superheater stages to hold the steam temperature at 540 °C. A PID moves it in Auto; the operator sets it in Manual.
_Avoid_: Desuperheater (the same device on the main steam line or on the bypass: not built)

**Spray water**:
The feedwater the attemperator injects, taken from the feed pump discharge before the extraction heater, out of the flow that reaches the boiler and into the steam flow to the turbine and bypass.

**Flue gas**:
The exhaust of the burner, on its way through the boiler and the economizer to the chimney.
_Avoid_: Exhaust (that is the turbine's), smoke

**Economizer**:
The heat exchanger where flue gas heats the Return on its way to the boiler. With no Return it recovers nothing.
_Avoid_: Feedwater heater, preheater

**Stack temperature**:
The flue gas temperature where it leaves for the chimney.
_Avoid_: Exit temperature, chimney temperature

**Boiler efficiency**:
The share of the fuel's lower heating value that ends up in the water, counting the boiler and the economizer together.
_Avoid_: Burner efficiency, gas efficiency

**Extraction steam**:
Steam taken from the turbine partway through its expansion.
_Avoid_: Bleed steam, tap steam

**Extraction heater**:
The heat exchanger where extraction steam heats the Return on its way to the economizer.
_Avoid_: Feedwater heater, preheater

**Heater drain**:
The condensed extraction steam, pumped forward into the Return after the extraction heater.
_Avoid_: Drain (that is the boiler's)

**Cooling water**:
The water that takes the condenser's heat, drawn in by the recirculation pump.
_Avoid_: Recirculation water, circulating water

**Cooling water rise**:
How much the cooling water warms up across the condenser.
_Avoid_: Temperature rise, delta T

**Terminal temperature difference**:
How far the cooling water leaves below the saturation temperature of the condenser.
_Avoid_: TTD, approach

### Condenser vacuum

**Condenser pressure**:
The absolute pressure in the condenser shell: the shell vapour pressure plus the air pressure.
_Avoid_: Vacuum (that is how far it is below atmospheric), back-pressure (that is the turbine's view of it)

**Shell vapour pressure**:
The pressure of the steam in the condenser shell: the saturation pressure at the temperature where the cooling water takes exactly the heat the exhaust brings.
_Avoid_: Saturation pressure (that is the boiler's), steam pressure

**Air pressure**:
The pressure of the air in the condenser shell, from the air inventory.
_Avoid_: Vacuum offset, air partial vacuum

**Air in-leakage**:
Air that leaks into the shell from outside, in kg/s. With the vacuum system stopped it is the only reason the vacuum is lost. It is small while the gland seal holds and large while it does not.
_Avoid_: Leak (the Vent is steam leaving the boiler), vacuum decay

**Gland seal steam**:
Steam admitted to the shaft glands, where the shaft leaves the casing, to keep air out of the casing. The operator switches it on, and only while the rotor turns.
_Avoid_: Gland leak, seal air

**Gland seal**:
The sealed or unsealed state of the glands, set by whether gland seal steam is on.
_Avoid_: Gland pressure

**Lube oil header**:
The oil line that feeds the turbine bearings. One oil pump builds its pressure; the turbine cannot be rolled below the permissive pressure, and a running turbine trips below the trip pressure.
_Avoid_: Trip oil (the hydraulic oil of the trip system)

**Roll-off**:
The moment the steam takes the rotor off the turning gear: the turbine valve opens with the gear still engaged, and the gear throws itself out once the rotor passes the standstill speed. Nobody disengages the gear to roll.
_Avoid_: Disengage to roll

**Turning gear**:
The gear that turns the stopped rotor at a few rpm. The operator engages it by hand (it needs lube oil pressure). The turbine valve cannot be opened on a stopped rotor off the gear, so the roll starts on the gear: the steam takes the rotor above the standstill speed and the gear throws itself out.
_Avoid_: Barring gear (use one name)

**Vacuum breaker**:
A valve that lets outside air into the condenser shell. The operator opens it in an emergency stop; a trip never opens it. While it is open the vacuum cannot be held.
_Avoid_: Breaker (the generator breaker closes the circuit), hood relief

**Vacuum system**:
The air extraction pump and the SJAE together: the machines that remove air from the shell.
_Avoid_: Vacuum reducers, vacuum pumps

### Operation

**Ambient temperature**:
The temperature of the plant's surroundings: 20 °C. Heat loss stops here.
_Avoid_: Room temperature, minimum temperature

**Cold state**:
The plant at rest: all water at ambient temperature, atmospheric pressure, every pump, valve and the gas off. The UI and the cold scenarios start here.
_Avoid_: Cold start (that is the operation of bringing the plant up from the cold state), warm start

**Pressure hold**:
The phase after the boiler has been brought up to working pressure, in which the operator keeps it there by matching the steam the boiler generates to the steam leaving it, with the gas.
_Avoid_: Pressure control, steady state (that is the outcome, not the operation)

**Snapshot**:
A saved full plant state that a scenario can start from instead of replaying the operation leading up to it.
_Avoid_: Preset (that is the UI choice that loads a snapshot, or the cold state, into the app), save game

**Preset**:
A start state the operator picks in the app's Presets popup (#24): Cold & dark, Hot standby or At pressure. Loading one replaces the whole plant state with the cold state or a snapshot.
_Avoid_: Scenario (that is a headless-runner script that plays actions over time)

**Playback speed**:
How many simulated seconds pass per wall-clock second in the app: Pause, 1x, 10x or 60x. It changes how often the plant ticks, never the physics or the size of a tick.
_Avoid_: Time scale, sim speed, speed (alone: that is the turbine's)

**Simulated clock**:
The plant time elapsed since the current plant state was loaded, shown in the header. It is not part of the plant state, so snapshots do not hold it.
_Avoid_: Game time, uptime

**Makeup**:
Demineralised water fed into the condenser hotwell from outside the loop, to top up losses. Never into the boiler.
_Avoid_: Fill, top-up valve

**Reject**:
Hotwell water sent out of the loop to storage when the hotwell is too full.
_Avoid_: Dump, overflow

**Return**:
Hotwell water pumped by the condensation pump into the deaerator, which heats it to 3 bar with turbine or boiler steam and passes it on through the extraction heater and the economizer into the boiler. The heater drain cascades back into the deaerator; the economizer heats the water with flue gas. Limited by what the hotwell holds and the room left in the boiler; whatever cannot be returned stays in the hotwell.
_Avoid_: Feedwater, refill

**Deaerator**:
The steam-heated feedwater tank between the hotwell and the boiler, held at 3 bar (about 134 °C). Steam comes from the turbine tap first and from the boiler through the **let-down valve** for the rest (split range). See [plant/deaerator.md](docs/plant/deaerator.md).
_Avoid_: Feedwater tank, open heater

**Hotwell level**:
How full the hotwell is, as the water volume over the hotwell's total volume. Measured on volume, not mass, as a real level gauge does.
_Avoid_: Hotwell fill, hotwell mass

**Normal level**:
The hotwell level the loop is run at: 70%, inside the working band.
_Avoid_: Target level, setpoint (on its own)

**Working band**:
The hotwell levels the operator keeps without acting: 55% to 75%. Makeup opens below it and reject above it, in proportion to the distance; both are shut inside it.
_Avoid_: Deadband, control band

**Hotwell level alarm**:
A warning when the hotwell level falls below 25% or rises above 85%. Nothing is limited or tripped automatically.
_Avoid_: Level trip, low-low, high-high (those are protections)

**Low-low level**:
The hotwell level below which the condensation pump would cavitate: 10%. Reaching it causes a condensation pump trip.
_Avoid_: Empty, dry hotwell

**Condensation pump trip**:
The automatic, full closing of the condensation pump valve when the hotwell level falls below the low-low level. The pump only runs again when the operator reopens it, and that is refused while the level is still below low-low.
_Avoid_: Pump stop, start inhibit

**High-high level**:
The hotwell level above which the hotwell may overfill: 95%. Reaching it causes a makeup block.
_Avoid_: Full, overflow

**Makeup block**:
The protection at the high-high level: makeup closes and cannot be opened, and reject is forced fully open, until the hotwell level is back below the high alarm (85%).
_Avoid_: Makeup trip, overfill clamp

**Burner low-low level**:
The boiler water level below which the burner trips: 20% of the boiler volume.
_Avoid_: Empty, dry boiler

**Burner trip**:
The automatic shutting of the gas to 0 when the boiler water level falls below the burner low-low level. The gas only comes back when the operator raises it, and that is refused while the level is still below low-low.
_Avoid_: Gas limit, burner stop, trip (on its own)

**Heat loss**:
Heat the boiler gives off to its surroundings, proportional to how far the water is above ambient temperature.
_Avoid_: Cooling rate, natural cooling (that is the resulting behaviour, see Natural cooldown)

**Heating-rate limit**:
The fastest the boiler water temperature may rise without over-stressing the drum: about 100 K/h (0.028 K/s). Going over it raises an alarm; nothing is limited or tripped automatically.
_Avoid_: Ramp limit, max heat-up rate

**Playback speed**:
How fast the app runs the plant: Pause, 1x, 10x or 60x, meaning 0, 10, 100 or 600 ticks per wall-clock second. `DeltaTime` stays 0.1 s and the physics does not change. An alarm drops it to 1x.
_Avoid_: Time scale, time multiplier, game speed

**Simulated clock**:
The plant time since the start of the run, in h:mm:ss: ticks run times `DeltaTime`. It is not wall time and it is not in the plant state.
_Avoid_: Timer, uptime

**Natural cooldown**:
The plant left alone with gas off and all valves closed, cooling down on its own. It is the state a Shutdown ends in.
_Avoid_: Shutdown (that is the operator procedure leading to it), trip

**Shutdown**:
The operator's planned stop, the way the plant is meant to be taken out of service: gas off, breaker open, speed mode to Free with the turbine valve closed, then the main steam valve and the bypass valve closed. Nothing trips; it ends in the Natural cooldown.
_Avoid_: Trip, cooldown (that is the state that follows)
