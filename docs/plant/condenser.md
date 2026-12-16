# Condenser

Turns steam from the turbine exhaust and the bypass back into water, under vacuum, and collects it in the hotwell. Sizes are in [design-basis.md](design-basis.md). Code: `src/context/Condenser/CondenserTick.ts`, `src/utils/condenserCalculation.ts`.

## Condenser pressure and the vacuum system

The condenser pressure, shown as a vacuum readout in mbar, is the **shell vapour pressure** plus the **air pressure** ([ADR 0035](../adr/0035-condenser-pressure-is-vapour-plus-air.md), terms in `GLOSSARY.md`). Constants live in `CstSimulation.CstCondenser` (`src/context/const.ts`); sized values and sources are in [design-basis.md](design-basis.md#condenser-and-water-loop) and the [research note](../research/2026-11-condenser-air-system.md).

**Shell vapour pressure** is algebraic, with no vapour inventory. Each tick `solveShellVapourPressure` finds, by bisection, the pressure at which the limited exchanger (`condenserHeatCapacity`) takes exactly the heat the intake brings (`condensingDemand`: Σ flow · (h − hf) at that pressure, so moisture costs nothing and heat above saturated vapour is included). The exchanger heat rises with the saturation temperature and the demand falls with it, so the root is unique. It lies between a floor and a ceiling:
- **Floor:** the vapour pressure of the hotter of the cooling water intake and the hotwell water. With nothing to condense the shell is not cooler than the water in it (about 12 mbar at 10 °C, 23 mbar at 20 °C).
- **Ceiling:** `HoodReliefPressure` (1353 mbar) less the air pressure. If the exchanger cannot take the heat even there, the pressure sits at the ceiling and what the exchanger cannot condense leaves through the hood relief: `ventedTotal` (kg, a boundary flow of the water inventory). Long before that the pressure has passed the vacuum limit and the turbine has tripped.

**Air** is a mass inventory `airMass` (kg) in the shell volume `ShellVolume`; `airPressureOf` is P = m · R · T ÷ V with T the shell saturation temperature. The cold plant starts with the shell full of air at 1 bar. `calculateAirInventory` runs each tick (implicit step, stable for any capacity):
- **In-leakage:** only while the shell is under atmospheric pressure, and it follows the gland seal at once ([ADR 0047](../adr/0047-gland-seal-steam-sets-the-air-in-leakage.md)): `AirLeakRate` (0.0022 kg/s) while the gland steam is on (sealed), `OpenGlandAirLeakRate` (0.14 kg/s, a labyrinth estimate, UNVERIFIED) while it is off. With the glands open the air pump (0.3 m³/s) settles at about 210 kg of air, 416 mbar with the vapour on top: above the vacuum limit (327 mbar) and above the SJAE suction limit, so the SJAE never joins. A working vacuum needs the gland steam on.
- **Gland steam** ([`GlandSteam.ts`](../../src/context/Turbine/GlandSteam.ts), `glandSteamOn` in `TurbineState`, `SET_GLAND_STEAM`): an operator switch, admitted only while the rotor turns (turning gear engaged or above the standstill rpm) and shut off again when it stops turning. While on it takes `CstGlandSteam.Flow` (0.1 kg/s) of steam from the boiler and the gland condenser returns it to the hotwell as condensate (limited to the steam in the drum, and taking its hotwell room first), so the water balance holds. Start-up order: lube oil, turning gear, gland steam, vacuum, roll.
- **Out:** the vacuum system removes volume, S · ρ_air = S · m ÷ V kg/s. The pump and the SJAE each have a volumetric capacity S; they remove air only, not vapour.
- With the vacuum system stopped and the glands sealed the vacuum is lost by in-leakage only, over hours (ADR 0035, consequences); with them open it goes about 64 times faster. There is no decay constant.

**Air extraction pump (CAR)**
- Toggle starts and stops the pump; capacity `CAR_Capacity` (m³/s), always removing while on. It has the size of a real hogger (0.3 m³/s, HEI Table 8): with the glands sealed it pulls 1 bar down to the vacuum limit in about 30 minutes (1880 s in `bypass-loop`) and holds about 6 mbar of air alone. It hogs; the SJAE holds

- **Seal water (#166, [ADR 0035](../adr/0035-condenser-pressure-is-vapour-plus-air.md)):** the pump is a liquid ring pump. `sealWaterTemperature` (starts at the cooling water temperature) sets its floor, the vapour pressure of the water, and its capacity is `CAR_Capacity · (1 − floor ÷ shell pressure)`, nothing at the floor (`sealWaterCalculation.ts`). While it runs the water takes `CAR_ShaftPower` and the latent heat of the vapour condensing in the ring (`CAR_CondensationFactor`); the cooler removes `CAR_SealCoolerUA` × (water − cooling water intake) while `sealWaterCoolerOn` (no operator action yet, a scenario sets it off). Running with the cooler on it settles at about 19.5 °C (floor about 23 mbar, near the design vacuum, so the pump alone holds the air at several kg, not 3 kg). The alarm `airPumpSealWaterHigh` lights from 40 °C; from 55 °C the pump trips (`airPumpTripped`: the pump stops, cannot start, the alarm `airPumpTripped`) and only the trip reset clears it, once the water is under 40 °C. The SJAE has no floor. One pump; a standby pump and seal cooling control are a follow-up.

**Steam jet air extraction (SJAE)**
- Toggle enables or disables it, plus open and close buttons for the valve in `SJAE_ValveStep` (5%) steps; capacity `SJAE_Capacity` scales linearly with the valve position, so a closed valve removes nothing
- Its motive steam is taken from the boiler, so it does not depend on the main steam valve: it runs with the valve shut, as on a real cold start on auxiliary steam ([research](../research/2026-11-sjae-motive-steam.md)). It uses no steam from the water balance; a real holding ejector's steam drains back to the hotwell, under 1% of the bypass flow
- Auto-disables when the boiler pressure is at or below `MainSteamValveMinimumPressure` (10 bar, too little motive pressure), or when the condenser pressure is above `SJAE_SuctionLimit` (170 mbar: the ejector breaks and removes nothing; the pump pulls the first vacuum)

The vacuum does not limit the intake: all turbine exhaust and bypass steam enters the condenser. `OptimalPressure` (31 mbar, the design vacuum) and `OptimalPressureBellWidth` only set the band shown on the vacuum readout. The turbine valve is interlocked with the condenser pressure: above the vacuum limit (`VacuumLimit`, value and source in [design-basis.md](design-basis.md#steam-path-and-turbine)) it cannot be opened, and an open valve closes in a turbine trip (see [turbine.md](turbine.md#vacuum-interlock-and-turbine-trip)). The pump alone gets the air to a trace and the shell under the limit; the pressure stays there only while the cooling water condenses the steam coming in.

## Energy balance

The condenser is a limited, single-pass heat exchanger ([ADR 0032](../adr/0032-limited-condenser-and-stream-enthalpy.md)). `calculateCondensation` implements the condensation:

1. Saturation temperature of the shell vapour pressure (`saturationTemperature`: mbar to bar, then `getBoilingPoint`; about 41 °C at 80 mbar, 24.7 °C at 31 mbar), the root of the heat balance above
2. Cold recirculation mass flow from the recirculation valve position (`RecirculationPump_MaxFlowRate`, 7400 L/s)
3. The exchanger (`condenserHeatCapacity`): the shell side is isothermal, so Q = ε · ṁ · cp · (Tsat − Tin) with ε = 1 − exp(−UA / (ṁ · cp)). UA is `HeatExchangerUA` (27 000 kW/K) at the full flow and scales with the flow to the power 0.5 (HEI); half the flow gives UA ÷ √2. No flow gives no heat, with no division by zero, and there is no heat at or below the intake temperature. At the design point the water rises about 8.5 K and leaves about 6 K under the saturation temperature; it never reaches it with flow on.
4. The streams are split at that pressure (see [Intakes](#intakes)). The vapour and the heat above saturated vapour take the exchanger capacity: below the ceiling it covers them exactly and all of it condenses; at the ceiling it covers a share and the rest of the vapour is vented
5. The cooling water outlet temperature (`coolingWaterOutletTemperature`) is the intake temperature plus the heat actually taken over ṁ · cp
6. The condensate and the moisture (kg, exactly that balance, no speed-up factor; the pump and the surface are sized for it, see [design-basis.md](design-basis.md#condenser-and-water-loop)) are limited by the room left in the hotwell after the exhaust moisture (`CstCondenser.TotalVolume` minus its volume, ÷ the specific volume at the hotter of the hotwell and the condensate, so the mix stays within the hotwell volume); what does not fit is vented. The hotwell collects the condensate
7. The condensate outlet temperature (`newOutletTemperature`) is exactly the saturation temperature: a pure function of the condenser pressure. The cooling water only sets how much steam condenses, not the condensate temperature. The incoming steam matters only through its enthalpy (see [Intakes](#intakes)): each kg of vapour costs the latent heat. With no recirculation flow nothing condenses and the temperature is still the saturation temperature. There is no sub-cooling.

A condensation pump moves hotwell water into the deaerator as the **Return** (`returnRate`, kg per tick; the pump flow in L/s is converted at the hotwell temperature). It does not feed the boiler itself: the water goes on from the deaerator through the boiler feed pump, the boiler's only water supply ([deaerator.md](deaerator.md#boiler-feed-pump-112), [ADR 0002](../adr/0002-makeup-into-hotwell.md)); its limits are in [feedwater-loop.md](feedwater-loop.md#return-and-capacity).

The hotwell is 50 m³, starting at 35 m³ (70%), sized at about 3 minutes of full-gas condensate below the normal level ([ADR 0009](../adr/0009-hotwell-sized-from-condensate-flow.md)). It holds `hotwellWaterMass` (kg); `hotwellWaterVolume` and the level are derived from it at `hotwellTemperature` ([ADR 0007](../adr/0007-water-state-is-mass-in-kg.md)), so a hot hotwell shows a higher level for the same water. Makeup and reject are valve flows in L/s converted to kg at the hotwell temperature; makeup stops at the hotwell room.

The hotwell temperature is the mass-weighted mix of the existing hotwell water, the condensate and exhaust moisture at saturation temperature and the makeup water (20 °C). In `bypass-loop` it settles near 27 °C (the condenser at about 30 mbar, held by the loop operator). The condensing capacity falls with the saturation temperature, so at a given cooling water flow the pressure settles where the exchanger takes exactly the intake's heat. Whole-plant check: at the end of `turbine-load` the fuel heat equals stack, electric output, generator and shaft losses, cooling water and boiler heat loss within 0.5% (golden test).

## Hotwell makeup and reject

- **Makeup valve**: demineralised water from outside the loop into the hotwell (`makeupValvePosition`, totalizer `makeupTotal`)
- **Reject valve**: hotwell water out of the loop to storage (`rejectValvePosition`, totalizer `rejectTotal`)

Two protections act in `CondenserTick` ([ADR 0011](../adr/0011-hotwell-protections-in-the-tick.md)): below `HotwellLowLow` (10% of the volume) the condensation pump trips (`condensationPumpTripped`, valve shut, no return), and from `HotwellHighHigh` (95%) the reject flows fully open without changing the stored valve position. The reducer refuses to open the pump while the level is below low-low.

Two annunciator alarms warn ahead of them (#59), rows of `navigation/alarms.ts` owned by the condenser: "Hotwell level low" below `HotwellLow` (25%) and "Hotwell level high" from `HotwellHigh` (85%). A third, the error tile "Hotwell level high-high" (#157), is lit while the overfill clamp acts (from `HotwellHighHigh`, 95%, the constant the tick reads). They are derived from the level, so there is no state, deadband or latch (nothing latches in the sim), and the tick is unchanged. The limits are our own numbers ([design basis](design-basis.md)).

**Level gauge zones (#54).** The hotwell level instrument draws red below `HotwellLowLow` (10%) and from `HotwellHighHigh` (95%), orange from the trip up to the alarm (10-25% and 85-95%), green for the working band `HotwellWorkingLow` to `HotwellWorkingHigh` (55-75%, both ends included) and no colour between (25-55% and 75-85%). The limits are the constants above, the pair `HotwellLow` / `HotwellHigh` is the same one the alarms read; all hotwell limits act in the sim. Built by the generic `levelZones` ([ui-board.md](../dev/ui-board.md#level-zones)).

Loop targets, the working band and the operator that holds them are in [feedwater-loop.md](feedwater-loop.md).

## Intakes

The condenser takes steam from two paths: the turbine exhaust and the boiler bypass valve. `PowerPlantTick` removes the steam from the boiler first and passes those same-tick flows to `CondenserTick`, so every kg through either valve arrives in the condenser in that tick (`intakeFlowRate` is their sum). Condenser vacuum acts on turbine back-pressure and power, not on the exhaust mass flow (#14).

Every stream enters at its real enthalpy (`{ flow, enthalpy }`, kJ/kg; [ADR 0032](../adr/0032-limited-condenser-and-stream-enthalpy.md), [ADR 0028](../adr/0028-exhaust-splits-by-quality-at-condenser-intake.md)). `splitStreamAtCondenser` compares it with saturated vapour at the new condenser pressure:

- **Below saturated vapour:** it splits into moisture and vapour by quality x = (h − hf) ÷ (hg − hf). The vapour must be condensed. The moisture goes straight to the hotwell in the same tick, at saturation temperature, and costs the cooling water nothing.
- **Above saturated vapour:** it is all vapour, and the extra heat (h − hg per kg) loads the cooling water in that tick before any vapour condenses, so less condenses. It is part of the demand the pressure solves for, so nothing is left over below the ceiling.
- **Bypass:** the steam of the boiler pressure at the steam temperature (`getInletEnthalpy`, #113): superheated, with the spray water counted in its flow and no bypass desuperheating spray. Its heat above saturated vapour loads the cooling water first (the rule above); at 540 °C and 165 bar that is about 826 kJ/kg more than the latent heat alone.
- **Turbine exhaust:** the inlet enthalpy minus the work the shaft actually took per kg (`getExhaustEnthalpy`, `steamTable.ts`): `IsentropicEfficiency` × the drop × `shaftWorkFraction(rpm)` (x(2 − x), x = rpm ÷ sync; 0 at standstill, 1 at sync). `PowerPlantTick` works it out from the same pressures `TurbineTick` uses for the enthalpy drop, see [turbine.md](turbine.md#electric-output-14-on-the-grid-from-the-steam-since-201). The exhaust is about 0.67 vapour at 165 bar to 100 mbar at sync speed, drier during run-up, and at standstill it behaves like bypass steam.
- **Full hotwell:** what does not fit in the room left is vented through the hood relief (`ventedTotal`), so no mass is lost from the count; condensation and makeup get what room remains.

`condensationRate` counts everything entering the hotwell, moisture included, so it equals the intake in a steady state.

## Remaining empirical areas

`ShellVolume` (UNVERIFIED, derived), the pump and SJAE capacities and the hood relief pressure (weak sources) in [design-basis.md](design-basis.md#condenser-and-water-loop); the exchanger UA at low flow ([ADR 0032](../adr/0032-limited-condenser-and-stream-enthalpy.md)).
