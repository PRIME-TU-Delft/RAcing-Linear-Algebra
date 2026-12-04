import { computeStandings, sameStandings, trackOffsetPercent } from "../components/RaceThemes/RaceMotion/Standings"

describe("Race standings", () => {
    const ghostScores = [
        { key: 0, score: 50 },
        { key: 1, score: 250 },
        { key: 2, score: 120 },
        { key: 3, score: 10 },
        { key: 4, score: 90 },
    ]

    test("ranks the teams by their displayed score", () => {
        const standings = computeStandings(100, ghostScores, 200)
        // 250 (1), 120 (2), 100 (main), 90 (4), 50 (0), 10 (3)
        expect(standings.mainPosition).toBe(2)
        expect(standings.ghosts[1].position).toBe(0)
        expect(standings.ghosts[2].position).toBe(1)
        expect(standings.ghosts[4].position).toBe(3)
        expect(standings.ghosts[0].position).toBe(4)
        expect(standings.ghosts[3].position).toBe(5)
    })

    test("counts completed laps", () => {
        const standings = computeStandings(450, ghostScores, 200)
        expect(standings.mainLapsCompleted).toBe(2)
        expect(standings.ghosts[1].lapsCompleted).toBe(1)
        expect(standings.ghosts[0].lapsCompleted).toBe(0)
    })

    test("opens the top 3 and the ghosts directly around the playing team", () => {
        const scores = Array.from({ length: 8 }, (_, i) => ({ key: i, score: 100 - 10 * i }))
        const standings = computeStandings(45, scores, 200)     // between 50 (key 5) and 40 (key 6)
        expect(standings.mainPosition).toBe(6)
        const open = scores.filter(x => standings.ghosts[x.key].isOpen).map(x => x.key)
        expect(open).toEqual([0, 1, 2, 5, 6])
    })

    test("ties go to the playing team", () => {
        expect(computeStandings(0, ghostScores.map(x => ({ ...x, score: 0 })), 200).mainPosition).toBe(0)
    })

    test("knows when the ghosts have left the start", () => {
        expect(computeStandings(0, ghostScores.map(x => ({ ...x, score: 0 })), 200).ghostsMoving).toBe(false)
        expect(computeStandings(0, ghostScores, 200).ghostsMoving).toBe(true)
        expect(computeStandings(0, [], 200).ghostsMoving).toBe(false)
    })

    test("compares standings by what they display", () => {
        const a = computeStandings(100, ghostScores, 200)
        const sameDisplay = computeStandings(101, ghostScores.map(x => ({ ...x, score: x.score + 1 })), 200)
        const overtaken = computeStandings(130, ghostScores, 200)
        expect(sameStandings(a, sameDisplay)).toBe(true)
        expect(sameStandings(a, overtaken)).toBe(false)
        expect(sameStandings(a, computeStandings(100, ghostScores.slice(1), 200))).toBe(false)
    })
})

describe("Track offset", () => {
    test("converts a score to a position along the path, starting over every lap", () => {
        expect(trackOffsetPercent(0, 200)).toBe(0)
        expect(trackOffsetPercent(50, 200)).toBe(25)
        expect(trackOffsetPercent(199, 200)).toBeCloseTo(99.5, 9)
        expect(trackOffsetPercent(200, 200)).toBe(0)
        expect(trackOffsetPercent(250, 200)).toBe(25)
    })

    test("stays at the start for invalid values", () => {
        expect(trackOffsetPercent(-5, 200)).toBe(0)
        expect(trackOffsetPercent(50, 0)).toBe(0)
        expect(trackOffsetPercent(NaN, 200)).toBe(0)
    })
})
