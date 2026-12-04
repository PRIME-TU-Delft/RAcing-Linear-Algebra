import { createGhostTrajectory, TimeScore } from "../components/RaceThemes/RaceMotion/GhostTrajectory"
import testValues from "../utils/testValues"

const testGhosts = testValues.testGhostTeams

const sample = (from: number, to: number, step: number) => {
    const points: number[] = []
    for (let t = from; t <= to + 1e-9; t += step) points.push(t)
    return points
}

describe("Ghost trajectory", () => {
    const timeScores: TimeScore[] = [
        { timePoint: 20, score: 10 },
        { timePoint: 30, score: 40 },   // fast segment: 30 points in 10 s
        { timePoint: 70, score: 50 },   // slow segment: 10 points in 40 s
        { timePoint: 90, score: 50 },   // standing still
        { timePoint: 100, score: 80 },
    ]
    const trajectory = createGhostTrajectory(timeScores)

    test("starts at 0 points at the start of the race", () => {
        expect(trajectory.scoreAt(0)).toBe(0)
        expect(trajectory.scoreAt(-5)).toBe(0)
        expect(trajectory.speedAt(0)).toBe(0)
    })

    test("reaches every time score exactly at its time point", () => {
        for (const { timePoint, score } of timeScores) {
            expect(trajectory.scoreAt(timePoint)).toBeCloseTo(score, 10)
        }
    })

    test("is always moving towards its next time score, instead of waiting for the time point", () => {
        // Strictly between two time points with different scores, the ghost is strictly between the two scores
        const knots = [{ timePoint: 0, score: 0 }, ...timeScores]
        for (let i = 0; i < knots.length - 1; i++) {
            const a = knots[i]
            const b = knots[i + 1]
            if (a.score === b.score) continue
            for (const fraction of [0.1, 0.25, 0.5, 0.75, 0.9]) {
                const score = trajectory.scoreAt(a.timePoint + fraction * (b.timePoint - a.timePoint))
                expect(score).toBeGreaterThan(a.score)
                expect(score).toBeLessThan(b.score)
            }
        }
    })

    test("speed follows from the data: big gains over short times are fast, small gains over long times slow", () => {
        expect(trajectory.speedAt(25)).toBeGreaterThan(2)       // middle of the 3 points/s segment
        expect(trajectory.speedAt(50)).toBeLessThan(0.5)        // middle of the 0.25 points/s segment
        expect(trajectory.speedAt(25)).toBeGreaterThan(5 * trajectory.speedAt(50))
    })

    test("never moves backwards, and never passes the next time score", () => {
        let previous = trajectory.scoreAt(0)
        for (const t of sample(0, 120, 0.05)) {
            const score = trajectory.scoreAt(t)
            expect(score).toBeGreaterThanOrEqual(previous)
            expect(trajectory.speedAt(t)).toBeGreaterThanOrEqual(-1e-9)
            const next = timeScores.find(x => x.timePoint >= t)
            if (next) expect(score).toBeLessThanOrEqual(next.score + 1e-9)
            previous = score
        }
    })

    test("stands still while the recorded score does not change", () => {
        expect(trajectory.scoreAt(75)).toBeCloseTo(50, 10)
        expect(trajectory.scoreAt(85)).toBeCloseTo(50, 10)
        expect(trajectory.speedAt(80)).toBeCloseTo(0, 10)
    })

    test("speed changes smoothly at the time points, without sudden jumps", () => {
        for (const { timePoint } of timeScores) {
            const before = trajectory.speedAt(timePoint - 1e-6)
            const after = trajectory.speedAt(timePoint + 1e-6)
            expect(Math.abs(after - before)).toBeLessThan(1e-3)
        }
    })

    test("position changes smoothly from frame to frame", () => {
        // At 60 frames per second, no frame moves further than the fastest data segment allows (with some easing headroom)
        const fastestRate = 3
        let previous = trajectory.scoreAt(0)
        for (const t of sample(0, 110, 1 / 60)) {
            const score = trajectory.scoreAt(t)
            expect(score - previous).toBeLessThan((fastestRate * 3) / 60)
            previous = score
        }
    })

    test("eases to a stop at its final time score and stays there", () => {
        expect(trajectory.speedAt(100 - 1e-6)).toBeCloseTo(0, 3)
        expect(trajectory.scoreAt(100)).toBe(80)
        expect(trajectory.scoreAt(150)).toBe(80)
        expect(trajectory.speedAt(150)).toBe(0)
    })

    test("handles unsorted, duplicate and invalid time scores", () => {
        const messy = createGhostTrajectory([
            { timePoint: 40, score: 30 },
            { timePoint: 10, score: 10 },
            { timePoint: 20, score: 15 },
            { timePoint: 20, score: 18 },       // same time point: the highest score is kept
            { timePoint: 30, score: 12 },       // a dip in a cumulative score: never moves backwards
            { timePoint: NaN, score: 100 },
            { timePoint: -10, score: 100 },
            { timePoint: 35, score: Infinity },
        ])
        expect(messy.scoreAt(10)).toBeCloseTo(10, 10)
        expect(messy.scoreAt(20)).toBeCloseTo(18, 10)
        expect(messy.scoreAt(30)).toBeCloseTo(18, 10)
        expect(messy.scoreAt(40)).toBeCloseTo(30, 10)
        let previous = 0
        for (const t of sample(0, 50, 0.1)) {
            expect(messy.scoreAt(t)).toBeGreaterThanOrEqual(previous)
            previous = messy.scoreAt(t)
        }
    })

    test("a time score at the very start places the ghost there from the start", () => {
        const flyingStart = createGhostTrajectory([{ timePoint: 0, score: 5 }, { timePoint: 10, score: 15 }])
        expect(flyingStart.scoreAt(0)).toBe(5)
        expect(flyingStart.scoreAt(10)).toBeCloseTo(15, 10)
    })

    test("a ghost without time scores stays at the start", () => {
        const empty = createGhostTrajectory([])
        expect(empty.scoreAt(0)).toBe(0)
        expect(empty.scoreAt(100)).toBe(0)
        expect(empty.speedAt(50)).toBe(0)
    })

    test("works for realistic ghost data", () => {
        for (const ghost of testGhosts) {
            const trajectory = createGhostTrajectory(ghost.timeScores)
            const last = ghost.timeScores[ghost.timeScores.length - 1]
            let previous = 0
            for (const t of sample(0, 600, 0.25)) {
                const score = trajectory.scoreAt(t)
                expect(score).toBeGreaterThanOrEqual(previous)
                expect(score).toBeLessThanOrEqual(last.score + 1e-9)
                previous = score
            }
            for (const { timePoint, score } of ghost.timeScores) {
                expect(trajectory.scoreAt(timePoint)).toBeCloseTo(score, 8)
            }
            expect(trajectory.scoreAt(600)).toBeCloseTo(last.score, 8)
        }
    })
})
