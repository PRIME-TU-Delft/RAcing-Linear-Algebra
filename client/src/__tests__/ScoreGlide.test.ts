import { DEFAULT_SCORE_GLIDE_OPTIONS, ScoreGlide } from "../components/RaceThemes/RaceMotion/ScoreGlide"

const FRAME = 1 / 60
const { initialInterval, rhythmFactor, minGlide, maxGlide, endMargin, minFinalGlide } = DEFAULT_SCORE_GLIDE_OPTIONS

interface ScoreUpdate {
    time: number
    score: number   // cumulative score of the team after the update
}

interface Frame {
    time: number
    position: number
    speed: number
    target: number  // actual score of the team at that moment
}

/**
 * Plays a race at 60 frames per second: applies the score updates at their time, and records every frame.
 */
function simulate(updates: ScoreUpdate[], until: number, options: { roundEnd?: number, glide?: ScoreGlide } = {}) {
    const glide = options.glide ?? new ScoreGlide()
    if (options.roundEnd !== undefined) glide.setRoundEnd(options.roundEnd, 0)

    const pending = [...updates].sort((a, b) => a.time - b.time)
    const frames: Frame[] = []
    let target = glide.target
    for (let frame = 0; frame * FRAME <= until + 1e-9; frame++) {
        const time = frame * FRAME
        while (pending.length > 0 && pending[0].time <= time) {
            const update = pending.shift() as ScoreUpdate
            glide.setTarget(update.score, update.time)
            target = update.score
        }
        frames.push({ time, position: glide.positionAt(time), speed: glide.speedAt(time), target })
    }
    return { glide, frames }
}

/** Deterministic pseudo random numbers, so that failures can be reproduced */
function random(seed: number) {
    let state = seed
    return () => {
        state = (state * 1664525 + 1013904223) % 4294967296
        return state / 4294967296
    }
}

/** A team game: score updates of varying size at irregular moments, sometimes in bursts, sometimes with long pauses */
function randomScoreUpdates(seed: number, duration: number): ScoreUpdate[] {
    const next = random(seed)
    const updates: ScoreUpdate[] = []
    let time = 0
    let score = 0
    while (true) {
        const r = next()
        time += r < 0.2 ? next() * 0.2 : r < 0.85 ? next() * 6 : 5 + next() * 20
        if (time >= duration) break
        score += [5, 10, 20, 40][Math.floor(next() * 4)]
        updates.push({ time, score })
    }
    return updates
}

const atTime = (frames: Frame[], time: number) => frames[Math.round(time / FRAME)]

