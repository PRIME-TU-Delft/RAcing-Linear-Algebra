import { RaceClock } from "../components/RaceThemes/RaceMotion/RaceClock"

describe("Race clock", () => {
    test("stays at the start, with no known end, before the round has started", () => {
        const clock = new RaceClock()
        expect(clock.elapsedAt(100)).toBe(0)
        expect(clock.roundEnd()).toBe(Infinity)

        clock.sync(0, 0, 100)       // round duration not known yet
        clock.sync(0, 300, 100)     // timer not started yet
        expect(clock.elapsedAt(200)).toBe(0)
        expect(clock.roundEnd()).toBe(Infinity)
    })

    test("advances continuously between the whole-second ticks of the timer", () => {
        const clock = new RaceClock()
        clock.sync(300, 300, 1000)
        expect(clock.elapsedAt(1000)).toBe(0)
        expect(clock.elapsedAt(1000.25)).toBeCloseTo(0.25, 9)
        expect(clock.elapsedAt(1000.75)).toBeCloseTo(0.75, 9)

        clock.sync(299, 300, 1001)
        expect(clock.elapsedAt(1001.5)).toBeCloseTo(1.5, 9)
        expect(clock.roundEnd()).toBeCloseTo(1300, 9)
    })

    test("never runs more than a second ahead of the last tick", () => {
        const clock = new RaceClock()
        clock.sync(300, 300, 1000)
        expect(clock.elapsedAt(1003)).toBe(1)   // the next tick is late: wait for it rather than guess
        clock.sync(299, 300, 1003)
        expect(clock.elapsedAt(1003)).toBe(1)
        expect(clock.elapsedAt(1003.5)).toBeCloseTo(1.5, 9)
    })

    test("never goes backwards", () => {
        const clock = new RaceClock()
        clock.sync(200, 300, 1000)
        const before = clock.elapsedAt(1000.9)
        clock.sync(250, 300, 1000.9)            // the timer is restarted with more time remaining
        expect(clock.elapsedAt(1000.9)).toBeGreaterThanOrEqual(before)

        let previous = 0
        for (let t = 1000.9; t < 1010; t += 0.1) {
            expect(clock.elapsedAt(t)).toBeGreaterThanOrEqual(previous)
            previous = clock.elapsedAt(t)
        }
    })

    test("joining a round in progress starts at the elapsed time", () => {
        const clock = new RaceClock()
        clock.sync(120, 300, 50)
        expect(clock.elapsedAt(50)).toBe(180)
        expect(clock.roundEnd()).toBe(170)
    })

    test("stops at the end of the round when the timer runs out", () => {
        const clock = new RaceClock()
        clock.sync(1, 300, 1000)
        expect(clock.elapsedAt(1000.99)).toBeCloseTo(299.99, 9)
        expect(clock.elapsedAt(1005)).toBe(300)

        clock.sync(0, 300, 1001)
        expect(clock.elapsedAt(1001)).toBe(300)
        expect(clock.elapsedAt(2000)).toBe(300)
        expect(clock.roundEnd()).toBe(1001)
    })

    test("starts over for a round with a different duration", () => {
        const clock = new RaceClock()
        clock.sync(10, 300, 1000)
        clock.sync(0, 300, 1001)
        clock.sync(0, 200, 1100)
        expect(clock.elapsedAt(1100)).toBe(0)
        clock.sync(200, 200, 1101)
        expect(clock.elapsedAt(1101.5)).toBeCloseTo(0.5, 9)
    })
})
