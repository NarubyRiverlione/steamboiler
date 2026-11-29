import { describe, expect, test } from "vitest"
import { renderRoadmap } from "./roadmap-helpers"
import { Adr, epicsOf, Milestone, milestoneStatus, parseMilestone, renderMilestones } from "./roadmap-milestones"

const milestone = (number: number, title: string, open = 0, closed = 0, extra: Partial<Milestone> = {}): Milestone => ({
  number,
  title,
  description: "",
  state: "open",
  open,
  closed,
  url: `https://github.com/o/r/milestone/${String(number)}`,
  openTickets: [],
  ...extra,
})

const adrs: Adr[] = [
  { file: "0046-town-grid.md", title: "Town grid", proposed: false },
  { file: "0049-sustainable.md", title: "Sustainable operation", proposed: true },
]

describe("parseMilestone", () => {
  test("reads the epic, step and name of a milestone", () => {
    expect(parseMilestone(milestone(1, "Electrical M3 The town grid"))).toMatchObject({
      epic: "Electrical",
      step: "M3",
      name: "The town grid",
      order: 3,
    })
  })

  test("reads a side track and sorts it after the steps", () => {
    const side = parseMilestone(milestone(8, "Electrical side track: vital bus and UPS"))
    expect(side).toMatchObject({ epic: "Electrical", step: "side track", name: "vital bus and UPS" })
    expect(side.order).toBeGreaterThan(100)
  })

  test("a title off the pattern is an epic of its own", () => {
    expect(parseMilestone(milestone(2, "Odd one"))).toMatchObject({ epic: "Odd one", step: "—" })
  })
})

describe("milestoneStatus", () => {
  test("follows the ticket counts", () => {
    expect(milestoneStatus(milestone(1, "x", 0, 4))).toBe("◐ tickets closed: close the milestone or draft more")
    expect(milestoneStatus(milestone(1, "x", 1, 4))).toBe("◐ in progress")
    expect(milestoneStatus(milestone(1, "x", 2, 0))).toBe("○ drafted")
    expect(milestoneStatus(milestone(1, "x", 0, 0))).toBe("· not drafted")
  })

  test("a closed milestone is done", () => {
    expect(milestoneStatus(milestone(1, "x", 0, 0, { state: "closed" }))).toBe("✔ done")
  })
})

describe("next milestone", () => {
  test("an open milestone with every ticket closed is not done and stays next", () => {
    const md = renderMilestones([milestone(1, "Turbine-aux M2 Steam", 0, 1)], [], "u").join("\n")
    expect(md).toContain("close the milestone or draft more ← next")
  })
})

describe("epicsOf", () => {
  test("groups by epic in milestone order and sorts the steps by number", () => {
    const epics = epicsOf([
      milestone(3, "Turbine-aux M1 Oil"),
      milestone(2, "Electrical side track: UPS"),
      milestone(4, "Electrical M2 Own power"),
      milestone(1, "Electrical M1 Grid"),
    ])
    expect(epics.map((l) => l.map((r) => r.number))).toEqual([[1, 4, 2], [3]])
  })
})

describe("renderMilestones", () => {
  const md = renderMilestones(
    [
      milestone(1, "Electrical M1 Grid", 0, 4, { description: "Auto-sync. ADR 0046.", state: "closed" }),
      milestone(2, "Electrical M2 Town", 1, 0, { openTickets: [185, 12] }),
      milestone(3, "Electrical side track: UPS", 1, 5),
      milestone(4, "Release M1 itch.io", 0, 0, { description: "ADR 0099" }),
    ],
    adrs,
    "https://github.com/o/r",
  ).join("\n")

  test("heads each epic with a link to its ADR", () => {
    expect(md).toContain("### Electrical · [ADR 0046](docs/adr/0046-town-grid.md)")
  })

  test("names an unknown ADR without a link", () => {
    expect(md).toContain("### Release · ADR 0099")
  })

  test("marks the first milestone not done as next, never a side track", () => {
    expect(md).toContain("| M1 | [Grid](https://github.com/o/r/milestone/1) | ✔ done | 4/4 |  |")
    expect(md).toContain(
      "| M2 | [Town](https://github.com/o/r/milestone/2) | ○ drafted ← next | 0/1 | [#12](https://github.com/o/r/issues/12) [#185](https://github.com/o/r/issues/185) |",
    )
    expect(md).toContain("| side track | [UPS](https://github.com/o/r/milestone/3) | ◐ in progress | 5/6 |  |")
  })

  test("lists the proposed ADRs", () => {
    expect(md).toContain("### Proposed epics, not decided")
    expect(md).toContain("- [ADR 0049](docs/adr/0049-sustainable.md) Sustainable operation")
  })

  test("skips the proposed list when none is proposed", () => {
    expect(renderMilestones([], [], "u").join("\n")).not.toContain("Proposed")
  })
})

describe("renderRoadmap with milestones", () => {
  test("puts the milestones above the tickets", () => {
    const md = renderRoadmap([], "u", "d", renderMilestones([milestone(1, "Electrical M1 Grid")], [], "u"))
    expect(md.indexOf("## Milestones")).toBeLessThan(md.indexOf("## Tickets"))
    expect(md.indexOf("## Tickets")).toBeLessThan(md.indexOf("Order:"))
  })

  test("leaves out the tickets heading without milestones", () => {
    expect(renderRoadmap([], "u", "d")).not.toContain("## Tickets")
  })
})