describe("Score glide of the playing team", () => {
    test("starts where it is placed", () => {
        const glide = new ScoreGlide()
        glide.jumpTo(120, 0)
        expect(glide.positionAt(0)).toBe(120)
        expect(glide.positionAt(10)).toBe(120)
        expect(glide.speedAt(10)).toBe(0)
    })

    test("gaining points starts a smooth movement that arrives exactly at the new score", () => {
        const { frames } = simulate([{ time: 1, score: 30 }], 10)
        const duration = initialInterval * rhythmFactor

        expect(atTime(frames, 1).position).toBe(0)                  // no jump when the points arrive
        expect(atTime(frames, 1 + FRAME).position).toBeLessThan(0.1)
        expect(atTime(frames, 1 + duration / 2).position).toBeCloseTo(15, 0)
        expect(atTime(frames, 1 + duration).position).toBe(30)     // arrives exactly
        expect(atTime(frames, 1 + duration).speed).toBe(0)         // and comes to rest
        expect(atTime(frames, 10).position).toBe(30)
    })

    test("speeds up smoothly, without sudden changes in speed", () => {
        const { frames } = simulate(randomScoreUpdates(7, 300), 300)
        let largestChange = 0
        for (let i = 2; i < frames.length; i++) {
            const step = frames[i].position - frames[i - 1].position
            const previousStep = frames[i - 1].position - frames[i - 2].position
            largestChange = Math.max(largestChange, Math.abs(step - previousStep))
        }
        // The distance covered per frame changes gradually: speed is continuous, also when new points arrive
        expect(largestChange).toBeLessThan(0.05)
    })

    test("stacks points arriving during a movement into a faster movement", () => {
        const single = simulate([{ time: 0, score: 20 }], 10).frames
        const stacked = simulate([{ time: 0, score: 20 }, { time: 1, score: 40 }, { time: 1.5, score: 60 }], 10).frames
        const peakSpeed = (frames: Frame[]) => Math.max(...frames.map(x => x.speed))

        expect(peakSpeed(stacked)).toBeGreaterThan(2 * peakSpeed(single))
        expect(stacked[stacked.length - 1].position).toBe(60)
        // The speed carries over when the new points arrive: the vehicle does not slow down first
        expect(atTime(stacked, 1 + FRAME).speed).toBeGreaterThanOrEqual(atTime(stacked, 1 - FRAME).speed)
    })

    test("a burst of updates at once behaves like one update with all the points", () => {
        const burst = simulate([1, 2, 3, 4].map(i => ({ time: 2, score: 10 * i })), 10).frames
        const single = simulate([{ time: 2, score: 40 }], 10).frames
        for (let i = 0; i < burst.length; i += 10) {
            expect(burst[i].position).toBeCloseTo(single[i].position, 6)
        }
    })

    test("slows down and comes to rest at the actual score when no new points arrive", () => {
        const { frames, glide } = simulate([{ time: 0, score: 10 }, { time: 1, score: 30 }, { time: 2, score: 60 }], 20)
        const arrival = glide.arrivalTime
        expect(arrival).toBeGreaterThan(2)
        // In the second half of the glide, the vehicle only slows down
        for (let t = arrival - (arrival - 2) / 2; t < arrival - FRAME; t += FRAME) {
            expect(atTime(frames, t + FRAME).speed).toBeLessThanOrEqual(atTime(frames, t).speed + 1e-9)
        }
        expect(atTime(frames, arrival + FRAME).position).toBe(60)
        expect(atTime(frames, 20).speed).toBe(0)
    })

    test("follows the scoring rhythm of the team: a team scoring regularly keeps moving", () => {
        const updates = Array.from({ length: 30 }, (_, i) => ({ time: 4 * (i + 1), score: 10 * (i + 1) }))
        const { frames, glide } = simulate(updates, 124)

        expect(glide.rhythm).toBeCloseTo(4, 1)
        const steady = frames.filter(x => x.time > 20 && x.time < 120)
        const moving = steady.filter(x => x.speed > 0.05)
        expect(moving.length / steady.length).toBeGreaterThan(0.95)
        // While moving all the time, it stays close behind the actual score: within two updates' worth of points
        expect(Math.max(...steady.map(x => x.target - x.position))).toBeLessThan(20)
    })

    test("a team scoring in rapid succession stays close to its score", () => {
        const updates = Array.from({ length: 100 }, (_, i) => ({ time: 0.5 * (i + 1), score: 2 * (i + 1) }))
        const { frames, glide } = simulate(updates, 51)

        expect(rhythmFactor * glide.rhythm).toBeLessThanOrEqual(minGlide)
        // It stays less behind than the team scores during the shortest glide
        const pointsPerSecond = 2 / 0.5
        expect(Math.max(...frames.filter(x => x.time > 10 && x.time < 50).map(x => x.target - x.position))).toBeLessThan(pointsPerSecond * minGlide)
    })

    test("a team scoring rarely does not glide for longer than the maximum glide time", () => {
        const updates = Array.from({ length: 10 }, (_, i) => ({ time: 30 * (i + 1), score: 10 * (i + 1) }))
        const { glide } = simulate(updates, 300)
        expect(glide.arrivalTime - 300).toBeLessThanOrEqual(maxGlide + 1e-9)
    })

    test("never moves backwards and never passes the actual score", () => {
        for (let seed = 1; seed <= 25; seed++) {
            const { frames } = simulate(randomScoreUpdates(seed, 300), 310, { roundEnd: 300 })
            const violations = frames.filter((frame, i) =>
                (i > 0 && frame.position < frames[i - 1].position) || frame.position > frame.target || frame.speed < -1e-9)
            expect(violations).toEqual([])
        }
    })

    test("does not overshoot when a small gain arrives while moving fast", () => {
        const { frames } = simulate([{ time: 0, score: 100 }, { time: 2, score: 101 }], 10)
        const violations = frames.filter((frame, i) => (i > 0 && frame.position < frames[i - 1].position) || frame.position > frame.target)
        expect(violations).toEqual([])
        expect(frames[frames.length - 1].position).toBe(101)
    })

    describe("end of the round", () => {
        test("always ends the round exactly on the actual score", () => {
            for (let seed = 100; seed <= 125; seed++) {
                const roundEnd = 120
                const updates = randomScoreUpdates(seed, roundEnd)
                const { frames } = simulate(updates, roundEnd, { roundEnd })
                const finalScore = updates.length > 0 ? updates[updates.length - 1].score : 0
                expect(frames[frames.length - 1].position).toBe(finalScore)
            }
        })

        test("points gained shortly before the end arrive before the end margin", () => {
            const roundEnd = 60
            const { glide, frames } = simulate([{ time: 57, score: 50 }], roundEnd, { roundEnd })
            expect(glide.arrivalTime).toBeLessThanOrEqual(roundEnd - endMargin + 1e-9)
            expect(atTime(frames, roundEnd - endMargin).position).toBe(50)
            // Still a smooth movement rather than a jump
            expect(atTime(frames, 57 + FRAME).position).toBeLessThan(5)
        })

        test("points gained in the last moment still glide, and arrive with the end of the round", () => {
            const roundEnd = 60
            const { glide, frames } = simulate([{ time: 59.5, score: 50 }], roundEnd, { roundEnd })
            expect(glide.arrivalTime).toBeCloseTo(59.5 + minFinalGlide, 9)
            expect(atTime(frames, 59.5 + FRAME).position).toBeLessThan(50)
            expect(atTime(frames, roundEnd).position).toBe(50)
        })

        test("points gained after the end of the round are shown right away", () => {
            const glide = new ScoreGlide()
            glide.setRoundEnd(60, 0)
            glide.setTarget(50, 61)
            expect(glide.positionAt(61)).toBe(50)
        })

        test("a glide that would end too late is replanned when the end of the round becomes known", () => {
            const glide = new ScoreGlide({ maxSpeed: 1 })
            glide.setTarget(100, 0)   // speed limit: 100 s glide
            expect(glide.arrivalTime).toBeCloseTo(100, 9)

            const before = glide.positionAt(10)
            glide.setRoundEnd(30, 10)
            expect(glide.positionAt(10)).toBeCloseTo(before, 9)   // no jump
            expect(glide.arrivalTime).toBeLessThanOrEqual(30 - endMargin + 1e-9)
            expect(glide.positionAt(30 - endMargin)).toBe(100)
        })
    })

    test("large jumps in score respect the speed limit", () => {
        const glide = new ScoreGlide()
        glide.setMaxSpeed(10)
        glide.setTarget(200, 0)
        expect(glide.arrivalTime).toBeCloseTo(20, 9)
        glide.setMaxSpeed(0)    // no limit
        glide.setTarget(210, 20)    // 20 s after the previous update: a slow rhythm, so the longest glide
        expect(glide.arrivalTime).toBeCloseTo(20 + maxGlide, 9)
    })

    test("a score that goes down is shown right away", () => {
        const glide = new ScoreGlide()
        glide.setTarget(100, 0)
        glide.setTarget(20, 1)
        expect(glide.positionAt(1)).toBe(20)
        expect(glide.positionAt(5)).toBe(20)
    })

    test("ignores invalid and repeated scores", () => {
        const glide = new ScoreGlide()
        glide.setTarget(50, 0)
        const arrival = glide.arrivalTime
        glide.setTarget(50, 1)
        glide.setTarget(NaN, 1)
        expect(glide.arrivalTime).toBe(arrival)
        expect(glide.target).toBe(50)
    })
})
