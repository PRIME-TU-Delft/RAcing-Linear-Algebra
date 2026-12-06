import { createGhostTrajectory, TimeScore } from "../components/RaceThemes/RaceMotion/GhostTrajectory"
import testValues from "../utils/testValues"

const testGhosts = testValues.testGhostTeams

const sample = (from: number, to: number, step: number) => {
    const points: number[] = []
    for (let t = from; t <= to + 1e-9; t += step) points.push(t)
    return points
}

/** Speed (points per second) of each stretch between consecutive time scores, starting from 0 points at 0 s */
const stretchSpeeds = (timeScores: TimeScore[]) => {
    const knots = [{ timePoint: 0, score: 0 }, ...timeScores]
    return knots.slice(1).map((x, i) => (x.score - knots[i].score) / (x.timePoint - knots[i].timePoint))
}

describe("Ghost trajectory", () => {
    const timeScores: TimeScore[] = [
        { timePoint: 20, score: 10 },   // 0.5 points/s
        { timePoint: 30, score: 40 },   // fast stretch: 30 points in 10 s
        { timePoint: 70, score: 50 },   // the score stays the same until 90 s,
        { timePoint: 90, score: 50 },   // so the 10 points are spread over 30 s to 90 s
        { timePoint: 100, score: 80 },  // fast stretch again
    ]
    const trajectory = createGhostTrajectory(timeScores)

    test("starts at 0 points at the start of the race", () => {
        expect(trajectory.scoreAt(0)).toBe(0)
        expect(trajectory.scoreAt(-5)).toBe(0)
        expect(trajectory.speedAt(-5)).toBe(0)
    })

    test("moves from the very start of the race, at the speed of its first stretch", () => {
        expect(trajectory.speedAt(0)).toBe(0.5)
        for (const t of [0.5, 1, 2, 5]) {
            expect(trajectory.scoreAt(t)).toBeCloseTo(0.5 * t, 10)
        }
    })

    test("moves at a constant speed over each stretch: the score gained divided by the time it takes", () => {
        expect(trajectory.speedAt(10)).toBeCloseTo(0.5, 10)
        expect(trajectory.speedAt(25)).toBeCloseTo(3, 10)
        expect(trajectory.speedAt(45)).toBeCloseTo(10 / 60, 10)
        expect(trajectory.speedAt(80)).toBeCloseTo(10 / 60, 10)
        expect(trajectory.speedAt(95)).toBeCloseTo(3, 10)
    })

    test("never arrives early at a time score: between time points it is on the straight line between them", () => {
        expect(trajectory.scoreAt(10)).toBeCloseTo(5, 10)
        expect(trajectory.scoreAt(25)).toBeCloseTo(25, 10)
        expect(trajectory.scoreAt(60)).toBeCloseTo(40 + 30 / 6, 10)
        expect(trajectory.scoreAt(95)).toBeCloseTo(65, 10)
        // also just a second away from a time point
        expect(trajectory.scoreAt(19)).toBeCloseTo(9.5, 10)
        expect(trajectory.scoreAt(21)).toBeCloseTo(13, 10)
    })

    test("is at most a quarter second's worth of points off at a time point, where the speed changes", () => {
        const expected = [
            { timePoint: 20, score: 10, speedChange: 3 - 0.5 },
            { timePoint: 30, score: 40, speedChange: 3 - 10 / 60 },
            { timePoint: 90, score: 50, speedChange: 3 - 10 / 60 },
            { timePoint: 100, score: 80, speedChange: 3 },
        ]
        for (const { timePoint, score, speedChange } of expected) {
            expect(Math.abs(trajectory.scoreAt(timePoint) - score)).toBeLessThanOrEqual(0.25 * speedChange + 1e-9)
        }
    })

    test("never stands still before its final time score, also while the recorded score stays the same", () => {
        const slowest = Math.min(...sample(0, 100 - 1e-3, 0.05).map(t => trajectory.speedAt(t)))
        expect(slowest).toBeGreaterThan(0.1)
        // Where the score stays the same, the next gain is spread over the whole time instead
        expect(trajectory.scoreAt(70)).toBeCloseTo(40 + (40 / 60) * 10, 10)
        expect(trajectory.scoreAt(80)).toBeGreaterThan(trajectory.scoreAt(70))
    })

    test("never moves backwards, and never passes its final score", () => {
        let previous = 0
        for (const t of sample(0, 120, 0.01)) {
            const score = trajectory.scoreAt(t)
            expect(score).toBeGreaterThanOrEqual(previous)
            expect(score).toBeLessThanOrEqual(80)
            expect(trajectory.speedAt(t)).toBeGreaterThanOrEqual(0)
            previous = score
        }
    })

    test("speed changes gradually at the time points, without sudden jumps", () => {
        for (const timePoint of [20, 30, 90, 100]) {
            const before = trajectory.speedAt(timePoint - 1e-6)
            const after = trajectory.speedAt(timePoint + 1e-6)
            expect(Math.abs(after - before)).toBeLessThan(1e-3)
        }
        // From frame to frame, the speed changes by at most the speed difference spread over the 2 s change
        const frame = 1 / 60
        const largestChange = Math.max(...sample(0, 110, frame).map(t => Math.abs(trajectory.speedAt(t + frame) - trajectory.speedAt(t))))
        expect(largestChange).toBeLessThanOrEqual((3 * frame) / 2 + 1e-9)
    })

    test("comes to a stop at its final time score within a second, and stays there", () => {
        expect(trajectory.speedAt(100)).toBeGreaterThan(0)
        expect(trajectory.scoreAt(101)).toBe(80)
        expect(trajectory.speedAt(101)).toBe(0)
        expect(trajectory.scoreAt(150)).toBe(80)
    })

    test("handles unsorted, duplicate and invalid time scores", () => {
        const messy = createGhostTrajectory([
            { timePoint: 40, score: 30 },
            { timePoint: 10, score: 10 },
            { timePoint: 20, score: 15 },
            { timePoint: 20, score: 18 },       // same time point: the highest score is kept
            { timePoint: 30, score: 12 },       // a dip in a cumulative score: treated as no gain, so 10 -> 18 over 10 s to 30 s
            { timePoint: NaN, score: 100 },
            { timePoint: -10, score: 100 },
            { timePoint: 35, score: Infinity },
        ])
        expect(messy.scoreAt(5)).toBeCloseTo(5, 10)
        expect(messy.scoreAt(25)).toBeCloseTo(10 + 0.4 * 15, 10)
        expect(messy.scoreAt(35)).toBeCloseTo(18 + 1.2 * 5, 10)
        expect(messy.scoreAt(45)).toBe(30)
        let previous = 0
        for (const t of sample(0, 50, 0.1)) {
            expect(messy.scoreAt(t)).toBeGreaterThanOrEqual(previous)
            previous = messy.scoreAt(t)
        }
    })

    test("a time score at the very start places the ghost there from the start", () => {
        const flyingStart = createGhostTrajectory([{ timePoint: 0, score: 5 }, { timePoint: 10, score: 15 }])
        expect(flyingStart.scoreAt(0)).toBe(5)
        expect(flyingStart.scoreAt(5)).toBeCloseTo(10, 10)
        expect(flyingStart.scoreAt(11)).toBe(15)
    })

    test("a ghost that scores nothing at first spreads its first gain from the start of the race", () => {
        const lateStart = createGhostTrajectory([{ timePoint: 20, score: 0 }, { timePoint: 40, score: 0 }, { timePoint: 60, score: 20 }])
        expect(lateStart.scoreAt(0)).toBe(0)
        expect(lateStart.speedAt(1)).toBeGreaterThan(0)     // the gain is spread from the start onwards
        expect(lateStart.scoreAt(30)).toBeCloseTo(10, 10)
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
            let slowest = Infinity
            for (const t of sample(0, 600, 0.25)) {
                const score = trajectory.scoreAt(t)
                expect(score).toBeGreaterThanOrEqual(previous)
                expect(score).toBeLessThanOrEqual(last.score)
                if (t < last.timePoint) slowest = Math.min(slowest, trajectory.speedAt(t))
                previous = score
            }
            expect(slowest).toBeGreaterThan(0)

            const speeds = stretchSpeeds(ghost.timeScores)
            ghost.timeScores.forEach(({ timePoint, score }, i) => {
                const speedChange = Math.abs((speeds[i + 1] ?? 0) - speeds[i])
                expect(Math.abs(trajectory.scoreAt(timePoint) - score)).toBeLessThanOrEqual(0.25 * speedChange + 1e-9)
            })
            expect(trajectory.scoreAt(last.timePoint + 1)).toBe(last.score)
        }
    })
})
